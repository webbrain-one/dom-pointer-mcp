'use strict';

const S = require('./shared');

// ===== 子命令：upload =====
// 把本地文件上传到 JoySpace，生成一个可在线预览/编辑的文档页。
async function cmdUpload(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, {
    string: ['title', 'space', 'folder-id'],
    boolean: ['json', 'auto-login'],
  });
  const file = String(parsed._[0] || '').trim();
  if (!file) return S.fail(asJson, 'args', '缺少文件路径。用法：iramcli joyspace upload <file> [--space <teamId|url>] [--folder-id <id>] [--title t]', null, 2);

  const filePath = S.path.resolve(file);
  const { teamId: parsedTeamId, folderId: parsedFolderId } = S.extractTeamId(String(parsed.space || '').trim());
  const teamId = parsedTeamId || 'root';
  const folderId = String(parsed['folder-id'] || '').trim() || parsedFolderId || 'root';
  const title = String(parsed.title || '').trim();

  const res = await S.uploadFile(cookieRef, autoLogin, { filePath, teamId, folderId, title });

  const rows = [
    { field: 'status', value: '✅ 上传成功' },
    { field: 'title', value: res.title },
    { field: 'id', value: res.id },
    { field: 'url', value: res.url },
  ];
  if (res.editUrl) rows.push({ field: 'editUrl', value: res.editUrl });
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdUpload };
