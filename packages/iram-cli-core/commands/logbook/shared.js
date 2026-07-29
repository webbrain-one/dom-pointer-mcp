'use strict';

const { parseArgs } = require('../../lib/args');
const auth = require('../../lib/auth');
const output = require('../../lib/output');
const config = require('../../lib/config');

// ===== Logbook 平台常量 =====
// Logbook（DongMonitor）走 origin-gateway-new 这套 OIDC SSO，与行云复用的 .jd.com
// SSO 不通用（实测直接带行云 cookie 打接口返回 401 + sso_redirect_url）。因此独立
// 登录 dongmonitor.jd.com（allCookies:true，含 origin-gateway 态相关 cookie）。
//
// 请求发到 dongmonitor.jd.com/api，靠 x-proxy-opts 头让前端网关转发到内网真实服务。
// token 头是前端打包进 JS 的固定常量（非用户会话凭证）：
//   - hostApi/queryApi → LOGBOOK_QUERY_TOKEN + app:logbook-web + pin:erp
//   - tianweiApi(含 tianmeng_search) → token-origin
// 真正做鉴权的是 OIDC 换来的 ssa.origin-gateway 会话 cookie + pin(erp)。
const LOGBOOK_DOMAIN = 'dongmonitor.jd.com';
const LOGBOOK_ORIGIN = 'https://dongmonitor.jd.com';
const API_BASE = 'https://dongmonitor.jd.com/api';
const REQUIRED_COOKIE = 'sso.jd.com';
const LOGIN_URL = 'https://dongmonitor.jd.com';
// API 请求的 Referer 仍用真实页面路径（网关可能校验），与登录跳转 URL 解耦
const REFERER = 'https://dongmonitor.jd.com/logbook/query/grep';

// 前端硬编码的网关标识 token（origin-logbook/<ver>/js/*.js 拦截器常量）。
// 随前端大改版可能变；届时抓包 queryApi 的 token 头即可更新。
const LOGBOOK_QUERY_TOKEN = 'hq7trmgLUwtTcLNRz0t9bpKQPfQLgJQk';
const TOKEN_ORIGIN = 'token-origin';
const OIDC_CLIENT_ID = 'origin-gateway-new';

// 登录时在 dongmonitor 页面读 erp（Vuex getters/state；document.cookie 无 _erp）。
const ERP_EVAL = `(function(){
  try{
    var m=document.cookie.match(/(?:^|;\\s*)_erp=([^;]+)/); if(m) return decodeURIComponent(m[1]);
    var app=document.querySelector('#app'); var vm=app&&app.__vue__;
    if(vm&&vm.$store){
      var g=vm.$store.getters, s=vm.$store.state;
      return (g&&g.erp)||(s&&(s.erp||(s.user&&s.user.erp)))||'';
    }
  }catch(e){}
  return '';
})()`;

// x-proxy-opts：告诉网关把 /api/<gw>/... 转发到哪个内网服务。以抓包为准，
// 注意 queryApi 真实是 logbook-api-jdos.jd.local（webcli 里的 log.query.jd.local 已过时）。
const PROXY_OPTS = {
  hostApi: JSON.stringify({ target: 'http://api.origin.jd.com/', pathRewrite: { '^/api/hostApi': '/api' } }),
  originApi: JSON.stringify({ target: 'http://api.origin.jd.com/', pathRewrite: { '^/api/origin': '/api' } }),
  queryApi: JSON.stringify({ target: 'http://logbook-api-jdos.jd.local/', pathRewrite: { '^/api/queryApi': '' } }),
  tianweiApi: JSON.stringify({ target: 'http://tianwei-gateway.jd.local/', pathRewrite: { '^/api/tianweiApi': '' } }),
  diggerApiHistory: JSON.stringify({ target: 'http://digger-openapi.jd.local/', pathRewrite: { '^/api/diggerApiHistory': '' } }),
  userApi: JSON.stringify({ target: 'http://api.origin.jd.com/', pathRewrite: { '^/api/user': '/api/user' } }),
};

const DEFAULT_PLATFORM = 'jdos';
const DEFAULT_TENANT = 'JDT';
const DEFAULT_SOURCE = 'jdos-release';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ===== 底层 fetch（读 set-cookie / location，供 OIDC 换态） =====
// 不复用 lib/http.request：它把 302 当 AuthError 且不暴露响应头。
async function rawFetch(url, { method = 'GET', headers = {}, body = null, cookieHeader = '', redirect = 'manual' } = {}) {
  const finalHeaders = { ...headers };
  if (cookieHeader) finalHeaders['Cookie'] = cookieHeader;
  let resp;
  try {
    resp = await fetch(url, { method, headers: finalHeaders, body, redirect });
  } catch (e) {
    const err = new Error(`网络请求失败：${e.message}`);
    err.errorType = 'network';
    throw err;
  }
  const status = resp.status;
  const text = await resp.text().catch(() => '');
  // getSetCookie() 保留多条 set-cookie（Node 20+）
  let setCookies = [];
  try {
    setCookies = resp.headers.getSetCookie ? resp.headers.getSetCookie() : [];
  } catch (_) {
    const sc = resp.headers.get('set-cookie');
    if (sc) setCookies = [sc];
  }
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_) {
    json = null;
  }
  return { status, text, json, location: resp.headers.get('location') || '', setCookies };
}

function authErr(msg) {
  const e = new Error(msg);
  e.errorType = 'auth';
  return e;
}

// 响应是否为登录失效（origin-gateway 未授权时的固定形态）
function isAuthFailure(res) {
  if (!res) return false;
  if (res.status === 401 || res.status === 403) return true;
  const j = res.json;
  if (j && (j.statusCode === 401 || j.sso_redirect_url || j.redirectLocation)) return true;
  return false;
}

// ===== 认证 =====
function loadStoredCookie() {
  return auth.getCookieHeader(LOGBOOK_DOMAIN);
}

// erp 缓存在 cookie store 的 entry 扩展字段里（登录时抓存，供 pin 头用）。
function getStoredErp() {
  const store = auth.loadCookieStore();
  const entry = store[LOGBOOK_DOMAIN];
  return (entry && entry.erp) || '';
}

function setStoredErp(erp) {
  if (!erp) return;
  const store = auth.loadCookieStore();
  if (!store[LOGBOOK_DOMAIN]) return;
  store[LOGBOOK_DOMAIN].erp = erp;
  auth.saveCookieStore(store);
}

async function getCookieOrThrow(allowLogin) {
  const ch = loadStoredCookie();
  if (ch) return ch;
  if (!allowLogin) {
    throw authErr(auth.authErrorMessage({ platform: 'Logbook', loginUrl: LOGIN_URL, loginCmd: 'iramcli logbook login' }));
  }
  process.stderr.write('未检测到 Logbook 登录态，正在打开浏览器登录（登录后自动继续，超时 180s）…\n');
  const { cookieHeader, pageValue } = await auth.login({
    domain: LOGBOOK_DOMAIN,
    loginUrl: LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
    timeoutMs: 180000,
    evalOnCapture: ERP_EVAL,
  });
  if (pageValue) setStoredErp(String(pageValue).trim());
  return cookieHeader;
}

async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    throw authErr(auth.authErrorMessage({ platform: 'Logbook', loginUrl: LOGIN_URL, loginCmd: 'iramcli logbook login', expired: true }));
  }
  process.stderr.write('Logbook 登录态失效，正在打开浏览器重新登录…\n');
  const { cookieHeader, pageValue } = await auth.login({
    domain: LOGBOOK_DOMAIN,
    loginUrl: LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
    timeoutMs: 180000,
    evalOnCapture: ERP_EVAL,
  });
  if (pageValue) setStoredErp(String(pageValue).trim());
  return cookieHeader;
}

// OIDC 换态：用 SSO cookie 打 ssa.jd.com/oidc/authorize 拿 oidc.code，回递给
// dongmonitor 代理接口，网关消费 code 后种下 ssa.origin-gateway 会话 cookie。
// 返回补全后的 cookieHeader（原 cookie + gateway 态）。
async function establishGatewaySession(cookieHeader) {
  const redirectUri = 'http://api.origin.jd.com/api/origin_metadata/v1/resource/query_by_app';
  const authUrl =
    `https://ssa.jd.com/oidc/authorize?oauth2ParamPrefixPolicy=Oidc&scope=openid&response_type=code` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}&state=x&nonce=y&client_id=${OIDC_CLIENT_ID}`;
  const authRes = await rawFetch(authUrl, { cookieHeader });
  // SSO 未登录时不会种 oidc.qc，而是 302 到 passport
  let oidcQc = '';
  for (const sc of authRes.setCookies) {
    const m = sc.match(/ssa\.oidc\.qc=([^;]+)/);
    if (m) oidcQc = m[1];
  }
  if (!oidcQc) {
    throw authErr('OIDC 换态失败：SSO cookie 可能已失效，请重新登录 Logbook。');
  }
  const withQc = `${cookieHeader}; ssa.oidc.qc=${oidcQc}`;
  const warmUrl = `${API_BASE}/hostApi/origin_metadata/v1/resource/query_by_app?platform=jdos&appCode=ccs-am-server`;
  const warmRes = await rawFetch(warmUrl, {
    cookieHeader: withQc,
    headers: {
      Accept: 'application/json, text/plain, */*',
      'x-proxy-opts': PROXY_OPTS.hostApi,
      app: 'logbook-web',
      token: LOGBOOK_QUERY_TOKEN,
      Referer: REFERER,
    },
  });
  const gw = {};
  for (const sc of warmRes.setCookies) {
    const m = sc.match(/(ssa\.origin-gateway|ssa\.global\.ticket)=([^;]+)/);
    if (m) gw[m[1]] = m[2];
  }
  if (!gw['ssa.origin-gateway']) {
    // 有些情况下 warm 直接 200 且沿用已有 gateway cookie（cookieHeader 里已带）
    if (isAuthFailure(warmRes)) {
      throw authErr('OIDC 换态失败：网关未授权（可能无 Logbook 访问权限）。');
    }
    return cookieHeader;
  }
  const extra = Object.entries(gw)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  return `${cookieHeader}; ${extra}`;
}

// ===== 网关请求 =====
function gatewayHeaders(apiPath, erp) {
  const p = String(apiPath || '');
  const headers = {
    Accept: 'application/json, text/plain, */*',
    Referer: REFERER,
  };
  if (p.includes('/tianweiApi/')) {
    headers['x-proxy-opts'] = PROXY_OPTS.tianweiApi;
    headers.token = TOKEN_ORIGIN;
    headers.tenant = DEFAULT_TENANT;
  } else if (p.includes('/diggerApiHistory/')) {
    headers['x-proxy-opts'] = PROXY_OPTS.diggerApiHistory;
    headers.token = LOGBOOK_QUERY_TOKEN;
    headers.app = 'logbook-web';
  } else if (p.includes('/queryApi/')) {
    headers['x-proxy-opts'] = PROXY_OPTS.queryApi;
    headers.token = LOGBOOK_QUERY_TOKEN;
    headers.app = 'logbook-web';
  } else if (p.includes('/hostApi/')) {
    headers['x-proxy-opts'] = PROXY_OPTS.hostApi;
    headers.token = LOGBOOK_QUERY_TOKEN;
    headers.app = 'logbook-web';
  } else if (p.includes('/origin/')) {
    headers['x-proxy-opts'] = PROXY_OPTS.originApi;
    headers.token = LOGBOOK_QUERY_TOKEN;
    headers.app = 'logbook-web';
  } else if (p.includes('/user/')) {
    headers['x-proxy-opts'] = PROXY_OPTS.userApi;
    headers.token = LOGBOOK_QUERY_TOKEN;
    headers.app = 'logbook-web';
  }
  if (erp) headers.pin = erp;
  return headers;
}

// client：封装 OIDC 换态 + gateway 请求 + 失效重试。
function createClient(cookieRef, allowLogin, initialErp) {
  let sessionCookie = null; // 换态后的完整 cookie（含 gateway 态）
  let erp = String(initialErp || '').trim();

  async function ensureSession() {
    if (sessionCookie) return;
    try {
      sessionCookie = await establishGatewaySession(cookieRef.value);
    } catch (e) {
      if (e.errorType === 'auth') {
        cookieRef.value = await reloginOrThrow(allowLogin);
        sessionCookie = await establishGatewaySession(cookieRef.value);
      } else {
        throw e;
      }
    }
  }

  async function call(apiPath, { method = 'GET', body = null } = {}) {
    await ensureSession();
    const url = apiPath.startsWith('http') ? apiPath : `${API_BASE}${apiPath}`;
    const headers = gatewayHeaders(apiPath, erp);
    let payload = null;
    if (body != null) {
      headers['Content-Type'] = 'application/json;charset=UTF-8';
      payload = JSON.stringify(body);
    }
    let res = await rawFetch(url, { method, headers, body: payload, cookieHeader: sessionCookie });
    if (isAuthFailure(res)) {
      // 会话过期：重新换态一次再试
      sessionCookie = null;
      await ensureSession();
      res = await rawFetch(url, { method, headers: gatewayHeaders(apiPath, erp), body: payload, cookieHeader: sessionCookie });
      if (isAuthFailure(res)) {
        throw authErr('Logbook 网关鉴权失败（换态后仍 401）。');
      }
    }
    return res;
  }

  return {
    async getErp() {
      if (erp) return erp;
      const res = await call('/user/v1/info?__skipSsoLoc=1&__src=main');
      const d = (res.json && (res.json.data || res.json)) || {};
      erp = String(d.erp || d.pin || '').trim();
      return erp;
    },
    get(apiPath, params) {
      const query = params
        ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString()
        : '';
      return call(`${apiPath}${query}`, { method: 'GET' });
    },
    post(apiPath, body) {
      return call(apiPath, { method: 'POST', body });
    },
  };
}

// 从接口响应里解包业务 data（catalog/grep 用）
function unwrapData(res, action) {
  const body = res && res.json;
  if (!body) {
    const e = new Error(`logbook ${action} 失败：非 JSON 响应（HTTP ${res && res.status}）`);
    e.errorType = 'network';
    throw e;
  }
  const code = Number(body.code);
  if (code === 200 || code === 0 || body.success === true) return body.data != null ? body.data : body;
  if (body.resources || Array.isArray(body) || body.messages || body.results) return body;
  const e = new Error(`logbook ${action} 失败：${body.message || body.msg || `code=${body.code}`} (HTTP ${res.status})`);
  e.errorType = 'network';
  throw e;
}

// ===== 参数前置 =====
async function prep(argv, spec) {
  const parsed = parseArgs(argv, spec);
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const cookieRef = { value: await getCookieOrThrow(autoLogin) };
  const erp = (parsed.erp || '').trim() || getStoredErp();
  const client = createClient(cookieRef, autoLogin, erp);
  return { parsed, asJson, autoLogin, cookieRef, client };
}

// ===== 输出辅助 =====
function emitRows(asJson, { columns, rows }, extra = {}) {
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, count: rows.length, ...extra, rows }) + '\n');
    return 0;
  }
  if (!rows.length) {
    process.stdout.write('（无匹配结果）\n');
    return 0;
  }
  const cols = columns.map((name) => ({ name }));
  process.stdout.write(output.renderTable({ columns: cols, rows }, { style: 'horizontal' }));
  process.stdout.write('\n');
  return 0;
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
  parseArgs,
  auth,
  output,
  config,
  LOGBOOK_DOMAIN,
  LOGBOOK_ORIGIN,
  API_BASE,
  REQUIRED_COOKIE,
  LOGIN_URL,
  LOGBOOK_QUERY_TOKEN,
  TOKEN_ORIGIN,
  ERP_EVAL,
  PROXY_OPTS,
  DEFAULT_PLATFORM,
  DEFAULT_TENANT,
  DEFAULT_SOURCE,
  sleep,
  rawFetch,
  authErr,
  isAuthFailure,
  getCookieOrThrow,
  reloginOrThrow,
  getStoredErp,
  setStoredErp,
  establishGatewaySession,
  createClient,
  unwrapData,
  prep,
  emitRows,
  fail,
  failFromErr,
};
