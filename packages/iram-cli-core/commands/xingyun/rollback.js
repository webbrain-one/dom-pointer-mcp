'use strict';

const S = require('./shared');

async function cmdRollback(argv, cfg) {
  const parsed = S.parseArgs(argv, { string: ['group'], boolean: ['json', 'auto-login', 'confirm'] });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun rollback <app> --group <g> [--confirm]', null, 2);
  if (!parsed.group) return S.fail(asJson, 'args', '缺少 --group。', null, 2);
  const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };
  const group = parsed.group;

  const onlineResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/onlineInfo`);
  if (!onlineResult || onlineResult.code !== 200 || !onlineResult.data) return S.fail(asJson, 'network', `获取分组 "${group}" 状态失败`, null, 5);
  const onlineInfo = onlineResult.data;
  const currentImage = (onlineInfo.baseLineConfig && onlineInfo.baseLineConfig.image) || '';

  const histResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/deployHistory`, { method: 'POST', body: { pageNum: 1, pageSize: 10 } });
  const histList = (histResult && histResult.data && histResult.data.list) || [];
  const prevVersion = histList.find((h) => h.image && h.image !== currentImage && h.status === 'pass');
  if (!prevVersion) return S.fail(asJson, 'network', '找不到可回滚的上一版本', null, 5);

  if (!parsed.confirm) {
    const rows = [
      { field: '应用', value: app },
      { field: '分组', value: group },
      { field: '当前镜像', value: currentImage },
      { field: '回滚目标', value: prevVersion.image },
      { field: '该版本部署时间', value: prevVersion.createTime || '' },
      { field: '操作', value: '⚠️ 添加 --confirm 执行回滚' },
    ];
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }
  if (onlineInfo.onlineStatus === 'doing') return S.fail(asJson, 'network', '该分组正在部署中，请等待完成后再操作', null, 5);

  const configResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/newestConfigByImage?imageName=${encodeURIComponent(prevVersion.image)}`, { method: 'POST', body: {} });
  const assignConfigUuid = (configResult.data && (configResult.data.uuid || configResult.data.groupConfigUuid)) || onlineInfo.baseUuid || '';
  const deployResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/updateCluster`, {
    method: 'POST', body: S.buildDeployBody(prevVersion.image, assignConfigUuid, onlineInfo.env),
  });
  if (!deployResult || deployResult.code !== 200) return S.fail(asJson, 'network', `回滚失败: ${(deployResult && deployResult.message) || ''}`, null, 5);
  const rows = [
    { field: '结果', value: '✅ 回滚已触发' },
    { field: '应用', value: app },
    { field: '分组', value: group },
    { field: '回滚到', value: prevVersion.image },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdRollback };
