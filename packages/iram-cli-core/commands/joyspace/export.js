'use strict';

const S = require('./shared');

// ===== 子命令：export（表格 → xlsx） =====
async function cmdExport(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, {
    string: ['output', 'title'],
    boolean: ['json', 'auto-login'],
  });
  let docId = String(parsed._[0] || '').trim();
  if (!docId) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace export <sheet-id> [--output path]', null, 2);
  const m = docId.match(/\/(?:sheets|pages)\/([a-zA-Z0-9]+)/);
  if (m) docId = m[1];

  const { token, teamId } = await S.getFocusToken(cookieRef, autoLogin);
  const focusHeaders = { 'focus-token': token, 'focus-team-id': teamId, 'focus-client': 'WEB' };

  const title = String(parsed.title || '').trim() || docId;
  process.stderr.write('触发导出…\n');
  const trig = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, '/v2/sm/export', { method: 'POST', headers: focusHeaders, body: { fileId: docId, title, exportType: '' } }));
  if (!trig || trig.status !== 'success' || !(trig.data && trig.data.taskId)) {
    return S.fail(asJson, 'network', '导出触发失败：' + ((trig && trig.errMsg) || JSON.stringify(trig)) + '（注意：仅表格类文档可导出，协作文档正文请用 MCP）', null, 5);
  }
  const taskId = trig.data.taskId;

  let downloadUrl = null;
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    await S.sleep(2000);
    const poll = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, '/v2/sm/getExportProcess', { method: 'POST', headers: focusHeaders, body: { fileId: docId, taskId } }));
    if (!poll || poll.status !== 'success') return S.fail(asJson, 'network', '导出轮询失败：' + ((poll && poll.errMsg) || ''), null, 5);
    const progress = parseInt((poll.data && poll.data.progress) || '0', 10);
    if (progress >= 100 && poll.data && poll.data.downloadUrl) { downloadUrl = poll.data.downloadUrl; break; }
  }
  if (!downloadUrl) return S.fail(asJson, 'network', '导出超时（180s）', null, 5);

  const resp = await fetch(downloadUrl, { redirect: 'follow' });
  if (!resp.ok) return S.fail(asJson, 'network', `下载失败 (HTTP ${resp.status})`, null, 5);
  const buf = Buffer.from(await resp.arrayBuffer());

  let savePath = parsed.output ? S.path.resolve(parsed.output) : S.path.join(S.EXPORT_DIR, `${S.safeFileName(title)}.xlsx`);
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
