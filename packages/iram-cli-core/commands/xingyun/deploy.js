'use strict';

const S = require('./shared');

async function cmdDeploy(argv, cfg) {
  const parsed = S.parseArgs(argv, { string: ['group', 'image'], boolean: ['json', 'auto-login', 'confirm'] });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun deploy <app> --group <g> [--image img] [--confirm]', null, 2);
  if (!parsed.group) return S.fail(asJson, 'args', '缺少 --group。', null, 2);
  const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };
  const group = parsed.group;

  const onlineResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/onlineInfo`);
  if (!onlineResult || onlineResult.code !== 200 || !onlineResult.data) {
    return S.fail(asJson, 'network', `获取分组 "${group}" 状态失败: ${(onlineResult && onlineResult.message) || ''}`, null, 5);
  }
  const onlineInfo = onlineResult.data;
  const currentImage = (onlineInfo.baseLineConfig && onlineInfo.baseLineConfig.image) || '';

  let targetImage = parsed.image;
  if (!targetImage) {
    const system = await S.getSystemName(cookieRef, autoLogin, app);
    const tasks = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/systems/${system}/apps/${app}/tasks?page_size=5&order=create_at%3A-1&page_num=0`);
    const latest = (Array.isArray(tasks) ? tasks : []).find((t) => t.latest_artifact && t.latest_status === 'succeed');
    if (!latest) return S.fail(asJson, 'network', '没有可用的构建制品，请先执行构建', null, 5);
    targetImage = latest.latest_artifact;
  }

  if (!parsed.confirm) {
    const rows = [
      { field: '应用', value: app },
      { field: '目标分组', value: group },
      { field: '当前镜像', value: currentImage || '(无)' },
      { field: '目标镜像', value: targetImage },
      { field: '部署状态', value: onlineInfo.onlineStatus || '' },
    ];
    if (currentImage === targetImage) rows.push({ field: '⚠️ 注意', value: '当前已是该版本' });
    rows.push({ field: '操作', value: '⚠️ 添加 --confirm 执行部署' });
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }
  if (onlineInfo.onlineStatus === 'doing') return S.fail(asJson, 'network', '该分组正在部署中，请等待完成后再操作', null, 5);

  const configResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/newestConfigByImage?imageName=${encodeURIComponent(targetImage)}`, { method: 'POST', body: {} });
  const assignConfigUuid = (configResult.data && (configResult.data.uuid || configResult.data.groupConfigUuid)) || onlineInfo.baseUuid || '';
  const deployResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/updateCluster`, {
    method: 'POST', body: S.buildDeployBody(targetImage, assignConfigUuid, onlineInfo.env),
  });
  if (!deployResult || deployResult.code !== 200) return S.fail(asJson, 'network', `部署失败: ${(deployResult && deployResult.message) || ''}`, null, 5);
  const rows = [
    { field: '结果', value: '✅ 部署已触发' },
    { field: '应用', value: app },
    { field: '分组', value: group },
    { field: '目标镜像', value: targetImage },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdDeploy };
