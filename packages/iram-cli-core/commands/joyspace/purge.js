'use strict';

const S = require('./shared');

// ===== 子命令：purge（从回收站彻底删除，预览→--execute） =====
// 与 delete 不同：delete 是“移入回收站”；purge 是“回收站内彻底删除，不可恢复”。
// trashId 为回收站条目的数字 id（用 `iramcli joyspace list trash` 获取，非文档 pageId）。
async function cmdPurge(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, { boolean: ['json', 'auto-login', 'execute'] });
  const raw = String(parsed._[0] || '').trim();
  if (!raw) return S.fail(asJson, 'args', '缺少 trashId。用法：iramcli joyspace purge <trashId[,trashId2]> [--execute]（trashId 用 list trash 获取）', null, 2);

  const ids = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const invalid = ids.filter((s) => !/^\d+$/.test(s));
  if (invalid.length) {
    return S.fail(asJson, 'args', `trashId 必须为数字（回收站条目 id，非文档 pageId）：${invalid.join(', ')}。用 \`iramcli joyspace list trash\` 获取。`, null, 2);
  }

  if (!parsed.execute) {
    const rows = ids.map((id, i) => ({ field: `trashId[${i + 1}]`, value: id }));
    rows.push({ field: '操作', value: '⚠️ 彻底删除（不可恢复）。加 --execute 执行' });
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }

  // 彻底删除端点（抓包确认）：POST /v2/trashes/bulkRemoveTrashesPage {trashIds:[<数字>]}
  const results = [];
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    const res = await S.apiWithAuth(cookieRef, autoLogin, `/v2/trashes/bulkRemoveTrashesPage`, { method: 'POST', body: { trashIds: [Number(id)] } });
    results.push({ id, ok: !!(res && res.status === 'success'), err: res && (res.errMsg || res.error) });
  }
  const failed = results.filter((r) => !r.ok);
  const rows = results.map((r) => ({ field: `trashId ${r.id}`, value: r.ok ? '✅ 已彻底删除' : `❌ 失败：${r.err || '未知'}` }));
  if (failed.length) return S.emitRows(asJson, { columns: ['field', 'value'], rows }) || 5;
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdPurge };
