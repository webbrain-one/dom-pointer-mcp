'use strict';

// ducc config <key> —— 只读查询单个 DUCC 配置项的 value
// ducc list        —— 列出某 namespace/config/profile 下全部配置 key

const S = require('./shared');

// ===== namespace/config/profile 名称解析链 =====
// 各级支持 id / name / name:id；仅名称时调 search 接口自动解析 id。
async function fetchListPages(cookieRef, autoLogin, buildPath, label, scope, maxPages = 10) {
  const items = [];
  for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
    const json = await S.apiWithAuth(cookieRef, autoLogin, buildPath(pageNum), {
      configEnv: scope.configEnv,
      proxyOpts: scope.proxyOpts,
      referer: scope.referer,
    });
    const pageItems = Array.isArray(json.data) ? json.data : [];
    items.push(...pageItems);
    const pages = Number(json.pagination?.pages || 0);
    if (!pages || pageNum >= pages) break;
  }
  return items;
}

async function resolveNamespace(cookieRef, autoLogin, ref, scope) {
  if (ref.id) return ref;
  const records = await fetchListPages(
    cookieRef, autoLogin,
    (p) => `/api/duccApi/v1/namespaces/search?page=${p}&size=100`,
    'namespace', scope,
  );
  const rec = S.pickRecordByName(records, ref.name, 'namespace');
  return { id: String(rec.id), name: ref.name || rec.code || rec.name || '' };
}

async function resolveConfiguration(cookieRef, autoLogin, nsRef, ref, scope) {
  if (ref.id) return ref;
  const records = await fetchListPages(
    cookieRef, autoLogin,
    (p) => `/api/duccApi/v1/namespace/${nsRef.id}/configs/search?page=${p}&size=100&dataTypes=0,2`,
    'configuration', scope,
  );
  const rec = S.pickRecordByName(records, ref.name, 'configuration');
  return { id: String(rec.id), name: ref.name || rec.code || rec.name || '' };
}

async function resolveProfile(cookieRef, autoLogin, nsRef, cfgRef, ref, scope) {
  if (ref.id) return ref;
  const records = await fetchListPages(
    cookieRef, autoLogin,
    (p) => `/api/duccApi/admin/v1/namespace/${nsRef.id}/config/${cfgRef.id}/profiles/search?page=${p}&size=100&configType=0`,
    'ducc-profile', scope,
  );
  const rec = S.pickRecordByName(records, ref.name, 'ducc-profile');
  return { id: String(rec.id), name: ref.name || rec.code || rec.name || '' };
}

async function resolveScope(cookieRef, autoLogin, parsed) {
  const env = parsed.env || 'prod';
  const configEnv = S.normalizeConfigEnv(parsed['config-env'] || S.DEFAULT_CONFIG_ENV);
  const scope = {
    configEnv,
    proxyOpts: S.proxyOptsFor(env),
    referer: S.NSWORK_URL,
  };
  const namespace = await resolveNamespace(
    cookieRef, autoLogin,
    S.parseScopedRef(parsed.namespace, 'namespace'), scope,
  );
  const configuration = await resolveConfiguration(
    cookieRef, autoLogin, namespace,
    S.parseScopedRef(parsed.configuration, 'configuration'), scope,
  );
  const profile = await resolveProfile(
    cookieRef, autoLogin, namespace, configuration,
    S.parseScopedRef(parsed['ducc-profile'] || parsed.profile, 'ducc-profile'), scope,
  );
  return { namespace, configuration, profile, scope };
}

// ===== items/search =====
function buildItemsSearchPath(ns, cfg, profile, configEnv, page, pageSize) {
  const base = `/api/duccApi/admin/v2/namespace/${ns}/config/${cfg}/profile/${profile}/items/search`;
  const qs = new URLSearchParams({
    size: String(pageSize),
    page: String(page),
    fromRelease: configEnv === 'pre' ? 'true' : 'false',
    orderField: 'updateTime',
    desc: 'desc',
  });
  return `${base}?${qs.toString()}`;
}

function extractItemValue(item) {
  if (!item || typeof item !== 'object') return '';
  const v = item.value ?? item.configValue ?? item.content;
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? v : JSON.stringify(v, null, 2);
}

// 拉全部 items（翻页），返回数组
async function fetchAllItems(cookieRef, autoLogin, resolved, pageSize, maxPages) {
  const all = [];
  for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
    const path = buildItemsSearchPath(
      resolved.namespace.id, resolved.configuration.id, resolved.profile.id,
      resolved.scope.configEnv, pageNum, pageSize,
    );
    const json = await S.apiWithAuth(cookieRef, autoLogin, path, {
      configEnv: resolved.scope.configEnv,
      proxyOpts: resolved.scope.proxyOpts,
      referer: resolved.scope.referer,
    });
    const items = Array.isArray(json.data) ? json.data : [];
    all.push(...items);
    const pages = Number(json.pagination?.pages || 0);
    if (!pages || pageNum >= pages) break;
  }
  return all;
}

function validateScopeArgs(parsed) {
  if (!parsed.namespace) throw S.errArgs('缺少 --namespace（命名空间 id 或 code/name，如 ccs-mob-erp 或 20644）');
  if (!parsed.configuration) throw S.errArgs('缺少 --configuration（配置 id 或 code/name，如 pre.business 或 2529158）');
  if (!(parsed['ducc-profile'] || parsed.profile)) throw S.errArgs('缺少 --ducc-profile（环境 profile id 或 code/name，如 DUCC_DEFAULT_PROFILE 或 3112424）');
}

// ===== config / get 命令 =====
async function runConfig(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, ['app-id', 'data-type']);
  const key = parsed._[0];
  if (!key) return S.fail(asJson, 'args', '缺少配置 key。用法：iramcli ducc config <key> --namespace <ns> --configuration <cfg> --ducc-profile <profile>', null, 2);
  try {
    validateScopeArgs(parsed);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }

  const pageSize = Math.min(Math.max(parseInt(parsed['page-size'], 10) || 50, 1), 200);
  const maxPages = Math.min(Math.max(parseInt(parsed['max-pages'], 10) || 20, 1), 100);
  const configEnv = S.normalizeConfigEnv(parsed['config-env'] || S.DEFAULT_CONFIG_ENV);

  const resolved = await resolveScope(cookieRef, autoLogin, parsed);
  const items = await fetchAllItems(cookieRef, autoLogin, resolved, pageSize, maxPages);
  const item = items.find((it) => String(it?.key ?? '').trim() === key);

  if (!item) {
    return S.fail(asJson, 'biz', `未找到配置 key: ${key}。请确认 namespace/configuration/ducc-profile/config-env 参数正确，且当前会话有权限访问该配置。`, null, 4);
  }

  const value = extractItemValue(item);
  if (parsed.details !== true) {
    return S.emitValue(asJson, value, {
      key,
      namespace: resolved.namespace.name || resolved.namespace.id,
      configuration: resolved.configuration.name || resolved.configuration.id,
      profile: resolved.profile.name || resolved.profile.id,
      configEnv,
    });
  }

  const rows = [
    { field: 'key', value: key },
    { field: 'value', value },
    { field: 'namespace', value: `${resolved.namespace.name || ''}:${resolved.namespace.id}` },
    { field: 'configuration', value: `${resolved.configuration.name || ''}:${resolved.configuration.id}` },
    { field: 'profile', value: `${resolved.profile.name || ''}:${resolved.profile.id}` },
    { field: 'config-env', value: configEnv },
    { field: 'updateTime', value: item.updateTime || item.modified || '' },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows }, 'vertical');
}

// ===== list 命令：列出全部 key =====
async function runList(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    validateScopeArgs(parsed);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
  const keyword = (parsed._[0] || '').toLowerCase();
  const pageSize = Math.min(Math.max(parseInt(parsed['page-size'], 10) || 100, 1), 200);
  const maxPages = Math.min(Math.max(parseInt(parsed['max-pages'], 10) || 50, 1), 100);

  const resolved = await resolveScope(cookieRef, autoLogin, parsed);
  let items = await fetchAllItems(cookieRef, autoLogin, resolved, pageSize, maxPages);
  if (keyword) items = items.filter((it) => String(it?.key ?? '').toLowerCase().includes(keyword));

  const rows = items.map((it) => {
    const v = extractItemValue(it);
    const preview = v.length > 80 ? v.slice(0, 80).replace(/\n/g, ' ') + '…' : v.replace(/\n/g, ' ');
    return { key: it.key, value: preview, updateTime: it.updateTime || it.modified || '' };
  });
  return S.emitRows(asJson, { columns: ['key', 'value', 'updateTime'], rows }, 'horizontal');
}

module.exports = { runConfig, runList };
