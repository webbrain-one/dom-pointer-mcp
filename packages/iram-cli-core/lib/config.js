'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const BASE_DIR = path.join(HOME, '.iramcli');
const CONFIG_PATH = path.join(BASE_DIR, 'config.json');
const COOKIES_PATH = path.join(BASE_DIR, 'cookies.json');

// 浏览器扩展自动同步 cookie 的目标域清单（= 各域实际 store key）。
// dom-pointer 扩展侦测到这些域的 cookie 变化时推给 server，server 按此白名单落盘。
// 详见 docs/superpowers/specs/2026-07-28-扩展自动同步cookie-design.md
const DEFAULT_SYNC_DOMAINS = [
  'mydb.jdfmgt.com',
  'xingyun.jd.com',
  'taishan.jd.com',
  'joyspace.jd.com',
  'es.tpaas.jd.com',
  'dongmonitor.jd.com',
  'schedule.jd.com',
];

const DEFAULT_CONFIG = {
  browserPath: null,
  syncDomains: DEFAULT_SYNC_DOMAINS,
  websocketPort: 17007,
  db: {
    tableStyle: 'auto',
    wideThreshold: 6,
    defaultLimit: 200,
  },
};

// 常见 Chromium 系浏览器可执行文件路径（macOS 优先）
const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];

function ensureBaseDir() {
  if (!fs.existsSync(BASE_DIR)) {
    fs.mkdirSync(BASE_DIR, { recursive: true, mode: 0o700 });
  }
}

function detectBrowserPath() {
  for (const p of CHROME_CANDIDATES) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {}
  }
  return null;
}

// 深合并默认值（只处理一层嵌套 db）
function mergeConfig(loaded) {
  const cfg = {
    ...DEFAULT_CONFIG,
    ...loaded,
    db: { ...DEFAULT_CONFIG.db, ...(loaded && loaded.db) },
  };
  return cfg;
}

function loadConfig() {
  ensureBaseDir();
  let loaded = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      loaded = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch (_) {
      loaded = {};
    }
  }
  const cfg = mergeConfig(loaded);
  // browserPath 缺失则探测并落盘（按需生成）
  if (!cfg.browserPath) {
    cfg.browserPath = detectBrowserPath();
    saveConfig(cfg);
  }
  return cfg;
}

function saveConfig(cfg) {
  ensureBaseDir();
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
}

module.exports = {
  HOME,
  BASE_DIR,
  CONFIG_PATH,
  COOKIES_PATH,
  DEFAULT_CONFIG,
  ensureBaseDir,
  detectBrowserPath,
  loadConfig,
  saveConfig,
};
