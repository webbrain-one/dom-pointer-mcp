'use strict';

// Logbook catalog：探测应用的 host 列表 + 日志路径列表，供 grep 构造 host×path 对。
// 纯 API（webcli 的页面 fallback 不迁）。

const S = require('./shared');

const KNOWN_SYSTEM_NAMES = {};

function pickSystemName(raw, appCode) {
  const cands = [raw && raw.systemCode, raw && raw.systemName, raw && raw.system, raw && raw.appSystem];
  for (const v of cands) {
    const t = String(v || '').trim();
    if (t) return t;
  }
  return KNOWN_SYSTEM_NAMES[appCode] || '';
}

function resolvePathValue(item) {
  if (item == null) return '';
  if (typeof item === 'string') return item.trim();
  for (const f of ['path', 'file', 'logPath', 'logFile', 'fileName', 'name']) {
    if (item[f] != null && String(item[f]).trim()) return String(item[f]).trim();
  }
  return '';
}

function normalizeHosts(resources) {
  return (resources || [])
    .map((r) => ({
      host: String(r.ip || r.host || '').trim(),
      ip: String(r.ip || r.host || '').trim(),
      groupName: r.groupCode || r.groupName || '',
      groupAlias: r.groupAlias || '',
      envType: r.envType || '',
      subEnv: r.subEnv || '',
    }))
    .filter((r) => r.host);
}

function normalizePaths(items) {
  const seen = new Set();
  const rows = [];
  for (const item of items || []) {
    const path = resolvePathValue(item);
    if (!path || seen.has(path) || path.includes('*')) continue;
    seen.add(path);
    rows.push({
      path,
      file: path.split('/').pop() || path,
      enableHistoryLog: item.enableHistoryLog === 1 || item.enableHistoryLog === true,
    });
  }
  return rows;
}

async function fetchHosts(client, appCode, platform) {
  const res = await client.get('/hostApi/origin_metadata/v1/resource/query_by_app', {
    platform: platform || S.DEFAULT_PLATFORM,
    appCode,
    psv_cacheMaxAge: 1,
    psv_cacheSwr: 172800,
  });
  const data = S.unwrapData(res, 'fetch hosts');
  const resources = data.resources || (data.data && data.data.resources) || [];
  return {
    hosts: normalizeHosts(resources),
    platform: data.platform || platform || S.DEFAULT_PLATFORM,
    systemName: pickSystemName(data, appCode),
    tenant: data.tenant || S.DEFAULT_TENANT,
  };
}

async function fetchPaths(client, appCode, systemName, tenant) {
  // resourceSection(租户) 不同应用不一致（如 risk-sms 是 JDT，query_by_app 却返 undefined）。
  // 默认优先 JDT；探测到的 tenant 若存在则先试，返回空再回退轮询其它租户，避免路径为 0。
  const candidates = [];
  const first = String(tenant || '').trim();
  if (first) candidates.push(first);
  for (const t of ['JDT', 'JDD']) if (!candidates.includes(t)) candidates.push(t);

  let lastList = [];
  for (const section of candidates) {
    const params = {
      source: S.DEFAULT_SOURCE,
      appName: appCode,
      expandable: 'true',
      resourceSection: section,
    };
    if (systemName) params.systemName = systemName;
    const res = await client.get('/tianweiApi/tianmeng/v2/api/app_paths', params);
    const data = S.unwrapData(res, 'fetch paths');
    const list = Array.isArray(data) ? data : data.data || data.paths || [];
    const rows = normalizePaths(list);
    if (rows.length) return { rows, tenant: section };
    lastList = rows;
  }
  return { rows: lastList, tenant: first || S.DEFAULT_TENANT };
}

// systemName 缺失时，从用户应用列表里查
async function resolveSystemName(client, appCode, tenant, erp) {
  if (erp) {
    try {
      const res = await client.post(`/origin/origin_metadata/v1/app/${encodeURIComponent(erp)}`, {
        platform: S.DEFAULT_PLATFORM,
        categories: ['NORMAL', 'BDPFINK', 'DRC', 'DRC202011', 'BDPMM', 'CNP', 'JMQ', 'JIESI_SYSTEM'],
        status: 1,
      });
      const data = S.unwrapData(res, 'list apps');
      const apps = data.applications || data.apps || data.list || (Array.isArray(data) ? data : []);
      const hit = apps.find((a) => String(a.appCode || a.appName || a.name || '').trim() === appCode);
      const sn = pickSystemName(hit || {}, appCode);
      if (sn) return sn;
    } catch (_) {
      /* fall through */
    }
  }
  const e = new Error(`无法解析 systemName（app=${appCode}），请确认应用已在 Logbook 注册且你有访问权限。`);
  e.errorType = 'biz';
  throw e;
}

async function loadCatalog(client, appCode, erp) {
  const hostMeta = await fetchHosts(client, appCode);
  let systemName = hostMeta.systemName;
  if (!systemName) systemName = await resolveSystemName(client, appCode, hostMeta.tenant, erp);
  const { rows: paths, tenant: pathTenant } = await fetchPaths(client, appCode, systemName, hostMeta.tenant);
  return {
    appMeta: {
      appCode,
      platform: hostMeta.platform,
      systemName,
      // 路径接口命中的 tenant 为准（grep payload 的 resourceSection 要与之一致）
      tenant: pathTenant || hostMeta.tenant || S.DEFAULT_TENANT,
      source: S.DEFAULT_SOURCE,
      erp,
    },
    hosts: hostMeta.hosts,
    paths,
  };
}

// ===== scope 过滤 =====
function hostCandidates(h) {
  if (!h) return [];
  if (typeof h === 'string') return [h.trim()];
  const out = [];
  for (const f of ['host', 'ip', 'hostIp', 'innerIp', 'hostname', 'podIp']) {
    if (h[f]) out.push(String(h[f]).trim());
  }
  return out.filter(Boolean);
}

function filterHosts(hosts, opt) {
  const exact = String(opt.host || '').trim();
  if (!exact) return hosts;
  const matched = hosts.filter((h) =>
    hostCandidates(h).some((c) => c === exact || c.startsWith(`${exact}:`) || c.startsWith(`${exact}.`))
  );
  if (matched.length) return matched;
  // 元数据缺该 IP 时透传（用户明确指定）
  return [{ host: exact, ip: exact, groupName: '' }];
}

function pathMatches(item, opt) {
  const value = resolvePathValue(item).toLowerCase();
  const exact = String(opt.exactPath || '').trim().toLowerCase();
  const kw = String(opt.pathKeyword || '').trim().toLowerCase();
  if (exact && value !== exact && !value.includes(exact)) return false;
  if (kw) {
    const base = (value.split('/').pop() || value);
    if (!base.includes(kw) && !value.includes(kw)) return false;
  }
  return true;
}

function filterPaths(paths, opt) {
  let list = paths;
  if (opt.mode === 'history') {
    const hp = list.filter((p) => p.enableHistoryLog);
    if (hp.length) list = hp;
  }
  if (!opt.exactPath && !opt.pathKeyword) {
    return list.filter((p) => !resolvePathValue(p).includes('*'));
  }
  return list.filter((p) => pathMatches(p, opt));
}

function buildPairs(hosts, paths) {
  const pairs = [];
  for (const h of hosts) {
    const ip = hostCandidates(h)[0] || '';
    if (!ip) continue;
    for (const p of paths) {
      const file = resolvePathValue(p);
      if (file) pairs.push({ host: ip, path: file, hostMeta: h, pathMeta: p });
    }
  }
  return pairs;
}

function applyScope(catalog, opt) {
  const hosts = filterHosts(catalog.hosts, opt);
  const paths = filterPaths(catalog.paths, opt);
  const pairs = buildPairs(hosts, paths);
  return {
    ok: pairs.length > 0,
    appMeta: catalog.appMeta,
    hosts,
    paths,
    pairs,
    hostTotal: catalog.hosts.length,
    pathTotal: catalog.paths.length,
    hostMatched: hosts.length,
    pathMatched: paths.length,
  };
}

module.exports = {
  loadCatalog,
  applyScope,
  resolvePathValue,
};
