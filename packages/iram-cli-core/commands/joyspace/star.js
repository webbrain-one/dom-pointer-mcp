'use strict';

const S = require('./shared');

// ===== 子命令：star（收藏/取消） =====
async function cmdStar(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, { string: ['action'], boolean: ['json', 'auto-login'] });
  const docId = S.extractId(parsed._[0]);
  if (!docId) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace star <doc-id> [--action toggle|add|remove]', null, 2);
  const action = String(parsed.action || 'toggle').trim().toLowerCase();

  const info = await S.apiWithAuth(cookieRef, autoLogin, `/v1/pages/${encodeURIComponent(docId)}?_t=${Date.now()}`);
  const pageObj = info && info.data && info.data.page;
  if (!pageObj) return S.fail(asJson, 'network', `文档 "${docId}" 不存在或无权限`, null, 5);
  const isStarred = !!pageObj.isCollected;

  if (action === 'add' && isStarred) return S.emitRows(asJson, { columns: ['field', 'value'], rows: [{ field: 'status', value: 'ℹ️ 已收藏' }, { field: 'doc_id', value: docId }] });
  if (action === 'remove' && !isStarred) return S.emitRows(asJson, { columns: ['field', 'value'], rows: [{ field: 'status', value: 'ℹ️ 未收藏' }, { field: 'doc_id', value: docId }] });

  const shouldAdd = action === 'add' || (action === 'toggle' && !isStarred);
  let res;
  if (shouldAdd) res = await S.apiWithAuth(cookieRef, autoLogin, `/v1/collections`, { method: 'POST', body: { target_type: 1, target_id: docId } });
  else res = await S.apiWithAuth(cookieRef, autoLogin, `/v1/collections/${encodeURIComponent(docId)}/1`, { method: 'DELETE', body: { target_type: 1, target_id: docId } });
  if (!res || res.status !== 'success') return S.fail(asJson, 'network', '操作失败：' + ((res && res.errMsg) || JSON.stringify(res)), null, 5);
  const rows = [
    { field: 'status', value: shouldAdd ? '✅ 已收藏' : '✅ 已取消收藏' },
    { field: 'doc_id', value: docId },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdStar };
