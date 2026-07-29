'use strict';

const fs = require('fs');
const config = require('./config');
const { captureCookies } = require('./chrome-cdp');

// cookies.json 结构：
// { "mydb.jdfmgt.com": { "cookieHeader": "rememberMe=...", "capturedAt": <ms>, "cookies": [...] } }

function loadCookieStore() {
  config.ensureBaseDir();
  if (!fs.existsSync(config.COOKIES_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(config.COOKIES_PATH, 'utf8'));
  } catch (_) {
    return {};
  }
}

function saveCookieStore(store) {
  config.ensureBaseDir();
  fs.writeFileSync(config.COOKIES_PATH, JSON.stringify(store, null, 2) + '\n', { mode: 0o600 });
}

function getCookieHeader(domain) {
  const store = loadCookieStore();
  const entry = store[domain];
  return entry && entry.cookieHeader ? entry.cookieHeader : null;
}

function setCookie(domain, cookieHeader, cookies) {
  const store = loadCookieStore();
  store[domain] = {
    cookieHeader,
    capturedAt: Date.now(),
    cookies: cookies || undefined,
  };
  saveCookieStore(store);
}

function getStatus(domain) {
  const store = loadCookieStore();
  const entry = store[domain];
  if (!entry) return { domain, hasCookie: false };
  return {
    domain,
    hasCookie: true,
    capturedAt: entry.capturedAt,
    capturedAtText: entry.capturedAt ? new Date(entry.capturedAt).toLocaleString('zh-CN') : null,
  };
}

/**
 * 打开浏览器登录并抓取 cookie，存入 store。
 * @param {object} o
 * @param {string} o.domain 目标域（存储 key）
 * @param {string} o.loginUrl 打开的登录页 URL
 * @param {string} o.requiredCookie 判定登录成功的 cookie 名
 * @param {number} [o.timeoutMs]
 * @returns {Promise<{cookieHeader:string}>}
 */
async function login({ domain, loginUrl, requiredCookie, timeoutMs, allCookies, evalOnCapture }) {
  const cfg = config.loadConfig();
  const browserPath = cfg.browserPath;
  const { cookieHeader, cookies, pageValue } = await captureCookies({
    browserPath,
    url: loginUrl,
    requiredCookie,
    timeoutMs: timeoutMs || 120000,
    allCookies: !!allCookies,
    evalOnCapture: evalOnCapture || '',
  });
  setCookie(domain, cookieHeader, cookies);
  return { cookieHeader, pageValue };
}

/**
 * 生成统一的“未登录 / 登录态失效”提示文案。
 * 优先引导用户在装了 dom-pointer 扩展的浏览器打开对应网站登录——扩展会自动把 cookie 同步过来，
 * 无需另起独立 Chrome。并打印出可直接复制的 URL；其次才是 iramcli 内置登录 / --auto-login。
 * @param {object} o
 * @param {string} o.platform 平台名（如 MyDB、行云）
 * @param {string} o.loginUrl 用户应在浏览器打开的登录/网站 URL
 * @param {string} o.loginCmd iramcli 内置登录命令（如 `iramcli db login`）
 * @param {boolean} [o.expired] true=登录态失效，false=从未登录
 * @returns {string}
 */
function authErrorMessage({ platform, loginUrl, loginCmd, expired }) {
  const head = expired ? `${platform} 登录态已失效。` : `未登录 ${platform}。`;
  const lines = [
    head + '请任选一种方式登录：',
    '  1) 在已安装 dom-pointer 扩展的浏览器打开并登录，扩展会自动同步 cookie（推荐）：',
    `     ${loginUrl}`,
    `  2) 运行 \`${loginCmd}\` 让 iramcli 弹出独立浏览器登录；`,
    '  3) 命令加 --auto-login，缺失/失效时自动弹浏览器登录。',
  ];
  return lines.join('\n');
}

module.exports = {
  loadCookieStore,
  saveCookieStore,
  getCookieHeader,
  setCookie,
  getStatus,
  login,
  authErrorMessage,
};
