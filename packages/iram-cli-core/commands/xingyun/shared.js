'use strict';

const fs = require('fs');
const path = require('path');
const { parseArgs } = require('../../lib/args');
const http = require('../../lib/http');
const auth = require('../../lib/auth');
const output = require('../../lib/output');
const config = require('../../lib/config');

// ===== 行云平台常量 =====
// 登录在 xingyun.jd.com（SSO 把登录态种到 .jd.com 全域，jcd.jd.com API 借此鉴权），
// cookie 抓全量存到 xingyun.jd.com 键下。
const XINGYUN_DOMAIN = 'xingyun.jd.com';
const XINGYUN_LOGIN_URL = 'http://xingyun.jd.com/jdosCD/ls/apps';
const REQUIRED_COOKIE = 'sso.jd.com';
const API_BASE = 'http://jcd.jd.com';

const DEFAULT_LOG_PATHS = [
  '/export/App/logs/server.log',
  '/export/Logs/server.log',
  '/export/App/logs/app.log',
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ===== 底层：调用行云内部 API =====
async function fetchApi(cookieHeader, apiPath, opts = {}) {
  const method = opts.method || 'GET';
  // JDT(京东科技)租户的 builder 接口需要 /jdt 前缀，否则返回空数组；/jdos/api 接口无此要求
  const normalizedPath = apiPath.replace(/^\/jdos\/builder\//, '/jdt/jdos/builder/');
  const url = `${API_BASE}${normalizedPath}`;
  const headers = { 'X-Tenant': 'ls', 'Content-Type': 'application/json' };
  const body = opts.body !== undefined ? JSON.stringify(opts.body) : null;
  const { json } = await http.request(url, { method, headers, body, cookieHeader });
  // 行云 SSO 失效：HTTP 仍是 200，但业务码含 login error（data 指向 sso 登录页）
  if (json && json.success === false && (json.code === 500400 || /login/i.test(json.message || ''))) {
    throw new http.AuthError('行云登录态失效（SSO 需重新登录）');
  }
  return json;
}

async function getCookieOrThrow(allowLogin) {
  const ch = auth.getCookieHeader(XINGYUN_DOMAIN);
  if (ch) return ch;
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: '行云', loginUrl: XINGYUN_LOGIN_URL, loginCmd: 'iramcli xingyun login' }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('未检测到行云登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  const { cookieHeader } = await auth.login({
    domain: XINGYUN_DOMAIN,
    loginUrl: XINGYUN_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: '行云', loginUrl: XINGYUN_LOGIN_URL, loginCmd: 'iramcli xingyun login', expired: true }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('行云登录态失效，正在打开浏览器重新登录…\n');
  const { cookieHeader } = await auth.login({
    domain: XINGYUN_DOMAIN,
    loginUrl: XINGYUN_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

// 带 403/SSO 自愈的 API 调用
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

const appInfoCache = new Map();
async function getAppInfo(cookieRef, allowLogin, appCode) {
  if (appInfoCache.has(appCode)) return appInfoCache.get(appCode);
  const result = await apiWithAuth(cookieRef, allowLogin, `/jdos/api/apps/${appCode}`);
  if (!result || result.code !== 200 || !result.data) {
    const e = new Error(`应用 "${appCode}" 不存在或无权限访问`);
    e.errorType = 'args';
    throw e;
  }
  appInfoCache.set(appCode, result.data);
  return result.data;
}

async function getSystemName(cookieRef, allowLogin, appCode) {
  const info = await getAppInfo(cookieRef, allowLogin, appCode);
  return info.systemName;
}

// ===== 格式化辅助 =====
function formatDurationMs(ms) {
  if (!ms) return '';
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const remainSec = sec % 60;
  return remainSec ? `${min}m${remainSec}s` : `${min}m`;
}

function formatBuildStatus(status) {
  if (!status) return '未执行';
  const map = { succeed: '✅ 成功', failed: '❌ 失败', building: '🔨 构建中', running: '🔨 构建中', queued: '⏳ 排队中', cancelled: '⛔ 取消' };
  return map[status] || status;
}

function formatStageDuration(start, end) {
  if (!start || !end) return '';
  try {
    const s = new Date(start.replace(/ \+0800.*/, '+08:00'));
    const e = new Date(end.replace(/ \+0800.*/, '+08:00'));
    const diffMs = e - s;
    if (isNaN(diffMs) || diffMs < 0) return '';
    return formatDurationMs(diffMs);
  } catch (_) {
    return '';
  }
}

// ===== 通用参数/前置 =====
function commonFlags(extraString = []) {
  return { string: ['group', 'limit', ...extraString], boolean: ['json', 'auto-login'] };
}

async function prep(argv, extraString) {
  const parsed = parseArgs(argv, commonFlags(extraString));
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const cookieRef = { value: await getCookieOrThrow(autoLogin) };
  return { parsed, asJson, autoLogin, cookieRef };
}

// ===== 日志共享辅助 =====
async function resolveGroup(cookieRef, autoLogin, app, groupName) {
  if (groupName) return groupName;
  const result = await apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/group?pageNum=1&pageSize=100&needTotalCount=true`);
  const groups = (result && result.data && result.data.list) || [];
  const preGroups = groups.filter((g) => g.environment === 'pre');
  if (preGroups.length === 1) return preGroups[0].groupName;
  if (preGroups.length > 1) throw errArgs(`有多个预发分组，请指定 --group: ${preGroups.map((g) => g.groupName).join(', ')}`);
  if (groups.length === 1) return groups[0].groupName;
  if (groups.length > 1) throw errArgs(`有多个分组，请指定 --group: ${groups.map((g) => g.groupName).join(', ')}`);
  throw errArgs(`应用 "${app}" 没有分组`);
}

async function probeLogFile(cookieRef, autoLogin, app, group, ip) {
  for (const p of DEFAULT_LOG_PATHS) {
    try {
      const probe = await apiWithAuth(cookieRef, autoLogin, `/jdos/api/logbook/apps/${app}/getSceneLogs`, {
        method: 'POST',
        body: { appName: app, file: p, ip, maxLines: 1, reverseScan: true, showPlain: true, scanRange: 1, groupName: group, excludedWords: [], includedWord: '', regexMatch: false, ignoreCase: false, offset: '', fileSize: null, direction: null },
      });
      const data = (probe && probe.data) || probe;
      if ((data && data.messages && data.messages.length > 0) || (data && data.fileSizeByte > 0)) return p;
    } catch (_) {}
  }
  return DEFAULT_LOG_PATHS[0];
}

// updateCluster 部署 body 模板
function buildDeployBody(image, assignConfigUuid, env) {
  return {
    applyType: 'UpdateCluster', updateType: 'RollingUpdate', image, assignConfigUuid,
    rollingUpdateNum: 1, rollingUpdatePeriod: 60, rollingUpdateType: 1, createPodNumber: 1,
    batches: 1, batchesPreview: [], jsfStatus: 'active', lbStatus: 'active', npStatus: 'active',
    startApp: 'active', useReplaced: true, curGroupEnv: env || 'pre', hasPreEnv: true,
    jenStatus: 'inactive', jenPort: '', isBlankCluster: false, deployProcessText: '', groupType: 1,
    updateStrategy: { maxUnavailable: 25, maxSurge: 25 }, isNewDeployment: false, deployProImage: false,
    updateUseNewPage: false, keepJsfStatus: false, userOperations: 'multiRegion', hotDeployEnable: true,
    description: '', isUpgrade: null,
  };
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

function errArgs(msg) {
  const e = new Error(msg);
  e.errorType = 'args';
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
  fs, path, parseArgs, http, auth, output, config,
  XINGYUN_DOMAIN, XINGYUN_LOGIN_URL, REQUIRED_COOKIE, API_BASE, DEFAULT_LOG_PATHS,
  sleep, fetchApi, getCookieOrThrow, reloginOrThrow, apiWithAuth, getAppInfo, getSystemName,
  formatDurationMs, formatBuildStatus, formatStageDuration,
  commonFlags, prep, resolveGroup, probeLogFile, buildDeployBody,
  emitRows, errArgs, fail, failFromErr,
};
