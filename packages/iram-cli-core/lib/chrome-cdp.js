'use strict';

// 拉起 Chromium 系浏览器（独立临时 profile + 调试端口），
// 打开目标登录页，轮询目标域 cookie 出现即抓取。零第三方依赖：
// - child_process 启动浏览器
// - fetch 读 /json 端点拿 WebSocket 调试地址
// - 内置 WebSocket 发 CDP 命令
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

// 一个极简的 CDP over WebSocket 客户端
class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 0;
    this.pending = new Map();
  }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (ev) => reject(new Error('CDP WebSocket 连接失败')));
      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch (_) {
          return;
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message || 'CDP error'));
          else res(msg.result);
        }
      });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try {
      if (this.ws) this.ws.close();
    } catch (_) {}
  }
}

// 拿浏览器级 WebSocket 调试地址
async function getBrowserWsUrl(port) {
  const resp = await fetch(`http://127.0.0.1:${port}/json/version`);
  const data = await resp.json();
  return data.webSocketDebuggerUrl;
}

// 连到目标域的 page target，执行 JS 表达式并返回其值（returnByValue）。
// 用于抓 cookie 后顺带读取页面运行时数据（如 Vuex 里的 erp）。
async function evalOnPage(port, targetDomain, expression) {
  let list;
  try {
    list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  } catch (_) {
    return undefined;
  }
  const page = (list || []).find(
    (t) => t.type === 'page' && typeof t.url === 'string' && t.url.includes(targetDomain)
  );
  if (!page || !page.webSocketDebuggerUrl) return undefined;
  const pageCdp = new CDPClient(page.webSocketDebuggerUrl);
  try {
    await pageCdp.connect();
    await pageCdp.send('Runtime.enable').catch(() => {});
    const r = await pageCdp.send('Runtime.evaluate', { expression, returnByValue: true });
    return r && r.result ? r.result.value : undefined;
  } catch (_) {
    return undefined;
  } finally {
    pageCdp.close();
  }
}

/**
 * 打开浏览器让用户登录，抓取目标 URL 域下的 cookie。
 * @param {object} o
 * @param {string} o.browserPath 浏览器可执行文件路径
 * @param {string} o.url 登录/目标页 URL
 * @param {string} o.requiredCookie 必须出现的 cookie 名（判定登录完成）
 * @param {number} o.timeoutMs 超时（默认 120s）
 * @param {boolean} [o.allCookies] 抓全量 cookie（不按域过滤，跨子域场景用）
 * @param {string} [o.evalOnCapture] 抓到 cookie 后在页面执行的 JS 表达式（returnByValue），
 *                                   结果作为 pageValue 一并返回（如读 Vuex 里的 erp）。
 * @returns {Promise<{cookieHeader:string, cookies:Array, pageValue?:any}>}
 */
async function captureCookies({ browserPath, url, requiredCookie, timeoutMs = 120000, allCookies = false, evalOnCapture = '' }) {
  if (!browserPath || !fs.existsSync(browserPath)) {
    throw new Error(
      '未找到可用浏览器。请在 ~/.iramcli/config.json 配置 browserPath（Chromium 系浏览器可执行文件路径）'
    );
  }
  const port = await findFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iramcli-chrome-'));

  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--new-window',
    url,
  ];

  const child = spawn(browserPath, args, { stdio: 'ignore', detached: false });
  child.on('error', () => {});

  const targetDomain = new URL(url).hostname;
  const deadline = Date.now() + timeoutMs;
  let browserWs = null;

  // 等调试端口就绪
  while (Date.now() < deadline) {
    try {
      browserWs = await getBrowserWsUrl(port);
      if (browserWs) break;
    } catch (_) {}
    await sleep(500);
  }
  if (!browserWs) {
    try { child.kill(); } catch (_) {}
    cleanup(userDataDir);
    throw new Error('浏览器调试端口未就绪，抓取失败');
  }

  const cdp = new CDPClient(browserWs);
  await cdp.connect();

  try {
    // 轮询 cookie 出现。优先 Storage.getCookies（新版 Chromium 已弃用
    // Network.getAllCookies，浏览器级连接上会报 method not found），
    // 二者都抓浏览器全部 cookie（含 HttpOnly / SSO 跨子域种的）。
    while (Date.now() < deadline) {
      let result;
      try {
        result = await cdp.send('Storage.getCookies');
      } catch (_) {
        try {
          result = await cdp.send('Network.getAllCookies');
        } catch (_) {
          result = null;
        }
      }
      const cookies = (result && result.cookies) || [];
      const hit = cookies.find((c) => c.name === requiredCookie);
      if (hit) {
        const domainCookies = cookies.filter(
          (c) => c.domain === targetDomain || (c.domain && targetDomain.endsWith(c.domain.replace(/^\./, '')))
        );
        const use = allCookies ? cookies : domainCookies.length ? domainCookies : cookies;
        const cookieHeader = use.map((c) => `${c.name}=${c.value}`).join('; ');
        let pageValue;
        if (evalOnCapture) {
          // 给页面 SPA 一点时间建好 store/state，再读取
          await sleep(2500);
          pageValue = await evalOnPage(port, targetDomain, evalOnCapture).catch(() => undefined);
        }
        cdp.close();
        try { child.kill(); } catch (_) {}
        cleanup(userDataDir);
        return { cookieHeader, cookies: use, pageValue };
      }
      await sleep(1500);
    }
    throw new Error(`等待登录超时（${Math.round(timeoutMs / 1000)}s），未捕获到 ${requiredCookie} cookie`);
  } finally {
    cdp.close();
    try { child.kill(); } catch (_) {}
    cleanup(userDataDir);
  }
}

function cleanup(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (_) {}
}

module.exports = { captureCookies };
