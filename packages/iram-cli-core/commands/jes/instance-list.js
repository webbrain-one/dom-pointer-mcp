'use strict';

// iramcli jes instance-list —— 列出所有 ES 实例（集群）（tpaas openApi，UAS 鉴权）
// describeInstancesWithoutRegion（POST），无需 instanceId，跨 region 返回全部实例。

const S = require('./shared');

const FILTER_KEYS = ['instanceName', 'instanceId', 'instanceStatus', 'chargeMode', 'azId', 'clusterType'];

async function run(argv) {
  const parsed = S.parseArgs(argv, {
    string: ['page', 'page-size', 'name', 'status', 'region-id'],
    boolean: ['json', 'auto-login'],
  });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const regionId = parsed['region-id'] || '';

  try {
    const pageNumber = parseInt(parsed.page, 10) || 1;
    const pageSize = parseInt(parsed['page-size'], 10) || 50;

    // 组装 filters（全部 key 都带上，值默认空数组；可选按 name/status 过滤）
    const values = { instanceName: [], instanceStatus: [] };
    if (parsed.name) values.instanceName = [String(parsed.name)];
    if (parsed.status) values.instanceStatus = [String(parsed.status)];
    const filters = FILTER_KEYS.map((name) => ({ name, values: values[name] || [] }));

    const params = { filters, pageNumber, pageSize };

    const cookieRef = { value: await S.tpaasGetCookieOrThrow(autoLogin) };
    const json = await S.openApiWithAuth(cookieRef, autoLogin, 'describeInstancesWithoutRegion', params, regionId, '获取 ES 实例列表', 'POST');

    const result = json.result || {};
    const instances = Array.isArray(result.instances) ? result.instances : [];
    const total = result.totalCount != null ? result.totalCount : instances.length;

    if (asJson) {
      process.stdout.write(JSON.stringify({ ok: true, total, instances }) + '\n');
      return 0;
    }
    if (instances.length === 0) {
      process.stdout.write('(无 ES 实例)\n');
      return 0;
    }
    const columns = [
      { name: 'instanceId' },
      { name: 'instanceName' },
      { name: 'version' },
      { name: 'clusterType' },
      { name: 'status' },
      { name: 'regionId' },
    ];
    const rows = instances.map((i) => ({
      instanceId: i.instanceId,
      instanceName: i.instanceName,
      version: i.instanceVersion,
      clusterType: i.clusterType,
      status: i.instanceStatus,
      regionId: i.regionId,
    }));
    process.stdout.write(S.output.renderTable({ columns, rows }, { style: 'horizontal' }));
    process.stdout.write(`\n共 ${total} 个实例，返回 ${instances.length} 个（第 ${pageNumber} 页）\n`);
    return 0;
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run };
