'use strict';

const { parseArgs } = require('../../lib/args');
const http = require('../../lib/http');
const auth = require('../../lib/auth');
const output = require('../../lib/output');
const config = require('../../lib/config');

// ===== 行云 PMP 常量 =====
// PMP 复用行云 .jd.com SSO：cookie 抓全量存在 xingyun.jd.com 键下（与 xingyun 域共用一次登录）。
// 3 个 host + 3 个 appId：
//   xingyun.jd.com   → appId jacp          （spaces/cards/tasks/sprints/user、personHours、demand/task、sprint、card 编辑/删除）
//   jacp-pmp-s.jd.com → appId pmp           （project/query、workItem/audit）
//   jtime.jd.com     → appId jacp-worktime  （worktime/day、fill/worktime）
const PMP_DOMAIN = 'xingyun.jd.com';
const PMP_LOGIN_URL = 'http://xingyun.jd.com';
const REQUIRED_COOKIE = 'sso.jd.com';

const XINGYUN_BASE = 'http://xingyun.jd.com';
const PMP_BASE = 'http://jacp-pmp-s.jd.com';
const JTIME_BASE = 'http://jtime.jd.com';
const JTASK_BASE = 'http://jtask.jd.com';

// ===== 底层：调用 PMP API =====
// url 传完整 URL；appId 决定子服务网关鉴权头。
async function fetchApi(cookieHeader, url, opts = {}) {
  const method = opts.method || 'GET';
  const appId = opts.appId || 'jacp';
  const headers = { 'Accept': 'application/json', 'appId': appId };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json;charset=utf-8';
  const body = opts.body !== undefined ? JSON.stringify(opts.body) : null;
  const { json } = await http.request(url, { method, headers, body, cookieHeader });
  // SSO 失效：业务码含 login / 未登录
  if (json && json.success === false && (json.code === 500400 || /login/i.test(json.message || ''))) {
    throw new http.AuthError('行云登录态失效（SSO 需重新登录）');
  }
  return json;
}

async function getCookieOrThrow(allowLogin) {
  const ch = auth.getCookieHeader(PMP_DOMAIN);
  if (ch) return ch;
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: '行云', loginUrl: PMP_LOGIN_URL, loginCmd: 'iramcli pmp login' }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('未检测到行云登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  const { cookieHeader } = await auth.login({
    domain: PMP_DOMAIN,
    loginUrl: PMP_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: '行云', loginUrl: PMP_LOGIN_URL, loginCmd: 'iramcli pmp login', expired: true }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('行云登录态失效，正在打开浏览器重新登录…\n');
  const { cookieHeader } = await auth.login({
    domain: PMP_DOMAIN,
    loginUrl: PMP_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

// 带 SSO 自愈的 API 调用
async function apiWithAuth(cookieRef, allowLogin, url, opts) {
  try {
    return await fetchApi(cookieRef.value, url, opts);
  } catch (e) {
    if (e instanceof http.AuthError) {
      cookieRef.value = await reloginOrThrow(allowLogin);
      return await fetchApi(cookieRef.value, url, opts);
    }
    throw e;
  }
}

// 当前用户 erp/name
async function getMe(cookieRef, allowLogin) {
  const r = await apiWithAuth(cookieRef, allowLogin, `${XINGYUN_BASE}/jacp/api/v1/user/info`, { appId: 'jacp' });
  return { erp: r && r.data && r.data.erp, name: r && r.data && r.data.name };
}

// 当前用户完整 user 对象（hr/workload 等接口的 userList 元素）
async function getMeUser(cookieRef, allowLogin) {
  const r = await apiWithAuth(cookieRef, allowLogin, `${XINGYUN_BASE}/jacp/api/v1/user/info`, { appId: 'jacp' });
  const d = (r && r.data) || {};
  const org = d.organization || {};
  return {
    positionName: d.positionName || '',
    erp: d.erp,
    orgName: d.orgTierName || org.fullName || '',
    headImage: d.headImage || '',
    organization: org,
    name: d.name,
    orgId: org.code || '',
  };
}

// ===== 日期工具（东八区，跳周末） =====
// 返回本周一 0 点的毫秒时间戳（东八区）。
function thisMondayMs() {
  const now = new Date();
  const localDate = new Date(now.getTime() + 8 * 3600000);
  const dayOfWeek = localDate.getUTCDay();
  const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const monday = new Date(localDate.getTime() - daysToMonday * 86400000);
  const dateStr = monday.toISOString().slice(0, 10);
  return new Date(dateStr + 'T00:00:00+08:00').getTime();
}

function dateStrToMs(str) {
  const ms = new Date(String(str) + 'T00:00:00+08:00').getTime();
  if (isNaN(ms)) throw errArgs('日期格式错误，需为 YYYY-MM-DD：' + str);
  return ms;
}

function msToDateStr(ms) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
}

// 从 startMs 起收集 targetDays 个工作日（跳过周末），返回毫秒时间戳数组。
function collectWorkingDays(startMs, targetDays) {
  const dates = [];
  let ms = startMs;
  while (dates.length < targetDays) {
    const localDay = new Date(ms + 8 * 3600000).getUTCDay();
    if (localDay !== 0 && localDay !== 6) dates.push(ms);
    ms += 86400000;
  }
  return dates;
}

// ===== 通用参数/前置 =====
function commonFlags(extraString = [], extraBool = []) {
  return {
    string: ['space', 'card', 'task', 'keyword', 'status', 'page', 'size', 'content', 'erp', 'days', 'project', 'start', 'end', 'type', 'name', 'props', 'date', 'entity', 'percent', 'owner', 'weeks', ...extraString],
    boolean: ['json', 'auto-login', 'confirm', 'dry-run', 'mine', 'all-stages', ...extraBool],
  };
}

async function prep(argv, extraString, extraBool) {
  const parsed = parseArgs(argv, commonFlags(extraString, extraBool));
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const cookieRef = { value: await getCookieOrThrow(autoLogin) };
  return { parsed, asJson, autoLogin, cookieRef };
}

// ===== 输出辅助 =====
function emitRows(asJson, { columns, rows }) {
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, count: rows.length, rows }) + '\n');
    return 0;
  }
  const cols = columns.map((name) => ({ name }));
  process.stdout.write(output.renderTable({ columns: cols, rows }, { style: 'horizontal' }));
  process.stdout.write('\n');
  return 0;
}

// field/value 竖排结果（写命令用）
function emitFields(asJson, rows) {
  if (asJson) {
    const obj = {};
    for (const r of rows) obj[r.field] = r.value;
    process.stdout.write(JSON.stringify({ ok: true, ...obj }) + '\n');
    return 0;
  }
  process.stdout.write(output.renderTable({ columns: [{ name: 'field' }, { name: 'value' }], rows }, { style: 'horizontal' }));
  process.stdout.write('\n');
  return 0;
}

function errArgs(msg) {
  const e = new Error(msg);
  e.errorType = 'args';
  return e;
}

function errBiz(msg) {
  const e = new Error(msg);
  e.errorType = 'sql'; // 复用退出码 4（业务错误）
  return e;
}

function fail(asJson, errorType, message, detail, code) {
  if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType, message, detail: detail || null }) + '\n');
  else process.stderr.write(`错误：${message}\n`);
  return code;
}

function failFromErr(asJson, e) {
  const type = e.errorType || 'network';
  const code = type === 'args' ? 2 : type === 'auth' ? 3 : type === 'sql' ? 4 : 5;
  return fail(asJson, type, e.message, e.detail || null, code);
}

module.exports = {
  parseArgs, http, auth, output, config,
  PMP_DOMAIN, PMP_LOGIN_URL, REQUIRED_COOKIE, XINGYUN_BASE, PMP_BASE, JTIME_BASE, JTASK_BASE,
  fetchApi, getCookieOrThrow, reloginOrThrow, apiWithAuth, getMe, getMeUser,
  thisMondayMs, dateStrToMs, msToDateStr, collectWorkingDays,
  commonFlags, prep, emitRows, emitFields, errArgs, errBiz, fail, failFromErr,
};
