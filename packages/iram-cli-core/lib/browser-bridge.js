'use strict';

const crypto = require('crypto');
const config = require('./config');
const daemon = require('./daemon');

const DEFAULT_PORT = 17007;
const DEFAULT_TIMEOUT = 5000; // 单次命令等扩展响应的上限（navigate/waitfor 可用 timeoutMs 放大）

// —— 自动重试参数 ——
// dom-pointer 扩展是 MV3 service worker，会被 Chrome 闲置回收；重连后到 server 登记
// extensionSocket 之间存在空窗（扩展心跳 ping 每 20s 才 mark 一次连接）。这段窗口里
// server 的 sendToExtension 会返回 false → "extension-not-connected"。此类错误意味着命令
// 根本没送达扩展（幂等，重发安全），故做指数退避重试；业务错误（如 element not found）不重试。
const RETRY_MAX_ATTEMPTS = 5;
const RETRY_BASE_DELAY = 500;
const RETRY_GROW_FACTOR = 1.5; // 退避 500→750→1125→1687ms，累计约 4s，覆盖扩展 20s ping 的重连空窗
const TOTAL_BUDGET_BASE = 10000;

// 仅这两类"扩展未就绪/桥接未连上"错误可重试——命令未送达扩展，重发不会重复执行。
const RETRYABLE_ERRORS = new Set(['extension-not-connected', 'bridge-unreachable', 'cmd-timeout']);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function sendOnce(action, { tabId, args, timeoutMs } = {}) {
  const port = (config.loadConfig().websocketPort) || DEFAULT_PORT;
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    let settled = false;
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    const done = (fn, v) => { if (!settled) { settled = true; try { ws.close(); } catch (_) {} fn(v); } };
    const failRetryable = (kind, message) => {
      const err = new Error(message);
      err.retryable = true;
      err.kind = kind;
      done(reject, err);
    };
    const timer = setTimeout(
      () => failRetryable('cmd-timeout', '浏览器命令超时（扩展未就绪或无响应）'),
      timeoutMs || DEFAULT_TIMEOUT,
    );

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'browser-cmd', data: { requestId, action, tabId, args }, timestamp: Date.now() }));
    });
    ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(String(ev.data)); } catch (_) { return; }
      if (msg.type === 'browser-result' && msg.data && msg.data.requestId === requestId) {
        clearTimeout(timer);
        if (msg.data.success) { done(resolve, msg.data.result); return; }
        const errMsg = msg.data.error || '浏览器命令失败';
        if (RETRYABLE_ERRORS.has(errMsg)) { failRetryable('extension-not-connected', errMsg); return; }
        done(reject, new Error(errMsg));
      }
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      failRetryable('bridge-unreachable', '无法连接 dom-pointer 服务（:' + port + '）');
    });
  });
}

async function sendCommand(action, opts = {}) {
  // 发命令前确保 daemon 在跑且版本一致（webcli 同款自愈）；失败不阻断，
  // 交给后续 WS 连接的 bridge-unreachable 重试与报错处理。
  try {
    await daemon.ensureDaemon();
  } catch (_) { /* 交给下面的连接重试兜底 */ }
  const singleTimeout = opts.timeoutMs || DEFAULT_TIMEOUT;
  const totalBudget = Math.max(TOTAL_BUDGET_BASE, singleTimeout + 5000);
  const deadline = Date.now() + totalBudget;
  let lastErr;
  let delay = RETRY_BASE_DELAY;
  for (let attempt = 1; attempt <= RETRY_MAX_ATTEMPTS; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw lastErr || new Error('浏览器命令超时（超出总预算）');
    try {
      return await sendOnce(action, { ...opts, timeoutMs: Math.min(singleTimeout, remaining) });
    } catch (err) {
      lastErr = err;
      if (!err || !err.retryable || attempt === RETRY_MAX_ATTEMPTS) throw err;
      if (Date.now() + delay >= deadline) throw err;
      await sleep(delay);
      delay = Math.round(delay * RETRY_GROW_FACTOR);
    }
  }
  throw lastErr;
}

module.exports = { sendCommand, DEFAULT_PORT };
