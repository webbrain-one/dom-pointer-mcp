'use strict';

// Logbook grep：现场日志（live，POST queryApi）+ 历史日志（history，digger loki chunks→history 轮询）。
// 纯 API 主路径；浏览器仅用于一次性登录换态。

const S = require('./shared');
const { loadCatalog, applyScope } = require('./catalog');

const LIVE_MAX_CONCURRENCY = 20;
const HISTORY_POLL_MS = 500;

const SPEC = {
  string: [
    'app', 'mode', 'host', 'exact-path', 'path-keyword', 'limit', 'range',
    'start-time', 'end-time', 'hours', 'search-timeout', 'erp', 'exclude',
  ],
  boolean: ['regex', 'ignore-case', 'forward', 'json', 'auto-login'],
};

// ===== 行清洗 =====
const LOG_TIME_RE = /^(\d{2,4}[-/]\d{2}[-/]\d{2}[.\s]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?)/;
const LOG_TIME_ISO_RE = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?)/;

function parseTimeFromLine(text) {
  const line = String(text || '').trim();
  const m = line.match(LOG_TIME_RE) || line.match(LOG_TIME_ISO_RE);
  return m ? m[1] : '';
}

function toDisplayLine(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractLogLine(item) {
  if (item == null) return '';
  if (typeof item === 'string') return item;
  for (const f of ['_source', 'source', 'line', 'log', 'content', 'message', 'msg', 'text']) {
    if (typeof item[f] === 'string' && item[f].trim()) return item[f];
  }
  return '';
}

function resolveLogTime(item, line) {
  const direct = (item && (item.time || item.timestamp || item.logTime)) || '';
  return direct ? String(direct) : parseTimeFromLine(line);
}

function lineMatchesKeyword(line, keyword, ignoreCase, regex) {
  const needle = String(keyword || '').trim();
  if (!needle) return true;
  const hay = String(line || '');
  // 正则模式：服务端已按正则过滤，客户端不能再用字面 includes（会把 .* / | 当字面量误杀）；
  // 用 RegExp 匹配，非法正则则放行（信任服务端结果）。
  if (regex) {
    try {
      return new RegExp(needle, ignoreCase ? 'i' : '').test(hay);
    } catch (_) {
      return true;
    }
  }
  return ignoreCase ? hay.toLowerCase().includes(needle.toLowerCase()) : hay.includes(needle);
}

function sanitizeRows(rows, opt) {
  const limit = Number(opt.limit || 500);
  const out = [];
  let lastTime = '';
  for (const row of rows) {
    const message = toDisplayLine(row.message || row.line || '');
    if (!message || message === '{}' || message === '[]') continue;
    if (!lineMatchesKeyword(message, opt.keyword, opt.ignoreCase, opt.regex)) continue;
    let time = toDisplayLine(row.time) || parseTimeFromLine(message);
    if (time) lastTime = time;
    else if (lastTime) time = lastTime;
    out.push({ mode: row.mode || opt.mode, host: String(row.host || '').trim(), path: String(row.path || '').trim(), time, message });
    if (out.length >= limit) break;
  }
  return out;
}

// ===== 现场日志 =====
function buildLivePayload(appMeta, pair, opt) {
  return {
    systemName: appMeta.systemName,
    appName: appMeta.appCode,
    ip: pair.host,
    file: pair.path,
    includedWord: String(opt.keyword || '').trim(),
    excludedWords: opt.excludes || [],
    regexMatch: !!opt.regex,
    reverseScan: !opt.forward,
    ignoreCase: !!opt.ignoreCase,
    scanRange: Number(opt.range || 3),
    maxLines: Number(opt.limit || 500),
    offset: null,
    direction: null,
    fileSizeByte: null,
    source: appMeta.platform || 'jdos',
    resourceSection: appMeta.tenant || 'JDD',
    showPlain: false,
    erp: appMeta.erp || '',
  };
}

function parseLiveMessages(data, pair) {
  const rows = [];
  for (const item of data.messages || []) {
    if (item && item.stderr) continue;
    const line = extractLogLine(item);
    if (!line || line === '{}' || line === '[]') continue;
    rows.push({ mode: 'live', host: pair.host, path: pair.path, time: resolveLogTime(item, line), line, message: line });
  }
  return rows;
}

async function asyncPool(concurrency, items, iterator) {
  const results = [];
  const executing = new Set();
  for (const item of items) {
    const task = Promise.resolve().then(() => iterator(item)).finally(() => executing.delete(task));
    executing.add(task);
    results.push(task);
    if (executing.size >= concurrency) await Promise.race(executing);
  }
  return Promise.all(results);
}

async function runLiveGrep(client, scope, opt, deadlineMs) {
  const limit = Number(opt.limit || 500);
  const state = { rows: [], totalReceived: 0, firstError: null, errorCount: 0, metaDelayCount: 0 };
  await asyncPool(LIVE_MAX_CONCURRENCY, scope.pairs, async (pair) => {
    if (state.rows.length >= limit || Date.now() >= deadlineMs) return;
    let pairRows = [];
    try {
      const res = await client.post('/queryApi/v1/log/grep', buildLivePayload(scope.appMeta, pair, opt));
      const data = S.unwrapData(res, `grep ${pair.host}`);
      pairRows = parseLiveMessages(data, pair);
    } catch (e) {
      // pod 元数据同步延迟（code 1007）是单机软错误，跳过该 host 继续
      if (/元数据同步延迟|code=1007/.test(String(e.message))) {
        state.metaDelayCount += 1;
        return;
      }
      state.errorCount += 1;
      if (!state.firstError) state.firstError = e;
      return;
    }
    state.totalReceived += pairRows.length;
    for (const r of pairRows) {
      if (state.rows.length >= limit) break;
      state.rows.push(r);
    }
  });
  const cleaned = sanitizeRows(state.rows, opt);
  const hardErrors = state.errorCount;
  if (!cleaned.length && state.firstError && hardErrors >= scope.pairs.length && scope.pairs.length > 0) {
    throw state.firstError;
  }
  // 全部 host 都元数据延迟：明确提示是后端临时状态
  if (!cleaned.length && state.metaDelayCount >= scope.pairs.length && scope.pairs.length > 0) {
    const e = new Error(
      `Logbook 后端 pod 元数据同步延迟（${scope.pairs.length} 个目标均未就绪），属平台临时状态，请稍后重试或改用 --mode history。`
    );
    e.errorType = 'biz';
    throw e;
  }
  return { rows: cleaned, totalReceived: state.totalReceived, timedOut: Date.now() >= deadlineMs, metaDelayCount: state.metaDelayCount };
}

// digger loki 响应是裸 JSON（无统一 {code,data} 包裹），单独解包。
function unwrapDigger(res, action) {
  const body = res && res.json;
  if (!body || typeof body !== 'object') {
    const e = new Error(`logbook ${action} 失败：非 JSON 响应（HTTP ${res && res.status}）`);
    e.errorType = 'network';
    throw e;
  }
  if (body.status && Number(body.status) >= 400) {
    const e = new Error(`logbook ${action} 失败：${body.message || body.error || body.status} (HTTP ${res.status})`);
    e.errorType = 'network';
    throw e;
  }
  return body.data != null && (body.searchId == null && body.tData == null) ? body.data : body;
}

// ===== 历史日志（digger loki：chunks 发起 → history 轮询翻页）=====
// 前端历史检索走 diggerApiHistory/log/search/*（loki 归档），非 tianmeng_search。
// hosts/filePaths 传空即全量，多机由后端聚合，无需逐 host 拆分。
function buildHistoryPayload(appMeta, opt) {
  return {
    apps: [appMeta.appCode],
    startTime: Number(opt.startTimeMs),
    endTime: Number(opt.endTimeMs),
    keyword: String(opt.keyword || '').trim(),
    exclude: (opt.excludes || []).join(','),
    hosts: opt.host ? [opt.host] : [],
    filePaths: [],
    logLevel: 'ALL',
    limit: Number(opt.limit || 500),
    searchTime: null,
    searchType: opt.regex ? 'regular' : 'exact',
    direction: 'backward',
    rentionPolicy: 'LOKI',
    source: appMeta.platform || S.DEFAULT_PLATFORM,
    resourceSection: appMeta.tenant || S.DEFAULT_TENANT,
    erp: appMeta.erp || '',
    showPlain: false,
  };
}

function nanosToTime(nanos) {
  const n = Number(nanos);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(Math.floor(n / 1e6));
  if (Number.isNaN(d.getTime())) return '';
  const p = (x, w = 2) => String(x).padStart(w, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function parseHistoryResults(data) {
  const tData = (data && data.tData) || {};
  const items = Array.isArray(tData.data) ? tData.data : [];
  const rows = [];
  for (const item of items) {
    const line = String(item.m_s_g != null ? item.m_s_g : extractLogLine(item) || '');
    if (!line) continue;
    rows.push({
      mode: 'history',
      host: item.host || item.ip || '',
      path: item.filePath || item.path || item.file || '',
      time: nanosToTime(item.timestamp) || parseTimeFromLine(line),
      line,
      message: line,
    });
  }
  return rows;
}

// digger history 单轮响应：allCompleted=true 表示后端已翻完所有时间分片。
async function runHistoryGrep(client, scope, opt, deadlineMs) {
  const limit = Number(opt.limit || 500);
  const payload = buildHistoryPayload(scope.appMeta, opt);

  const cres = await client.post('/diggerApiHistory/log/search/chunks', payload);
  const cdata = unwrapDigger(cres, 'history chunks');
  const searchId = cdata && cdata.searchId ? String(cdata.searchId) : '';
  if (!searchId) {
    return { rows: [], totalReceived: 0, finished: true, timedOut: false };
  }

  const all = [];
  let coefficient = null;
  let searchEndTimeStr = null;
  let finished = false;
  let round = 0;
  while (all.length < limit && Date.now() < deadlineMs && round < 60) {
    round += 1;
    const body = { ...payload, searchId, searchIndex: 0, searchEndTimeStr, coefficient };
    let res;
    try {
      res = await client.post('/diggerApiHistory/log/search/history', body);
    } catch (e) {
      if (Date.now() + HISTORY_POLL_MS >= deadlineMs) throw e;
      await S.sleep(HISTORY_POLL_MS);
      continue;
    }
    const data = unwrapDigger(res, 'history grep');
    for (const row of parseHistoryResults(data)) {
      if (all.length >= limit) break;
      all.push(row);
    }
    coefficient = data.coefficient != null ? data.coefficient : coefficient;
    searchEndTimeStr = data.searchEndTimeStr != null ? data.searchEndTimeStr : searchEndTimeStr;
    if (data.allCompleted === true) {
      finished = true;
      break;
    }
    if (data.completed !== true) await S.sleep(HISTORY_POLL_MS);
  }

  const rows = sanitizeRows(all, opt).slice(0, limit);
  return { rows, totalReceived: rows.length, finished, timedOut: !finished && Date.now() >= deadlineMs };
}

// ===== 参数 =====
function parseTimeMs(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  const n = Number(raw);
  if (Number.isFinite(n) && n > 1e11) return n;
  const p = Date.parse(raw);
  return Number.isFinite(p) ? p : null;
}

function buildQueryOptions(parsed, keyword) {
  const mode = parsed.mode === 'history' ? 'history' : 'live';
  const opt = {
    keyword,
    mode,
    host: (parsed.host || '').trim(),
    exactPath: (parsed['exact-path'] || '').trim(),
    pathKeyword: (parsed['path-keyword'] || '').trim(),
    limit: Number(parsed.limit || 500),
    range: Number(parsed.range || 3),
    regex: !!parsed.regex,
    ignoreCase: !!parsed['ignore-case'],
    forward: !!parsed.forward,
    excludes: String(parsed.exclude || '').split(',').map((s) => s.trim()).filter(Boolean),
  };
  if (mode === 'history') {
    const endTimeMs = parseTimeMs(parsed['end-time']) || Date.now();
    const hours = Number(parsed.hours || 2);
    const startTimeMs = parseTimeMs(parsed['start-time']) || endTimeMs - hours * 3600 * 1000;
    opt.startTimeMs = startTimeMs;
    opt.endTimeMs = endTimeMs;
  }
  return opt;
}

// ===== 命令入口 =====
async function run(argv) {
  const { parsed, asJson, client } = await S.prep(argv, SPEC);
  const keyword = (parsed._[0] || '').trim();
  const app = (parsed.app || '').trim();

  if (!keyword) return S.fail(asJson, 'args', '缺少关键词。用法：iramcli logbook grep <关键词> --app <应用>', null, 2);
  if (!app) return S.fail(asJson, 'args', '缺少 --app <应用名>', null, 2);

  const opt = buildQueryOptions(parsed, keyword);
  const searchTimeoutSec = Number(parsed['search-timeout'] || (opt.mode === 'history' ? 60 : 30));
  const deadlineMs = Date.now() + searchTimeoutSec * 1000;

  const erp = await client.getErp().catch(() => '');
  const catalog = await loadCatalog(client, app, erp);
  catalog.appMeta.erp = catalog.appMeta.erp || erp;

  let result;
  if (opt.mode === 'history') {
    // history 走 digger loki 全量检索，host/path 由后端聚合，无需 scope 校验
    result = await runHistoryGrep(client, { appMeta: catalog.appMeta }, opt, deadlineMs);
  } else {
    const scope = applyScope(catalog, opt);
    if (!scope.ok) {
      return S.fail(
        asJson,
        'biz',
        `没有匹配的 host/path（app=${app}, host=${opt.host || 'all'}, path-keyword=${opt.pathKeyword || '-'}；` +
          `hosts=${scope.hostMatched}/${scope.hostTotal}, paths=${scope.pathMatched}/${scope.pathTotal}）。` +
          ' 可省略 --host，或调整 --path-keyword / --exact-path。',
        null,
        4
      );
    }
    result = await runLiveGrep(client, scope, opt, deadlineMs);
  }

  const rows = result.rows.slice(0, opt.limit);
  if (!rows.length) {
    const hint = result.timedOut
      ? `${searchTimeoutSec}s 内检索未完成且无匹配，请收紧关键词/时间范围或指定 --host。`
      : `关键词 "${keyword}" 未匹配到日志（接收 ${result.totalReceived} 条）。`;
    return S.fail(asJson, 'biz', hint, null, 4);
  }

  return S.emitRows(
    asJson,
    { columns: ['time', 'host', 'path', 'message'], rows },
    { app, mode: opt.mode, finished: result.finished !== false, timedOut: !!result.timedOut }
  );
}

module.exports = { run, buildQueryOptions, sanitizeRows, parseHistoryResults };
