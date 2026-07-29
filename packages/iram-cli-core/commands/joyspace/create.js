'use strict';

const S = require('./shared');

// ===== 子命令：create =====
async function cmdCreate(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, {
    string: ['title', 'space', 'folder-id'],
    boolean: ['json', 'auto-login'],
  });
  const typeName = String(parsed._[0] || 'doc').trim().toLowerCase();
  const title = String(parsed.title || '').trim();
  const { teamId: parsedTeamId, folderId: parsedFolderId } = S.extractTeamId(String(parsed.space || '').trim());
  const teamId = parsedTeamId || 'root';
  const folderId = String(parsed['folder-id'] || '').trim() || parsedFolderId || 'root';

  const cfgg = S.TYPE_CONFIG[typeName];
  if (!cfgg) return S.fail(asJson, 'args', `未知类型 "${typeName}"。可选：${S.VALID_TYPES.join(', ')}`, null, 2);

  let body, apiPath;
  if (cfgg.apiType === 'folder') {
    apiPath = '/v2/folders';
    body = { name: title || '新建文件夹', teamId, parent: folderId };
  } else if (cfgg.apiType === 'v2') {
    apiPath = '/v2/pages';
    body = { pageType: cfgg.pageType, page_type: cfgg.pageType, templateId: '', teamId, folderId };
  } else {
    apiPath = '/v1/pages';
    body = { page_type: cfgg.pageType, pageType: cfgg.pageType, templateId: cfgg.templateId || '', teamId, folderId };
    if (title) body.title = title;
    if (cfgg.scene) { body.scene = cfgg.scene; body.templatePageId = cfgg.templateId; }
    if (!cfgg.templateId && !cfgg.scene) body.type = 'doc';
  }

  const res = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, apiPath, { method: 'POST', body }));
  if (!res || res.status !== 'success' || !(res.data && res.data.id)) {
    return S.fail(asJson, 'network', 'create 失败：' + ((res && (res.errMsg || res.error)) || JSON.stringify(res)), null, 5);
  }
  const id = res.data.id;
  const url = cfgg.apiType === 'folder'
    ? (teamId !== 'root' ? `https://joyspace.jd.com/teams/${teamId}/${id}` : `https://joyspace.jd.com/folder/${id}`)
    : `https://joyspace.jd.com/pages/${id}`;
  const rows = [
    { field: 'status', value: `✅ ${cfgg.label}已创建` },
    { field: 'type', value: typeName },
    { field: 'id', value: id },
    { field: 'url', value: url },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdCreate };
