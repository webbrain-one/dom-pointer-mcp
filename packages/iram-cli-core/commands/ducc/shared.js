'use strict';

// ===== DUCC 配置中心（只读）共享层 =====
//
// 认证：登录域 taishan.jd.com，鉴权靠 .jd.com 全域 SSO cookie（sso.jd.com），
// 与行云同源，可直接复用 xingyun.jd.com 抓取的 cookie，零登录成本。
//
// 代理：请求发到 taishan.jd.com/api/duccApi/...，靠 x-proxy-opts 头让 taishan
// 网关代理转发到 console.ducc.jd.com（pathRewrite 去掉 /api/duccApi 前缀）。
// 漏掉这个头 API 会 404。

const { parseArgs } = require('../../lib/args');
const http = require('../../lib/http');
const auth = require('../../lib/auth');
const output = require('../../lib/output');

const DUCC_DOMAIN = 'taishan.jd.com';
const DUCC_LOGIN_URL = 'https://taishan.jd.com/ducc/web/nswork';
const REQUIRED_COOKIE = 'sso.jd.com';
const API_ORIGIN = 'https://taishan.jd.com';
const NSWORK_URL = 'https://taishan.jd.com/ducc/web/nswork';

// 代理到 DUCC 控制台后端（prod）
const PROXY_OPTS = JSON.stringify({
  target: 'http://console.ducc.jd.com',
  pathRewrite: { '^/api/duccApi': '/' },
});
// 测试环境走 test2.ducc.jd.com
const PROXY_OPTS_TEST = JSON.stringify({
  target: 'http://test2.ducc.jd.com',
  pathRewrite: { '^/api/duccApi': '/' },
});

const DEFAULT_CONFIG_ENV = 'idc';
const ID_RE = /^\d+$/;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ===== env / configEnv 归一化 =====
function isTestEnv(env) {
  return String(env ?? '').trim().toLowerCase() === 'test';
}

// 业务环境 → DUCC configEnv：idc/生产/线上 → online；预发 → pre；其他原样透传
function normalizeConfigEnv(value = 'online') {
  const raw = String(value ?? '').trim();
  if (!raw) return 'online';
  const n = raw.toLowerCase();
  if (['online', 'prod', 'product', 'production', 'idc', '生产', '线上'].includes(n)) return 'online';
  if (['pre', 'prepub', 'pre-public', 'preview', 'staging', 'stage', '预发', '预发布'].includes(n)) return 'pre';
  return raw;
}

function proxyOptsFor(env) {
  return isTestEnv(env) ? PROXY_OPTS_TEST : PROXY_OPTS;
}

// ===== scoped ref 解析（id / name / name:id / id:name）=====
function parseScopedRef(value, label) {
  const raw = String(value ?? '').trim();
  if (!raw) throw errArgs(`${label} 不能为空`);
  if (ID_RE.test(raw)) return { id: raw, name: '' };
  const idName = raw.match(/^(\d+):(.+)$/);
  if (idName) return { id: idName[1], name: idName[2].trim() };
  const nameId = raw.match(/^(.+):(\d+)$/);
  if (nameId) return { id: nameId[2], name: nameId[1].trim() };
  return { id: '', name: raw };
}

function normLookup(v) {
  return String(v ?? '').trim().toLowerCase();
}

// 从记录列表中按 code/name 精确挑一条；重名给出消歧提示
function pickRecordByName(records, name, label) {
  if (!Array.isArray(records) || records.length === 0) {
    throw errBiz(`未找到 ${label}: ${name}`);
  }
  const target = normLookup(name);
  const matches = records.filter((r) => normLookup(r?.code) === target || normLookup(r?.name) === target);
  if (matches.length === 0) throw errBiz(`未找到 ${label}: ${name}`);
  const codeMatches = matches.filter((r) => normLookup(r?.code) === target);
  if (codeMatches.length === 1) return codeMatches[0];
  if (matches.length === 1) return matches[0];
  const options = matches.map((r) => `${r.code || r.name}:${r.id}`).join(', ');
  throw errArgs(`${label} "${name}" 有多个匹配，请用 id 或 name:id 消歧，例如：${options}`);
}

// ===== 底层 API 调用（带 x-proxy-opts 代理头）=====
async function fetchApi(cookieHeader, apiPath, opts = {}) {
  const method = opts.method || 'GET';
  const url = `${API_ORIGIN}${apiPath}`;
  const headers = {
    Accept: 'application/json, text/plain, */*',
    'config-env': normalizeConfigEnv(opts.configEnv || DEFAULT_CONFIG_ENV),
    'x-proxy-opts': opts.proxyOpts || PROXY_OPTS,
    Referer: opts.referer || NSWORK_URL,
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const body = opts.body !== undefined ? JSON.stringify(opts.body) : null;
  const { status, json, text } = await http.request(url, { method, headers, body, cookieHeader });
  if (!json) {
    // 非 JSON 通常是被网关重定向到 SSO 登录页
    if (status === 401 || status === 403) throw new http.AuthError('DUCC 登录态失效（SSO 需重新登录）');
    throw errBiz(`DUCC 返回非 JSON 响应（HTTP ${status || 'unknown'}）`);
  }
  const code = Number(json.code ?? json.status);
  if (code && code !== 200) {
    if (isAuthPayload(json, code)) throw new http.AuthError('DUCC 登录态失效（SSO 需重新登录）');
    throw errBiz(json.message || json.msg || `DUCC API 错误（code=${code}）`);
  }
  return json;
}

function isAuthPayload(payload, status) {
  if (status === 401 || status === 403) return true;
  const code = Number(payload?.code);
  const statusCode = Number(payload?.status);
  if (code === 401 || code === 403 || statusCode === 401 || statusCode === 403) return true;
  const message = String(payload?.message || payload?.msg || '').toLowerCase();
  return /login|未登录|sso|auth/.test(message);
}

// ===== 认证编排（复用 xingyun 存的 .jd.com SSO cookie）=====
async function getCookieOrThrow(allowLogin) {
  const ch = auth.getCookieHeader(DUCC_DOMAIN) || auth.getCookieHeader('xingyun.jd.com');
  if (ch) return ch;
  if (!allowLogin) {
    throw Object.assign(new Error(auth.authErrorMessage({ platform: 'DUCC（taishan.jd.com）', loginUrl: DUCC_LOGIN_URL, loginCmd: 'iramcli ducc login' })), { errorType: 'auth' });
  }
  process.stderr.write('未检测到 DUCC 登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  const { cookieHeader } = await auth.login({
    domain: DUCC_DOMAIN,
    loginUrl: DUCC_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    throw Object.assign(new Error(auth.authErrorMessage({ platform: 'DUCC（taishan.jd.com）', loginUrl: DUCC_LOGIN_URL, loginCmd: 'iramcli ducc login', expired: true })), { errorType: 'auth' });
  }
  process.stderr.write('DUCC 登录态失效，正在打开浏览器重新登录…\n');
  const { cookieHeader } = await auth.login({
    domain: DUCC_DOMAIN,
    loginUrl: DUCC_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

// 带 SSO 自愈的 API 调用（cookieRef = {value} 便于重登后就地更新）
async function apiWithAuth(cookieRef, allowLogin, apiPath, opts) {
  try {
    return await fetchApi(cookieRef.value, apiPath, opts);
  } catch (e) {
    if (e instanceof http.AuthError) {
      cookieRef.value = await reloginOrThrow(allowLogin);
      return await fetchApi(cookieRef.value, apiPath, opts);
    }
    throw e;
  }
}

// ===== 通用前置 =====
function commonFlags(extraString = []) {
  return {
    string: ['namespace', 'configuration', 'ducc-profile', 'profile', 'config-env', 'env', 'page-size', 'max-pages', ...extraString],
    boolean: ['json', 'auto-login', 'details'],
  };
}

async function prep(argv, extraString) {
  const parsed = parseArgs(argv, commonFlags(extraString));
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const cookieRef = { value: await getCookieOrThrow(autoLogin) };
  return { parsed, asJson, autoLogin, cookieRef };
}

// ===== 输出辅助 =====
function emitRows(asJson, { columns, rows }, style = 'auto') {
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, count: rows.length, rows }) + '\n');
    return 0;
  }
  const cols = columns.map((name) => ({ name }));
  process.stdout.write(output.renderTable({ columns: cols, rows }, { style }));
  process.stdout.write('\n');
  return 0;
}

// 只输出单个纯文本值（config 默认输出 value，脚本友好）
function emitValue(asJson, value, meta) {
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, value, ...(meta || {}) }) + '\n');
    return 0;
  }
  process.stdout.write(String(value) + '\n');
  return 0;
}

function errArgs(msg, detail) {
  return Object.assign(new Error(msg), { errorType: 'args', detail: detail || null });
}

function errBiz(msg, detail) {
  return Object.assign(new Error(msg), { errorType: 'biz', detail: detail || null });
}

function fail(asJson, errorType, message, detail, code) {
  if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType, message, detail: detail || null }) + '\n');
  else process.stderr.write(`错误：${message}\n`);
  return code;
}

function failFromErr(asJson, e) {
  const type = e.errorType || 'network';
  const code = type === 'args' ? 2 : type === 'auth' ? 3 : type === 'biz' ? 4 : 5;
  return fail(asJson, type, e.message, e.detail || null, code);
}

module.exports = {
  DUCC_DOMAIN,
  DUCC_LOGIN_URL,
  REQUIRED_COOKIE,
  API_ORIGIN,
  NSWORK_URL,
  DEFAULT_CONFIG_ENV,
  sleep,
  isTestEnv,
  normalizeConfigEnv,
  proxyOptsFor,
  parseScopedRef,
  pickRecordByName,
  fetchApi,
  getCookieOrThrow,
  reloginOrThrow,
  apiWithAuth,
  prep,
  parseArgs,
  auth,
  emitRows,
  emitValue,
  errArgs,
  errBiz,
  fail,
  failFromErr,
};
