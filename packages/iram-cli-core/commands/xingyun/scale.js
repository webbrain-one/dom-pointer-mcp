'use strict';

const S = require('./shared');

async function cmdScale(argv, cfg) {
  const parsed = S.parseArgs(argv, { string: ['group', 'count'], boolean: ['json', 'auto-login', 'confirm'] });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun scale <app> --group <g> --count <n> [--confirm]', null, 2);
  if (!parsed.group) return S.fail(asJson, 'args', '缺少 --group。', null, 2);
  const count = parseInt(parsed.count, 10);
  if (!Number.isInteger(count)) return S.fail(asJson, 'args', '缺少或非法 --count（目标 Pod 数）。', null, 2);
  const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };
  const group = parsed.group;

  const onlineResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/onlineInfo`);
  if (!onlineResult || onlineResult.code !== 200 || !onlineResult.data) return S.fail(asJson, 'network', `获取分组 "${group}" 状态失败`, null, 5);
  const currentPods = (onlineResult.data.baseLineConfig && onlineResult.data.baseLineConfig.podCount != null) ? onlineResult.data.baseLineConfig.podCount : '?';
  const groupConfigUuid = onlineResult.data.baseUuid || '';

  if (!parsed.confirm) {
    const rows = [
      { field: '应用', value: app },
      { field: '分组', value: group },
      { field: '当前 Pod 数', value: String(currentPods) },
      { field: '目标 Pod 数', value: String(count) },
      { field: '操作', value: '⚠️ 添加 --confirm 执行扩缩容' },
    ];
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }
  const action = count > currentPods ? 'scaleUp' : 'scaleDown';
  const scaleResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/${action}`, {
    method: 'POST', body: { groupConfigUuid, podCount: count },
  });
  if (!scaleResult || scaleResult.code !== 200) return S.fail(asJson, 'network', `扩缩容失败: ${(scaleResult && scaleResult.message) || ''}`, null, 5);
  const rows = [
    { field: '结果', value: `✅ ${action === 'scaleUp' ? '扩容' : '缩容'}已触发` },
    { field: '应用', value: app },
    { field: '分组', value: group },
    { field: '目标 Pod 数', value: String(count) },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdScale };
