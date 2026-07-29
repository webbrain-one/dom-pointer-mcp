'use strict';

const S = require('./shared');

async function cmdDeployStatus(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun deploy-status <app> --group <g>', null, 2);
  if (!parsed.group) return S.fail(asJson, 'args', '缺少 --group。', null, 2);
  const group = parsed.group;

  const onlineResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/onlineInfo`);
  if (!onlineResult || onlineResult.code !== 200 || !onlineResult.data) {
    return S.fail(asJson, 'network', `获取分组 "${group}" 状态失败：${(onlineResult && onlineResult.message) || ''}`, null, 5);
  }
  const podCountResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/podCounts?groupNames=${group}`);
  const podPageResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/groupDeployPodPage?pageNum=1&pageSize=100`, { method: 'POST', body: {} });

  const d = onlineResult.data;
  const cfgg = d.baseLineConfig || {};
  const podCountData = ((podCountResult && podCountResult.data) || []).find((p) => p.groupName === group) || {};
  const desired = podCountData.podCount != null ? podCountData.podCount : cfgg.podCount != null ? cfgg.podCount : 0;
  const pods = (podPageResult && podPageResult.data && podPageResult.data.list) || [];
  const runningCount = pods.filter((p) => p.status === 'Running' && p.ready).length;
  const totalPods = pods.length;
  const restarts = pods.reduce((sum, p) => sum + (p.restartCount || 0), 0);

  let healthStatus;
  if (totalPods === 0) healthStatus = '⚠️ 无实例';
  else if (runningCount === totalPods && runningCount >= desired) healthStatus = '✅ 健康';
  else if (runningCount > 0) healthStatus = `⚠️ 部分异常 (${runningCount}/${totalPods} 正常)`;
  else healthStatus = '❌ 不可用';

  const lbStatuses = [...new Set(pods.map((p) => p.lbStatus).filter(Boolean))];
  const jsfStatuses = [...new Set(pods.map((p) => p.jsfStatus).filter(Boolean))];
  let trafficStatus = '';
  if (lbStatuses.includes('active') || jsfStatuses.includes('active')) trafficStatus = '✅ 流量正常';
  else if (lbStatuses.length || jsfStatuses.length) trafficStatus = `⚠️ ${[...lbStatuses, ...jsfStatuses].join('/')}`;

  const deployStatusMap = { finish: '✅ 已完成', doing: '🔄 部署中', fail: '❌ 失败', pass: '✅ 已通过' };
  const onlineTypeMap = { RollingUpdate: '滚动更新', GrayUpdate: '灰度更新', ScaleUp: '扩容', ScaleDown: '缩容', RollBack: '回滚' };

  const rows = [
    { field: '应用', value: app },
    { field: '分组', value: group },
    { field: '环境', value: d.env === 'pro' ? '生产' : d.env === 'pre' ? '预发' : d.env || '' },
    { field: '运行状态', value: healthStatus },
    { field: '实例', value: `${runningCount}/${desired} 运行中` },
  ];
  if (restarts > 0) rows.push({ field: '累计重启', value: `${restarts} 次` });
  if (trafficStatus) rows.push({ field: '流量', value: trafficStatus });
  rows.push(
    { field: '当前版本', value: cfgg.image || '' },
    { field: '规格', value: cfgg.flavor || '' },
    { field: '区域', value: cfgg.regionCn || cfgg.region || '' },
    { field: '部署状态', value: deployStatusMap[d.onlineStatus] || d.onlineStatus || '' },
    { field: '上线方式', value: onlineTypeMap[d.onlineType] || d.onlineType || '' }
  );
  if (d.onlineStatus === 'doing') rows.push({ field: '⚠️ 进行中', value: d.onlineStatusMessage || '部署进行中...' });
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdDeployStatus };
