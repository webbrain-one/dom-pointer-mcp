'use strict';

const S = require('./shared');

// ===== 子命令：delete（移入回收站，预览→--execute） =====
async function cmdDelete(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, { boolean: ['json', 'auto-login', 'execute'] });
  const docId = S.extractId(parsed._[0]);
  if (!docId) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace delete <doc-id> [--execute]', null, 2);

  // v1 文档：可取 title + 校验 PAGE_REMOVE 权限。
  // v2 资源（多维表格 sheet / 文件夹 folder）不在 /v1/pages 下，查询返回 PAGE_NOT_EXIST，
  // 但删除端点 /v2/folders/bulkRemoveAsyn 对其有效——这类跳过 v1 权限校验，仅标注类型。
  const info = await S.apiWithAuth(cookieRef, autoLogin, `/v1/pages/${encodeURIComponent(docId)}?_t=${Date.now()}`);
  const pageObj = info && info.data && info.data.page;
  const isV1 = !!pageObj;
  const title = isV1 ? (pageObj.title || docId) : docId;

  if (isV1) {
    const canDelete = Array.isArray(pageObj.permissions) && pageObj.permissions.includes('PAGE_REMOVE');
    if (!canDelete) return S.fail(asJson, 'network', `对 "${title}" 无删除权限（PAGE_REMOVE）`, null, 5);
  }

  if (!parsed.execute) {
    const rows = [
      { field: 'status', value: 'dry-run（预览）' },
      { field: 'doc_id', value: docId },
      { field: 'title', value: title },
    ];
    if (!isV1) rows.push({ field: 'note', value: '非 v1 文档（多维表格/文件夹等），跳过权限校验' });
    rows.push({ field: '操作', value: '⚠️ 加 --execute 执行删除（移入回收站）' });
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }
  // 真实删除端点（抓包确认）：POST /v2/folders/bulkRemoveAsyn {pageIds:[...]}
  const res = await S.apiWithAuth(cookieRef, autoLogin, `/v2/folders/bulkRemoveAsyn`, { method: 'POST', body: { pageIds: [docId] } });
  if (!res || res.status !== 'success') return S.fail(asJson, 'network', '删除失败：' + ((res && res.errMsg) || JSON.stringify(res)), null, 5);
  const rows = [
    { field: 'status', value: '✅ 已删除（移入回收站）' },
    { field: 'doc_id', value: docId },
    { field: 'title', value: title },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdDelete };
