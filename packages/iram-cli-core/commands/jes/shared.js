'use strict';

// ===== JES（泰山 tpaas Elasticsearch）共享层 =====
//
// 认证：登录域 taishan.jd.com，鉴权靠 .jd.com 全域 SSO cookie（sso.jd.com），
// 与行云/DUCC 同源，可直接复用 xingyun.jd.com 抓取的 cookie，零登录成本。
//
// ⚠️ 端点修正（相对 webcli jes）：
//   - webcli 硬编码 esm-admin.jd.com（旧 JES 控制台，多数账号无数据 → 返回“用户非法!”）。
//   - 实际数据在 tpaas，真实网关是 esm-admin-tpaas.jd.com（见 swx-es skill 实测）。
//   - tpaas 成功码是 code:1；ES 原生响应在 body.content（不是 body.data）。
//
// 链路（三次同源 POST，application/x-www-form-urlencoded）：
//   1. clusterlist       → 定位集群数字 id
//   2. cluster/nodes     → 取节点 ip:httpPort（节点在 body.content）
//   3. es/execEsCommand  → 转发 _search，结果在 body.content

const { parseArgs } = require('../../lib/args');
const http = require('../../lib/http');
const auth = require('../../lib/auth');
const output = require('../../lib/output');

const JES_DOMAIN = 'taishan.jd.com';
const JES_LOGIN_URL = 'https://taishan.jd.com/jes/integration/clusterManager';
const REQUIRED_COOKIE = 'sso.jd.com';
const REFERER = 'https://tpaas.jd.com/';

const ESM_HOST_PROD = 'esm-admin-tpaas.jd.com';
const ESM_HOST_TEST = 'test-esm-admin-tpaas.jd.com';

// ===== tpaas openApi（索引模板等）=====
// 独立于 execEsCommand：走 jdcloud UAS 鉴权（uas_token 挂 .jdcloud.com，与 .jd.com SSO 不同域），
// 登录态单独存到 TPAAS_DOMAIN，login 用 allCookies 抓全域（含 uas_token / csrfToken / yjLogin）。
const TPAAS_DOMAIN = 'es.tpaas.jd.com';
const TPAAS_LOGIN_URL = 'https://tpaas.jd.com/es/clusters/jdtechcn-north-1/es-v4vwhii0g4?tab=index';
const TPAAS_REQUIRED_COOKIE = 'uas_token_uas-tpaas.jdcloud.com';
const TPAAS_OPENAPI_ORIGIN = 'https://es.tpaas.jd.com';
const TPAAS_ORIGIN = 'https://tpaas.jd.com';
const TPAAS_REFERER = 'https://tpaas.jd.com/';
const DEFAULT_REGION_ID = 'jdtechcn-north-1';
// 已知实例：预发 ccs-pre / 生产 ccs-mob-console（见 swx-es skill）
const TPAAS_INSTANCE = { pre: 'es-v4vwhii0g4', prod: 'es-n8g5iua8ud' };

function isTestEnv(env) {
  return String(env ?? '').trim().toLowerCase() === 'test';
}

function esmOrigin(env) {
  return `https://${isTestEnv(env) ? ESM_HOST_TEST : ESM_HOST_PROD}`;
}

// ===== 底层 ESM API 调用（form-urlencoded；SSO 失效识别）=====
async function fetchEsmApi(cookieHeader, url, label, formBody) {
  const { status, json, text } = await http.request(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Referer: REFERER,
    },
    body: formBody,
    cookieHeader,
  });
  if (!json) {
    // 非 JSON 通常是被网关重定向到 SSO 登录页
    if (status === 401 || status === 403) throw new http.AuthError('JES 登录态失效（SSO 需重新登录）');
    throw errBiz(`${label} 返回非 JSON 响应（HTTP ${status || 'unknown'}）`, String(text || '').slice(0, 300));
  }
  return json;
}

// ===== 三步链路 =====
async function fetchClusterList(cookieHeader, env) {
  const url = `${esmOrigin(env)}/esm-api/customer/clusterlist?importantLevel=0`;
  const body = await fetchEsmApi(cookieHeader, url, '获取集群列表', 'length=-1');
  const list = body?.aaData;
  if (!Array.isArray(list) || list.length === 0) {
    throw errBiz('集群列表为空', '请确认账号可访问 tpaas ES 集群，或直接用 --cluster-id 指定数字 id。');
  }
  return list;
}

function clusterName(c) {
  return String(c?.name ?? c?.clusterName ?? '');
}

function findCluster(clusters, name) {
  const key = String(name ?? '').trim();
  if (!key) throw errArgs('cluster（集群名称）不能为空');
  const exact = clusters.find((c) => clusterName(c) === key);
  if (exact) return exact;
  const partial = clusters.filter((c) => clusterName(c).includes(key));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    const matches = partial.slice(0, 10).map(clusterName).join(', ');
    throw errArgs(`集群名称 "${key}" 匹配到多个结果`, `匹配到：${matches}`);
  }
  const all = clusters.slice(0, 10).map(clusterName).join(', ');
  throw errArgs(`未找到集群 "${key}"`, `部分可用集群：${all}`);
}

async function fetchClusterNodes(cookieHeader, clusterId, env) {
  const url = `${esmOrigin(env)}/esm-api/cluster/nodes`;
  const body = await fetchEsmApi(cookieHeader, url, '获取集群节点', `clusterId=${encodeURIComponent(clusterId)}`);
  // tpaas 节点在 content；兼容旧 data
  const nodes = Array.isArray(body?.content) ? body.content : Array.isArray(body?.data) ? body.data : null;
  if (!nodes || nodes.length === 0) {
    throw errBiz(`集群 ${clusterId} 无可用节点`, '请确认集群状态正常，或用 --node 手动指定 ip:port。');
  }
  return nodes;
}

function pickFirstNode(nodes) {
  const node = nodes[0];
  const ip = String(node?.ip ?? node?.httpAddress ?? '').trim();
  const port = node?.httpPort;
  if (!ip) throw errBiz('无法解析节点地址', JSON.stringify(node));
  return port ? `${ip}:${port}` : ip;
}

function buildNodeSearchUrl(hostPort, index) {
  const addr = hostPort.startsWith('http') ? hostPort : `http://${hostPort}`;
  return `${addr}/${index}/_search`;
}

async function execEsCommand(cookieHeader, clusterId, nodeUrl, queryJson, env) {
  const url = `${esmOrigin(env)}/esm-api/es/execEsCommand`;
  const params = new URLSearchParams({
    clusterId: String(clusterId),
    nodeUrl,
    methodType: 'POST',
    opType: 'clusterOperate',
    content: queryJson,
  });
  const body = await fetchEsmApi(cookieHeader, url, '执行 ES 查询', params.toString());
  // tpaas 成功码 code:1，ES 原生响应在 content
  const content = body?.content;
  if (typeof content === 'string') {
    // 业务错误（如 "用户非法!"、NumberFormatException）以字符串形式返回在 content
    throw errBiz(`ES 查询失败：${content}`);
  }
  if (content == null) {
    throw errBiz(`ES 查询失败：${body?.message || body?.msg || JSON.stringify(body).slice(0, 300)}`);
  }
  return content;
}

// ===== 认证编排（复用 xingyun 存的 .jd.com SSO cookie）=====
function reusableCookie() {
  return auth.getCookieHeader(JES_DOMAIN) || auth.getCookieHeader('xingyun.jd.com');
}

async function doLogin() {
  const { cookieHeader } = await auth.login({
    domain: JES_DOMAIN,
    loginUrl: JES_LOGIN_URL,
    requiredCookie: REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

async function getCookieOrThrow(allowLogin) {
  const ch = reusableCookie();
  if (ch) return ch;
  if (!allowLogin) {
    throw errAuth(auth.authErrorMessage({ platform: 'JES（taishan.jd.com）', loginUrl: JES_LOGIN_URL, loginCmd: 'iramcli jes login' }));
  }
  process.stderr.write('未检测到 JES 登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  return doLogin();
}

async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    throw errAuth(auth.authErrorMessage({ platform: 'JES（taishan.jd.com）', loginUrl: JES_LOGIN_URL, loginCmd: 'iramcli jes login', expired: true }));
  }
  process.stderr.write('JES 登录态失效，正在打开浏览器重新登录…\n');
  return doLogin();
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (data += c));
    process.stdin.on('end', () => resolve(data));
  });
}

// ===== 错误辅助 =====
function errArgs(msg, detail) {
  return Object.assign(new Error(msg), { errorType: 'args', detail: detail || null });
}
function errBiz(msg, detail) {
  return Object.assign(new Error(msg), { errorType: 'biz', detail: detail || null });
}
function errAuth(msg, detail) {
  return Object.assign(new Error(msg), { errorType: 'auth', detail: detail || null });
}
function fail(asJson, errorType, message, detail, code) {
  if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType, message, detail: detail || null }) + '\n');
  else process.stderr.write(`错误：${message}${detail ? '\n' + detail : ''}\n`);
  return code;
}
function failFromErr(asJson, e) {
  const type = e.errorType || 'network';
  const code = type === 'args' ? 2 : type === 'auth' ? 3 : type === 'biz' ? 4 : 5;
  return fail(asJson, type, e.message, e.detail || null, code);
}

// ===== tpaas openApi 层（索引模板等，jdcloud UAS 鉴权）=====

// 解析业务环境 → instanceId（同步，仅按 --instance-id / --env 映射，不查名称）
function resolveInstanceId(parsed) {
  const explicit = String(parsed['instance-id'] ?? '').trim();
  if (explicit) return explicit;
  const env = String(parsed.env ?? 'pre').trim().toLowerCase();
  const key = ['prod', 'product', 'production', 'online', 'idc', '生产', '线上'].includes(env) ? 'prod' : 'pre';
  return TPAAS_INSTANCE[key];
}

// 拉取全部 ES 实例（UAS 侧）
async function fetchInstances(cookieRef, allowLogin) {
  const params = { filters: [{ name: 'instanceName', values: [] }, { name: 'instanceStatus', values: [] }], pageNumber: 1, pageSize: 200 };
  const json = await openApiWithAuth(cookieRef, allowLogin, 'describeInstancesWithoutRegion', params, '', '获取 ES 实例列表', 'POST');
  const list = json?.result?.instances;
  if (!Array.isArray(list) || list.length === 0) throw errBiz('ES 实例列表为空', '请确认 tpaas 账号可访问 ES 实例。');
  return list;
}

// 按集群名（instanceName）精确/唯一子串匹配挑一个实例
function findInstanceByName(instances, name) {
  const key = String(name ?? '').trim();
  if (!key) throw errArgs('cluster（集群名称）不能为空');
  const nameOf = (i) => String(i?.instanceName ?? '');
  const idOf = (i) => String(i?.instanceId ?? '');
  // 支持直接给 instanceId
  const byId = instances.find((i) => idOf(i) === key);
  if (byId) return byId;
  const exact = instances.find((i) => nameOf(i) === key);
  if (exact) return exact;
  const partial = instances.filter((i) => nameOf(i).includes(key));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    const matches = partial.slice(0, 10).map((i) => `${nameOf(i)}(${idOf(i)})`).join(', ');
    throw errArgs(`集群名称 "${key}" 匹配到多个结果`, `匹配到：${matches}`);
  }
  const all = instances.slice(0, 10).map((i) => `${nameOf(i)}(${idOf(i)})`).join(', ');
  throw errArgs(`未找到集群 "${key}"`, `部分可用集群：${all}`);
}

// 解析 instanceId（异步，支持 --cluster 名称）：
//   优先 --instance-id；否则 --cluster 按名查（UAS）；再否则 --env 映射
async function resolveInstanceIdAsync(parsed, cookieRef, allowLogin) {
  const explicit = String(parsed['instance-id'] ?? '').trim();
  if (explicit) return explicit;
  const cluster = String(parsed.cluster ?? '').trim();
  if (cluster) {
    const instances = await fetchInstances(cookieRef, allowLogin);
    return findInstanceByName(instances, cluster).instanceId;
  }
  return resolveInstanceId(parsed);
}

// 从 cookieHeader 里取某个 cookie 值
function cookieValue(cookieHeader, name) {
  const re = new RegExp('(?:^|;\\s*)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)');
  const m = String(cookieHeader || '').match(re);
  return m ? m[1] : '';
}

// tpaas openApi GET 调用（自动填 x-csrf-token；识别 UAS 失效）
async function fetchOpenApi(cookieHeader, apiName, params, regionId, label) {
  const t = Date.now();
  const qp = new URLSearchParams({ _t: String(t) });
  if (regionId) qp.set('regionId', regionId);
  qp.set('params', JSON.stringify(params));
  const url = `${TPAAS_OPENAPI_ORIGIN}/openApi/es/${apiName}?${qp.toString()}`;
  const csrf = cookieValue(cookieHeader, 'csrfToken') || 'null';
  const { status, json, text } = await http.request(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Referer: TPAAS_REFERER,
      Origin: TPAAS_ORIGIN,
      'x-csrf-token': csrf,
      jdcloud_token: '',
      timeout: '3000',
    },
    cookieHeader,
  });
  return checkOpenApiJson(json, status, text, label);
}

// tpaas openApi POST 调用（params 在 body，如 describeInstancesWithoutRegion）
async function postOpenApi(cookieHeader, apiName, params, regionId, label) {
  const qp = new URLSearchParams({ version: 'v1' });
  if (regionId) qp.set('regionId', regionId);
  const url = `${TPAAS_OPENAPI_ORIGIN}/openApi/es/${apiName}?${qp.toString()}`;
  const csrf = cookieValue(cookieHeader, 'csrfToken') || 'null';
  const { status, json, text } = await http.request(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Referer: TPAAS_REFERER,
      Origin: TPAAS_ORIGIN,
      'x-csrf-token': csrf,
      jdcloud_token: '',
      'Cache-Control': 'no-cache',
    },
    body: JSON.stringify({ params }),
    cookieHeader,
  });
  return checkOpenApiJson(json, status, text, label);
}

// openApi 响应统一校验（非 JSON / error / UAS 失效）
function checkOpenApiJson(json, status, text, label) {
  if (!json) {
    if (status === 401 || status === 403) throw new http.AuthError('tpaas 登录态失效（UAS 需重新登录）');
    throw errBiz(`${label} 返回非 JSON 响应（HTTP ${status || 'unknown'}）`, String(text || '').slice(0, 300));
  }
  // 失效识别：uas not found / 登录相关
  const errMsg = String(json?.error?.message || json?.message || '');
  if (json?.error || errMsg) {
    if (/uas|unauthor|login|登录|not found/i.test(errMsg)) {
      throw new http.AuthError(`tpaas 登录态失效：${errMsg}`);
    }
    if (json?.error) throw errBiz(`${label} 失败：${errMsg || JSON.stringify(json.error)}`);
  }
  return json;
}

// ===== tpaas 认证编排（独立登录态，不复用 .jd.com SSO）=====
async function tpaasDoLogin() {
  const { cookieHeader } = await auth.login({
    domain: TPAAS_DOMAIN,
    loginUrl: TPAAS_LOGIN_URL,
    requiredCookie: TPAAS_REQUIRED_COOKIE,
    allCookies: true,
  });
  return cookieHeader;
}

async function tpaasGetCookieOrThrow(allowLogin) {
  const ch = auth.getCookieHeader(TPAAS_DOMAIN);
  if (ch) return ch;
  if (!allowLogin) {
    throw errAuth(auth.authErrorMessage({ platform: 'tpaas（es.tpaas.jd.com）', loginUrl: TPAAS_LOGIN_URL, loginCmd: 'iramcli jes tpaas-login' }));
  }
  process.stderr.write('未检测到 tpaas 登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  return tpaasDoLogin();
}

async function tpaasReloginOrThrow(allowLogin) {
  if (!allowLogin) {
    throw errAuth(auth.authErrorMessage({ platform: 'tpaas（es.tpaas.jd.com）', loginUrl: TPAAS_LOGIN_URL, loginCmd: 'iramcli jes tpaas-login', expired: true }));
  }
  process.stderr.write('tpaas 登录态失效，正在打开浏览器重新登录…\n');
  return tpaasDoLogin();
}

// 带 UAS 自愈的 openApi 调用（cookieRef = {value}；method 'GET'|'POST'）
async function openApiWithAuth(cookieRef, allowLogin, apiName, params, regionId, label, method = 'GET') {
  const call = method === 'POST' ? postOpenApi : fetchOpenApi;
  try {
    return await call(cookieRef.value, apiName, params, regionId, label);
  } catch (e) {
    if (e instanceof http.AuthError) {
      cookieRef.value = await tpaasReloginOrThrow(allowLogin);
      return await call(cookieRef.value, apiName, params, regionId, label);
    }
    throw e;
  }
}

module.exports = {
  JES_DOMAIN,
  JES_LOGIN_URL,
  REQUIRED_COOKIE,
  TPAAS_DOMAIN,
  TPAAS_LOGIN_URL,
  TPAAS_REQUIRED_COOKIE,
  DEFAULT_REGION_ID,
  TPAAS_INSTANCE,
  isTestEnv,
  esmOrigin,
  fetchEsmApi,
  fetchClusterList,
  findCluster,
  fetchClusterNodes,
  pickFirstNode,
  buildNodeSearchUrl,
  execEsCommand,
  reusableCookie,
  doLogin,
  getCookieOrThrow,
  reloginOrThrow,
  resolveInstanceId,
  resolveInstanceIdAsync,
  fetchInstances,
  findInstanceByName,
  cookieValue,
  fetchOpenApi,
  postOpenApi,
  tpaasDoLogin,
  tpaasGetCookieOrThrow,
  tpaasReloginOrThrow,
  openApiWithAuth,
  readStdin,
  http,
  parseArgs,
  auth,
  output,
  errArgs,
  errBiz,
  errAuth,
  fail,
  failFromErr,
};
