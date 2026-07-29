'use strict';

const S = require('./shared');

async function cmdApps(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const keyword = (parsed._[0] || '').toLowerCase();
  const limit = parseInt(parsed.limit, 10) || 20;
  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps?pageNum=1&pageSize=200&needTotalCount=true&roleType=user&tenant=`);
  if (!result || result.code !== 200 || !result.data || !result.data.list) {
    return S.fail(asJson, 'network', '获取应用列表失败：' + ((result && result.message) || '返回异常'), null, 5);
  }
  let apps = result.data.list;
  if (keyword) {
    apps = apps.filter((a) => (a.appName || '').toLowerCase().includes(keyword) || (a.nickname || '').toLowerCase().includes(keyword));
  }
  const rows = apps.slice(0, limit).map((a) => ({
    name: a.nickname || a.appName,
    appCode: a.appName,
    type: a.appType || a.type || '',
    owner: a.appOwner || '',
    system: a.systemName || '',
  }));
  return S.emitRows(asJson, { columns: ['name', 'appCode', 'type', 'owner', 'system'], rows });
}

module.exports = { run: cmdApps };
