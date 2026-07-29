'use strict';

const S = require('./shared');

async function cmdDeployHistory(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun deploy-history <app> --group <g>', null, 2);
  if (!parsed.group) return S.fail(asJson, 'args', '缺少 --group。', null, 2);
  const limit = parseInt(parsed.limit, 10) || 10;
  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${parsed.group}/deployHistory`, {
    method: 'POST',
    body: { pageNum: 1, pageSize: limit },
  });
  if (!result || result.code !== 200 || !result.data || !result.data.list || !result.data.list.length) {
    return S.fail(asJson, 'network', `分组 "${parsed.group}" 没有部署历史`, null, 5);
  }
  const rows = result.data.list.map((d) => ({
    image: d.image || '',
    status: d.status || '',
    onlineType: d.onlineType || '',
    operator: d.applicantErpCn ? `${d.applicantErpCn}(${d.applicantErp})` : d.applicantErp || '',
    createTime: d.createTime || '',
  }));
  return S.emitRows(asJson, { columns: ['image', 'status', 'onlineType', 'operator', 'createTime'], rows });
}

module.exports = { run: cmdDeployHistory };
