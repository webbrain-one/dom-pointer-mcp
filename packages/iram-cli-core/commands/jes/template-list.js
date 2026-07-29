'use strict';

// iramcli jes template-list —— 列出 ES 实例的索引模板（tpaas openApi，UAS 鉴权）

const S = require('./shared');

async function run(argv) {
  const parsed = S.parseArgs(argv, {
    string: ['instance-id', 'cluster', 'env', 'region-id', 'page', 'page-size', 'filter-name'],
    boolean: ['json', 'auto-login'],
  });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const regionId = parsed['region-id'] || S.DEFAULT_REGION_ID;

  try {
    const cookieRef = { value: await S.tpaasGetCookieOrThrow(autoLogin) };
    const instanceId = await S.resolveInstanceIdAsync(parsed, cookieRef, autoLogin);
    const pageNumber = parseInt(parsed.page, 10) || 1;
    const pageSize = parseInt(parsed['page-size'], 10) || 10;

    const params = { instanceId, pageNumber, pageSize };
    // 可选按模板名过滤
    const fn = String(parsed['filter-name'] ?? '').trim();
    if (fn) params.filters = [{ name: 'templateName', values: [fn] }];

    const json = await S.openApiWithAuth(cookieRef, autoLogin, 'describeTemplateList', params, regionId, '获取索引模板列表');

    const result = json.result || {};
    const templates = Array.isArray(result.templates) ? result.templates : [];
    const total = result.totalCount != null ? result.totalCount : templates.length;

    if (asJson) {
      process.stdout.write(JSON.stringify({ ok: true, instanceId, total, templates }) + '\n');
      return 0;
    }
    if (templates.length === 0) {
      process.stdout.write('(无索引模板)\n');
      return 0;
    }
    const columns = [
      { name: 'templateName' },
      { name: 'indexPattern' },
      { name: 'primaryShards' },
      { name: 'replicasNums' },
      { name: 'refreshInterval' },
      { name: 'updatedAt' },
    ];
    const rows = templates.map((t) => ({
      templateName: t.templateName,
      indexPattern: t.indexPattern,
      primaryShards: t.primaryShards,
      replicasNums: t.replicasNums,
      refreshInterval: t.refreshInterval,
      updatedAt: t.updatedAt,
    }));
    process.stdout.write(S.output.renderTable({ columns, rows }, { style: 'horizontal' }));
    process.stdout.write(`\n共 ${total} 个模板，返回 ${templates.length} 个（实例 ${instanceId}，第 ${pageNumber} 页）\n`);
    return 0;
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run };
