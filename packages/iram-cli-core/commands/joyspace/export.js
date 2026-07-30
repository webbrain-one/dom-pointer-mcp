'use strict';

const S = require('./shared');

// ===== 子命令：export（表格 → xlsx 落盘） =====
async function cmdExport(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, {
    string: ['output', 'title'],
    boolean: ['json', 'auto-login'],
  });
  const docId = S.extractId(String(parsed._[0] || '').trim());
  if (!docId) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace export <sheet-id> [--output path]', null, 2);

  const title = String(parsed.title || '').trim() || docId;
  process.stderr.write('触发导出…\n');
  const buf = await S.exportSheetBuffer(cookieRef, autoLogin, docId, title);

  const savePath = parsed.output ? S.path.resolve(parsed.output) : S.path.join(S.EXPORT_DIR, `${S.safeFileName(title)}.xlsx`);
  const dir = S.path.dirname(savePath);
  if (!S.fs.existsSync(dir)) S.fs.mkdirSync(dir, { recursive: true });
  S.fs.writeFileSync(savePath, buf);

  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, title, output: savePath, size: buf.length }) + '\n');
    return 0;
  }
  const rows = [
    { field: 'status', value: '✅ 导出成功' },
    { field: 'title', value: title },
    { field: 'format', value: 'Excel (.xlsx)' },
    { field: 'output', value: savePath },
    { field: 'size', value: `${(buf.length / 1024).toFixed(1)} KB` },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdExport };
