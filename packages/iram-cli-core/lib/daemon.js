'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const config = require('./config');

const DEFAULT_PORT = 17007;
const HEADERS = { 'X-Iram': '1' };
const POINTED_DIR = path.join(os.homedir(), '.iramcli', 'pointed');
const LOG_PATH = path.join(POINTED_DIR, 'daemon.log');

function daemonPort() {
  try {
    return config.loadConfig().websocketPort || DEFAULT_PORT;
  } catch (_) {
    return DEFAULT_PORT;
  }
}

function daemonUrl(port) {
  return `http://127.0.0.1:${port || daemonPort()}`;
}

// iramcli 自身版本，用于与 daemon /status.version 比对做自愈（发布时四处同版本）。
function selfVersion() {
  try {
    return require('../build-info.json').version;
  } catch (_) {
    try {
      return require('../package.json').version;
    } catch (_2) {
      return null;
    }
  }
}

// 定位 daemon 进程本体 bundle：兼容 monorepo dev 布局与发布后的 vendor 打平布局。
function resolveDaemonScript() {
  const candidates = [
    path.resolve(__dirname, '../../dom-pointer/dist/cli.cjs'), // vendor 打平（发布）
    path.resolve(__dirname, '../../server/dist/cli.cjs'), // monorepo dev
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function request(pathname, init) {
  const { timeout = 2000, ...rest } = init || {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(`${daemonUrl()}${pathname}`, {
      ...rest,
      headers: { ...HEADERS, ...(rest.headers || {}) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchStatus(timeout) {
  try {
    const res = await request('/status', { timeout: timeout || 2000 });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function requestShutdown() {
  try {
    const res = await request('/shutdown', { method: 'POST', timeout: 5000 });
    return res.ok;
  } catch (_) {
    return false;
  }
}

function spawnDaemon() {
  const script = resolveDaemonScript();
  if (!script) {
    throw new Error('找不到 daemon 进程本体（dom-pointer bundle）。请重装 @jd/iramcli。');
  }
  fs.mkdirSync(POINTED_DIR, { recursive: true, mode: 0o700 });
  const out = fs.openSync(LOG_PATH, 'a');
  const proc = spawn(process.execPath, [script, '--port', String(daemonPort())], {
    detached: true,
    stdio: ['ignore', out, out],
  });
  proc.unref();
  return proc;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForReady(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await fetchStatus(1000);
    if (status) return status;
    await sleep(200);
  }
  return null;
}

async function waitForStop(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await fetchStatus(500))) return true;
    await sleep(200);
  }
  return false;
}

// 保证 daemon 已在运行且版本与当前 iramcli 一致（webcli 同款自愈）：
// 版本不符 → 关旧起新；未运行 → 直接起。返回最终 /status。
async function ensureDaemon(opts = {}) {
  const startTimeout = opts.startTimeoutMs || 8000;
  const status = await fetchStatus();
  const mine = selfVersion();

  if (status) {
    const stale = mine && status.version && status.version !== mine;
    if (!stale) return status;
    await requestShutdown();
    await waitForStop(3000);
  }

  spawnDaemon();
  const ready = await waitForReady(startTimeout);
  if (!ready) {
    throw new Error(`daemon 启动超时（端口 ${daemonPort()}）。查看日志：${LOG_PATH}`);
  }
  return ready;
}

async function restartDaemon() {
  const before = await fetchStatus();
  if (before) {
    await requestShutdown();
    await waitForStop(3000);
  }
  spawnDaemon();
  return waitForReady(8000);
}

module.exports = {
  DEFAULT_PORT,
  LOG_PATH,
  daemonPort,
  daemonUrl,
  selfVersion,
  fetchStatus,
  requestShutdown,
  spawnDaemon,
  ensureDaemon,
  restartDaemon,
};
