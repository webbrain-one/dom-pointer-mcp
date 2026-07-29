'use strict';

const S = require('./shared');

async function cmdGroups(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun groups <app>', null, 2);
  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/group?pageNum=1&pageSize=100&needTotalCount=true`);
  if (!result || result.code !== 200 || !result.data || !result.data.list || !result.data.list.length) {
    return S.fail(asJson, 'network', `应用 "${app}" 没有分组或获取失败`, null, 5);
  }
  const rows = result.data.list.map((g) => ({
    group: g.groupName,
    env: g.environment || '',
    image: g.image || '',
    podCount: g.podCount != null ? g.podCount : '',
    flavor: g.flavor || `${g.cpuLimit || '?'}C/${g.memLimit || '?'}`,
    dc: g.dataCenterCn || g.dataCenter || '',
  }));
  return S.emitRows(asJson, { columns: ['group', 'env', 'image', 'podCount', 'flavor', 'dc'], rows });
}

module.exports = { run: cmdGroups };
