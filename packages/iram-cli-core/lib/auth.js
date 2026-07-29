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

module.exports = {
  loadCookieStore,
  saveCookieStore,
  getCookieHeader,
  setCookie,
  getStatus,
  login,
};
