'use strict';

const S = require('./shared');

async function cmdDomains(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun domains <app>', null, 2);
  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/domains`);
  if (!result || result.code !== 200 || !result.data || !result.data.list || !result.data.list.length) {
    return S.fail(asJson, 'network', `应用 "${app}" 没有配置域名`, null, 5);
  }
  const rows = result.data.list.map((d) => ({
    domain: d.domain || '',
    vip: (d.vipInfos || []).map((v) => v.vip).join(', ') || '',
    status: (d.vipInfos || []).every((v) => v.status === 1) ? 'active' : 'inactive',
  }));
  return S.emitRows(asJson, { columns: ['domain', 'vip', 'status'], rows });
}

module.exports = { run: cmdDomains };
