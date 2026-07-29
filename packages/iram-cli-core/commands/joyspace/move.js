'use strict';

const S = require('./shared');

// ===== 子命令：move（移动到目标文件夹） =====
async function cmdMove(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, { string: ['target', 'type', 'team-id'], boolean: ['json', 'auto-login'] });
  const sourceRaw = String(parsed._[0] || '').trim();
  const targetId = S.extractId(parsed.target);
  const typeHint = String(parsed.type || 'auto').trim().toLowerCase();
  let teamId = String(parsed['team-id'] || '').trim();
  if (!sourceRaw) return S.fail(asJson, 'args', '缺少 source。用法：iramcli joyspace move <src[,src2]> --target <folderId>', null, 2);
  if (!targetId) return S.fail(asJson, 'args', '缺少 --target（目标文件夹 ID）', null, 2);
  if (!['auto', 'page', 'folder'].includes(typeHint)) return S.fail(asJson, 'args', '--type 必须是 auto/page/folder', null, 2);
  const sourceIds = sourceRaw.split(',').map((s) => S.extractId(s)).filter(Boolean);
  if (!sourceIds.length) return S.fail(asJson, 'args', '无有效 source ID', null, 2);

  // 自动获取 teamId
  if (!teamId) {
    const tf = await S.apiWithAuth(cookieRef, autoLogin, `/v2/folders/${encodeURIComponent(targetId)}`);
    teamId = (tf && tf.data && (tf.data.team_id || tf.data.teamId)) || '';
    if (!teamId) {
      const sf = await S.apiWithAuth(cookieRef, autoLogin, `/v2/folders/${encodeURIComponent(sourceIds[0])}`).catch(() => null);
      teamId = (sf && sf.data && (sf.data.team_id || sf.data.teamId)) || '';
      if (!teamId) {
        const sp = await S.apiWithAuth(cookieRef, autoLogin, `/v1/pages/${encodeURIComponent(sourceIds[0])}`).catch(() => null);
        const pg = sp && sp.data && sp.data.page;
        teamId = (pg && (pg.team_id || pg.teamId)) || '';
      }
    }
    if (!teamId) return S.fail(asJson, 'args', '无法自动获取 teamId，请用 --team-id 指定', null, 2);
  }

  let pageIds = [], folderIds = [];
  if (typeHint === 'page') pageIds = sourceIds;
  else if (typeHint === 'folder') folderIds = sourceIds;
  else {
    for (const id of sourceIds) {
      const r = await S.apiWithAuth(cookieRef, autoLogin, `/v2/folders/${encodeURIComponent(id)}`).catch(() => null);
      if (r && r.status === 'success' && r.data) folderIds.push(id);
      else pageIds.push(id);
    }
  }

  const body = { folderId: targetId, teamId, folderIds, pageIds, bizType: 4 };
  const res = await S.apiWithAuth(cookieRef, autoLogin, `/v2/exploer/batch/moveToV2`, { method: 'POST', body });
  if (!res || res.status !== 'success') return S.fail(asJson, 'network', '移动失败：' + ((res && (res.data || res.message)) || JSON.stringify(res)), null, 5);
  const taskId = res.data;

  let progress = 0;
  const intervals = [300, 500, 1000, 2000, 3000, 5000, 5000, 5000, 5000, 5000];
  for (const iv of intervals) {
    await S.sleep(iv);
    const p = await S.apiWithAuth(cookieRef, autoLogin, `/v1/percent/${encodeURIComponent(taskId)}`).catch(() => null);
    const pct = p && p.status === 'success' ? p.data : -1;
    if (typeof pct === 'number' && pct >= 0) progress = pct;
    if (progress >= 100) break;
  }
  const desc = [];
  if (pageIds.length) desc.push(`${pageIds.length}个文档`);
  if (folderIds.length) desc.push(`${folderIds.length}个文件夹`);
  const rows = [
    { field: 'status', value: progress >= 100 ? '✅ 已移动' : '⚠️ 超时（可能后台继续）' },
    { field: 'source', value: sourceIds.join(', ') },
    { field: 'target', value: targetId },
    { field: 'task_id', value: taskId },
    { field: 'message', value: `${desc.join('和')}（进度 ${progress}%）` },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdMove };
