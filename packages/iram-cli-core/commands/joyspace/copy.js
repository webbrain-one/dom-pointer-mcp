'use strict';

const S = require('./shared');

// ===== 子命令：copy（复制副本） =====
async function cmdCopy(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, { boolean: ['json', 'auto-login'] });
  const pageId = S.extractId(parsed._[0]);
  if (!pageId) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace copy <doc-id>', null, 2);
  const res = await S.apiWithAuth(cookieRef, autoLogin, `/v1/pages/copyTo`, { method: 'POST', body: { pageId } });
  if (!res || res.status !== 'success' || !(res.data && res.data.id)) {
    return S.fail(asJson, 'network', '复制失败：' + ((res && res.errMsg) || JSON.stringify(res)), null, 5);
  }
  const rows = [
    { field: 'status', value: '✅ 副本已创建' },
    { field: 'original', value: pageId },
    { field: 'copy_url', value: `https://joyspace.jd.com/pages/${res.data.id}` },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdCopy };
