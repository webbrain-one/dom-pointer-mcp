'use strict';

// ===== easyjob（schedule.jd.com 泰山定时任务，只读查询）共享层 =====
//
// 认证：schedule.jd.com 有独立会话 cookie（schedule-session-id），走京东 SSO
// （ssa.jd.com + libra.jd.com，system=schedule-console）。不能复用 xingyun/taishan
// 的 cookie，需单独登录（同一京东 SSO 账号）。
//
// Auth-Fp 头：部分接口带一个 HS256 JWT（Auth-Fp），密钥为 /framework/principal
// 返回的 paramMap.fp（32位 hex 当字符串用），payload={iat:秒, exp:iat+360, oth:毫秒+180000}。
// 查询接口靠 cookie 即可鉴权，Auth-Fp 非必需；为稳妥统一带上（已验证签名正确）。

const crypto = require('crypto');
const { parseArgs } = require('../../lib/args');
const http = require('../../lib/http');
const auth = require('../../lib/auth');
const output = require('../../lib/output');

const EASYJOB_DOMAIN = 'schedule.jd.com';
const EASYJOB_LOGIN_URL = 'https://schedule.jd.com/app/list';
const REQUIRED_COOKIE = 'schedule-session-id';
const API_ORIGIN = 'https://schedule.jd.com';

// taskLog.status 状态码映射（抓包已知 16=成功；其余为常见调度状态推断，未知原样透传）
const TASK_STATUS = {
  1: '待执行',
  2: '执行中',
  8: '失败',
  16: '成功',
  32: '取消',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function formatTaskStatus(status) {
  const n = Number(status);
  return TASK_STATUS[n] ? `${TASK_STATUS[n]}(${n})` : String(status ?? '');
}

// ===== Auth-Fp 本地签发（HS256，密钥=principal.fp）=====
function b64u(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function signAuthFp(fp) {
  const now = Date.now();
  const iat = Math.floor(now / 1000);
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64u(JSON.stringify({ exp: iat + 360, iat, oth: now + 180000 }));
  const sig = b64u(crypto.createHmac('sha256', fp).update(header + '.' + payload).digest());
  return `${header}.${payload}.${sig}`;
}

// ===== 底层 API 调用 =====
async function fetchApi(cookieHeader, apiPath, opts = {}) {
  const method = opts.method || 'GET';
  const url = `${API_ORIGIN}${apiPath}`;
  const headers = {
    Accept: 'application/json, text/plain, */*',
    Referer: opts.referer || `${API_ORIGIN}/app/list`,
  };
  if (opts.fp) headers['Auth-Fp'] = signAuthFp(opts.fp);
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const body = opts.body !== undefined ? JSON.stringify(opts.body) : null;
  const { status, json, text } = await http.request(url, { method, headers, body, cookieHeader });
  if (!json) {
    if (status === 401 || status === 403) throw new http.AuthError('EasyJob 登录态失效（schedule.jd.com 需重新登录）');
    throw errBiz(`EasyJob 返回非 JSON 响应（HTTP ${status || 'unknown'}）`, (text || '').slice(0, 300));
  }
  // 业务错误形态：{status:410,error:'...NullPointerException',path,message}
  const bizStatus = Number(json.status);
  if (bizStatus && bizStatus >= 400) {
    if (bizStatus === 401 || bizStatus === 403) throw new http.AuthError('EasyJob 登录态失效（schedule.jd.com 需重新登录）');
    throw errBiz(`EasyJob API 错误（HTTP ${bizStatus}）：${json.error || json.message || ''}`);
  }
  return json;
}

// ===== 认证编排（schedule.jd.com 独立会话，不复用 xingyun/taishan）=====
async function getCookieOrThrow(allowLogin) {
  const ch = auth.getCookieHeader(EASYJOB_DOMAIN);
  if (ch) return ch;
  if (!allowLogin) {
    throw Object.assign(new Error(auth.authErrorMessage({ platform: 'EasyJob（schedule.jd.com）', loginUrl: EASYJOB_LOGIN_URL, loginCmd: 'iramcli easyjob login' })), { errorType: 'auth' });
  }
  process.stderr.write('未检测到 EasyJob 登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  const { cookieHeader } = await auth.login({
    domain: EASYJOB_DOMAIN,
    loginUrl: EASYJOB_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    throw Object.assign(new Error(auth.authErrorMessage({ platform: 'EasyJob（schedule.jd.com）', loginUrl: EASYJOB_LOGIN_URL, loginCmd: 'iramcli easyjob login', expired: true })), { errorType: 'auth' });
  }
  process.stderr.write('EasyJob 登录态失效，正在打开浏览器重新登录…\n');
  const { cookieHeader } = await auth.login({
    domain: EASYJOB_DOMAIN,
    loginUrl: EASYJOB_LOGIN_URL,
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

// principal.fp 缓存（一次会话签所有 Auth-Fp 用同一 fp）
let cachedFp = null;
async function getFp(cookieRef, allowLogin) {
  if (cachedFp) return cachedFp;
  const json = await apiWithAuth(cookieRef, allowLogin, '/framework/principal');
  cachedFp = json && json.paramMap && json.paramMap.fp;
  return cachedFp;
}

// ===== 任务匹配（jobName 长数字串 / description 描述 / jobClass 类名）=====
function jobMatches(job, token) {
  const name = String(job?.name ?? '');
  const desc = String(job?.description ?? '');
  const cls = String(job?.jobClass ?? '');
  const clsShort = cls.includes('.') ? cls.split('.').pop() : cls;
  return name === token || name.includes(token) || desc.includes(token) || cls.includes(token) || clsShort === token;
}

// ===== 通用前置 =====
function commonFlags(extraString = []) {
  return {
    string: ['app', 'job', 'task-log', 'limit', ...extraString],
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

function normApp(app) {
  const raw = String(app ?? '').trim();
  if (!raw) throw errArgs('缺少 --app（应用 appId，如 ccs_quality）');
  return raw;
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
  EASYJOB_DOMAIN,
  EASYJOB_LOGIN_URL,
  REQUIRED_COOKIE,
  API_ORIGIN,
  TASK_STATUS,
  sleep,
  formatTaskStatus,
  signAuthFp,
  fetchApi,
  getCookieOrThrow,
  reloginOrThrow,
  apiWithAuth,
  getFp,
  jobMatches,
  commonFlags,
  prep,
  normApp,
  parseArgs,
  auth,
  emitRows,
  errArgs,
  errBiz,
  fail,
  failFromErr,
};
