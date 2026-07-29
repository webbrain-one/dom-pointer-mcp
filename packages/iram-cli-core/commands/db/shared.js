'use strict';

// ===== MyDB SQL 查询共享层 =====
//
// 认证：MyDB 用自己的 rememberMe cookie（与 .jd.com SSO 互不通用），各登各的。
// 登录见 login.js（iramcli db login），本域读取同一份 mydb 缓存 cookie。

const fs = require('fs');
const { parseArgs } = require('../../lib/args');
const http = require('../../lib/http');
const auth = require('../../lib/auth');
const output = require('../../lib/output');

const MYDB_ORIGIN = 'https://mydb.jdfmgt.com';
const MYDB_DOMAIN = 'mydb.jdfmgt.com';
const MYDB_LOGIN_URL = MYDB_ORIGIN + '/';
const REQUIRED_COOKIE = 'rememberMe';

function dc() {
  return Date.now();
}

// 从 dbName（ip:port:schema(dbType)）提取 schema 名
function schemaOf(dbName) {
  if (!dbName) return '';
  // "mydb-xxx:3306:ccs_mob_erp(mysql)" 或 "data_detail_pre(CDS:mysql)"
  const m = dbName.match(/:([^:(]+)\(/);
  if (m) return m[1];
  const m2 = dbName.match(/^([^(:]+)\(/);
  return m2 ? m2[1] : dbName;
}

function dbTypeName(dbType, dbName) {
  if (dbName && /\(CDS/i.test(dbName)) return 'CDS';
  return dbType === 5 ? 'CDS' : 'mysql';
}

// 拉取全量数据源列表
async function fetchDataSources(cookieHeader, query = '') {
  // 注意：服务端 dataSourceList 接口的 query 参数实际不生效（始终返回全量），
  // 故关键字过滤在客户端按 dbName 包含匹配（大小写不敏感）完成。
  const url = `${MYDB_ORIGIN}/dataSourceList?_dc=${dc()}&query=${encodeURIComponent(query)}&page=1&start=0&limit=1000`;
  const { json } = await http.request(url, { method: 'GET', cookieHeader });
  if (!json || !json.resultInfo) {
    throw Object.assign(new Error('数据源列表返回异常'), { errorType: 'network' });
  }
  const list = json.resultInfo;
  const kw = String(query || '').trim().toLowerCase();
  if (!kw) return list;
  return list.filter((d) => (d.dbName || '').toLowerCase().includes(kw));
}

// 按 dbName 包含匹配解析数据源；多命中抛错列候选
function resolveDataSource(list, dsKeyword) {
  const kw = dsKeyword.toLowerCase();
  const matches = list.filter((d) => (d.dbName || '').toLowerCase().includes(kw));
  if (matches.length === 0) {
    const e = new Error(`未找到匹配数据源：${dsKeyword}`);
    e.errorType = 'args';
    e.detail = { candidates: list.map((d) => d.dbName).slice(0, 30) };
    throw e;
  }
  if (matches.length > 1) {
    // 尝试 schema 精确匹配缩小
    const exact = matches.filter((d) => schemaOf(d.dbName).toLowerCase() === kw);
    if (exact.length === 1) return exact[0];
    const e = new Error(`数据源 "${dsKeyword}" 匹配到多个，请用更精确的名字`);
    e.errorType = 'args';
    e.detail = { candidates: matches.map((d) => ({ dbId: d.id, dbName: d.dbName })) };
    throw e;
  }
  return matches[0];
}

async function readSqlInput(parsed) {
  if (parsed.sql !== undefined && parsed.sql !== '') return String(parsed.sql);
  if (parsed.file) return fs.readFileSync(parsed.file, 'utf8');
  // stdin
  if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    const s = Buffer.concat(chunks).toString('utf8').trim();
    if (s) return s;
  }
  return null;
}

// 执行 commitSql
async function commitSql(cookieHeader, { sql, dbId, page, start, limit }) {
  const url = `${MYDB_ORIGIN}/commitSql?resultSetIndex=0&_dc=${dc()}`;
  const params = new URLSearchParams();
  params.set('sqlText', sql);
  params.set('dbId', String(dbId));
  params.set('page', String(page));
  params.set('start', String(start));
  params.set('limit', String(limit));
  const { json } = await http.request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: params.toString(),
    cookieHeader,
  });
  return json;
}

// 带自愈的取 cookie：优先缓存；无缓存时按 allowLogin 决定
async function getCookieOrThrow(allowLogin) {
  let cookieHeader = auth.getCookieHeader(MYDB_DOMAIN);
  if (cookieHeader) return cookieHeader;
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: 'MyDB', loginUrl: MYDB_LOGIN_URL, loginCmd: 'iramcli db login' }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('未检测到 MyDB 登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  const { cookieHeader: ch } = await auth.login({
    domain: MYDB_DOMAIN,
    loginUrl: MYDB_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
  });
  return ch;
}

// 遇 403 时的重新登录（仅 auto-login）
async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: 'MyDB', loginUrl: MYDB_LOGIN_URL, loginCmd: 'iramcli db login', expired: true }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('登录态失效，正在打开浏览器重新登录…\n');
  const { cookieHeader } = await auth.login({
    domain: MYDB_DOMAIN,
    loginUrl: MYDB_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
  });
  return cookieHeader;
}

// ===== 错误输出辅助 =====
function fail(asJson, errorType, message, detail, code) {
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: false, errorType, message, detail: detail || null }) + '\n');
  } else {
    process.stderr.write(`错误：${message}\n`);
    if (detail && detail.candidates) {
      process.stderr.write('候选：\n');
      for (const c of detail.candidates) {
        process.stderr.write('  - ' + (typeof c === 'string' ? c : `${c.dbName} (dbId=${c.dbId})`) + '\n');
      }
    }
  }
  return code;
}

function failFromErr(asJson, e) {
  const type = e.errorType || 'network';
  const code = type === 'args' ? 2 : type === 'auth' ? 3 : type === 'sql' ? 4 : 5;
  return fail(asJson, type, e.message, e.detail || null, code);
}

module.exports = {
  MYDB_ORIGIN,
  MYDB_DOMAIN,
  MYDB_LOGIN_URL,
  REQUIRED_COOKIE,
  schemaOf,
  dbTypeName,
  fetchDataSources,
  resolveDataSource,
  readSqlInput,
  commitSql,
  getCookieOrThrow,
  reloginOrThrow,
  parseArgs,
  http,
  auth,
  output,
  fail,
  failFromErr,
};
