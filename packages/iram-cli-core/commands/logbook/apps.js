'use strict';

// logbook apps：列出当前 erp 名下在 Logbook 登记的应用（origin_metadata）。
// 注意：这是"我名下的应用"，不等于"我能 grep 日志的全部应用"（后者权限更宽）。

const S = require('./shared');

const CATEGORIES = ['NORMAL', 'BDPFINK', 'DRC', 'DRC202011', 'BDPMM', 'CNP', 'BDPSPARKSTREAMING', 'JMQ', 'JIESI_SYSTEM'];

const SPEC = { string: ['erp', 'platform', 'keyword'], boolean: ['json', 'auto-login'] };

async function run(argv) {
  const { parsed, asJson, client } = await S.prep(argv, SPEC);
  const platform = (parsed.platform || S.DEFAULT_PLATFORM).trim();
  const keyword = (parsed.keyword || '').trim().toLowerCase();

  // erp：--erp > store > user/v1/info 兜底
  let erp = (parsed.erp || '').trim() || S.getStoredErp();
  if (!erp) {
    erp = await client.getErp().catch(() => '');
    if (erp) S.setStoredErp(erp);
  }
  if (!erp) {
    return S.fail(
      asJson,
      'auth',
      '无法确定 erp（store 无缓存且 user/v1/info 未返回）。请重新 `iramcli logbook login`，或用 --erp <erp> 指定。',
      null,
      3
    );
  }

  const res = await client.post(`/origin/origin_metadata/v1/app/${encodeURIComponent(erp)}`, {
    platform,
    categories: CATEGORIES,
    status: 1,
  });
  const data = S.unwrapData(res, 'list apps');
  let apps = data.applications || data.apps || data.list || (Array.isArray(data) ? data : []);

  const rows = apps
    .map((a) => ({
      appCode: String(a.appCode || a.app || a.appName || a.name || '').trim(),
      name: String(a.app && a.app !== a.appCode ? a.app : a.appAlias || '').trim(),
      system: String(a.system || a.systemCode || '').trim(),
      tenant: String(a.tenant || '').trim(),
      lang: String(a.appLanguageType || '').trim(),
      owner: String(a.appOwner || '').trim(),
    }))
    .filter((r) => r.appCode)
    .filter((r) => !keyword || r.appCode.toLowerCase().includes(keyword) || r.name.toLowerCase().includes(keyword));

  return S.emitRows(asJson, { columns: ['appCode', 'name', 'system', 'tenant', 'lang', 'owner'], rows }, { erp });
}

module.exports = { run };
