'use strict';

const S = require('./shared');

async function cmdStatus(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun app-status <app> [--group <g>]', null, 2);

  const appInfo = await S.getAppInfo(cookieRef, autoLogin, app);
  const groupsResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/group?pageNum=1&pageSize=100&needTotalCount=true`);
  const allGroups = (groupsResult && groupsResult.data && groupsResult.data.list) || [];
  const targetGroups = parsed.group ? allGroups.filter((g) => g.groupName === parsed.group) : allGroups;
  if (parsed.group && !targetGroups.length) return S.fail(asJson, 'args', `分组 "${parsed.group}" 不存在`, null, 2);

  const rows = [
    { field: '应用', value: `${appInfo.nickname || app} (${app})` },
    { field: '负责人', value: `${appInfo.appOwnerName || ''}(${appInfo.appOwner || ''})` },
    { field: '系统', value: appInfo.systemName || '' },
    { field: '分组数', value: String(allGroups.length) },
    { field: '---', value: '---' },
  ];
  for (const g of targetGroups) {
    let pods = [];
    try {
      const podResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${g.groupName}/groupDeployPodPage?pageNum=1&pageSize=100`, { method: 'POST', body: {} });
      pods = (podResult && podResult.data && podResult.data.list) || [];
    } catch (_) {}
    const runningCount = pods.filter((p) => p.status === 'Running' && p.ready).length;
    const restarts = pods.reduce((sum, p) => sum + (p.restartCount || 0), 0);
    const envLabel = g.environment === 'pro' ? '生产' : g.environment === 'pre' ? '预发' : g.environment || '';
    let health;
    if (pods.length === 0) health = '⚠️ 无实例';
    else if (runningCount === pods.length) health = '✅ 健康';
    else if (runningCount > 0) health = `⚠️ 部分异常 (${runningCount}/${pods.length})`;
    else health = '❌ 不可用';
    rows.push({ field: `[${g.groupName}]`, value: `${envLabel} | ${g.dataCenterCn || ''} | ${g.flavor || ''}` });
    rows.push({ field: '  运行状态', value: health });
    rows.push({ field: '  实例', value: `${runningCount}/${g.podCount || pods.length} 运行中${restarts > 0 ? ` (累计重启 ${restarts} 次)` : ''}` });
    rows.push({ field: '  镜像', value: g.image || '(无)' });
  }
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdStatus };
