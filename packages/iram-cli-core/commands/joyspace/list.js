'use strict';

const S = require('./shared');

// ===== list 辅助（API scope） =====
async function getFolderTeamId(cookieRef, autoLogin, folderId) {
  const r = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, `/v1/folders/${encodeURIComponent(folderId)}`));
  return (r && r.data && (r.data.team_id || r.data.teamId)) || (r && (r.team_id || r.teamId)) || '';
}

async function fetchFolderChildren(cookieRef, autoLogin, folderId, teamId, limit = 200) {
  const teamParam = teamId ? `&teamId=${encodeURIComponent(teamId)}` : '';
  const foldersUrl = `/v1/folders/${encodeURIComponent(folderId)}/children?sort=offset${teamParam}`;
  const pagesUrl = `/v1/spaces/${encodeURIComponent(teamId || '_')}/pages?categoryId=${encodeURIComponent(folderId)}&sort=offset&start=0&length=${limit}`;
  const [fRes, pRes] = await Promise.all([
    S.apiWithAuth(cookieRef, autoLogin, foldersUrl).then(S.unwrap),
    S.apiWithAuth(cookieRef, autoLogin, pagesUrl).then(S.unwrap),
  ]);
  const folders = Array.isArray(fRes && fRes.data) ? fRes.data : [];
  const rawPages = pRes && pRes.data;
  const pages = Array.isArray(rawPages && rawPages.pages) ? rawPages.pages : Array.isArray(rawPages) ? rawPages : [];
  return { folders, pages: pages.filter((p) => !p.isFolder) };
}

// ===== 子命令：list =====
async function cmdList(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, {
    string: ['space-id', 'folder-id', 'depth', 'limit'],
    boolean: ['json', 'auto-login', 'recursive'],
  });
  const scope = String(parsed._[0] || 'recent').trim().toLowerCase();
  const spaceInput = String(parsed['space-id'] || '').trim();
  const folderInput = String(parsed['folder-id'] || '').trim();
  const limit = Math.min(Math.max(parseInt(parsed.limit, 10) || 50, 1), 500);

  const cols = ['rank', 'name', 'type', 'owner', 'updated', 'url'];

  if (scope === 'recent' || scope === 'created') {
    return S.fail(asJson, 'args', `scope "${scope}" 依赖浏览器渲染，纯 CLI 不支持。请用 joytest MCP 的 joyspace 能力，或用 scope=spaces/space/folder/personal。`, null, 2);
  }

  if (scope === 'spaces') {
    const r = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, `/v3/teams`));
    const teams = (r && r.data && r.data.teams) || [];
    if (!teams.length) return S.fail(asJson, 'network', '未加入任何团队空间', null, 5);
    const rows = teams.slice(0, limit).map((t, i) => ({
      rank: i + 1, name: t.name || '(untitled)', type: '团队空间',
      owner: (t.author && (t.author.name || t.author.username)) || '-',
      updated: t.updated_at || t.created_at || '-', url: `https://joyspace.jd.com/teams/${t.id}`,
    }));
    return S.emitRows(asJson, { columns: cols, rows });
  }

  if (scope === 'space') {
    const { teamId, folderId: urlFolderId } = S.extractTeamId(spaceInput);
    const folderId = folderInput || urlFolderId;
    if (!teamId) return S.fail(asJson, 'args', 'scope=space 需要 --space-id（团队空间 ID 或 URL）', null, 2);
    const { folders, pages } = await fetchFolderChildren(cookieRef, autoLogin, folderId || 'root', teamId, limit);
    const items = [
      ...folders.map((f) => ({ name: f.title || f.name || '(untitled)', type: '文件夹', owner: (f.author && f.author.name) || '-', updated: f.updated_at || '-', url: `https://joyspace.jd.com/teams/${teamId}/${f.id}` })),
      ...pages.map((p) => ({ name: p.title || p.full_name || '(untitled)', type: S.PAGE_TYPE_MAP[p.page_type] || '文档', owner: (p.author && p.author.name) || p.created_by || '-', updated: p.updated_at || '-', url: p.id ? `https://joyspace.jd.com/pages/${p.id}` : '-' })),
    ];
    if (!items.length) return S.fail(asJson, 'network', folderId ? '该文件夹为空' : '该团队空间为空', null, 5);
    return S.emitRows(asJson, { columns: cols, rows: items.slice(0, limit).map((it, i) => ({ rank: i + 1, ...it })) });
  }

  if (scope === 'folder') {
    if (!folderInput) return S.fail(asJson, 'args', 'scope=folder 需要 --folder-id', null, 2);
    const cleanId = folderInput.startsWith('http') ? (folderInput.match(/\/folder\/([^/?]+)/) || [])[1] || folderInput : folderInput;
    const teamId = await getFolderTeamId(cookieRef, autoLogin, cleanId);
    const { folders, pages } = await fetchFolderChildren(cookieRef, autoLogin, cleanId, teamId, limit);
    const items = [
      ...folders.map((f) => ({ name: f.name || f.title || '(untitled)', type: '文件夹', owner: (f.author && f.author.name) || '-', updated: f.updated_at || '-', url: `https://joyspace.jd.com/folder/${f.id}` })),
      ...pages.map((p) => ({ name: p.title || p.name || '(untitled)', type: S.PAGE_TYPE_MAP[p.page_type] || '文档', owner: (p.author && p.author.name) || p.created_by || '-', updated: p.updated_at || '-', url: p.id ? `https://joyspace.jd.com/pages/${p.id}` : '-' })),
    ];
    if (!items.length) return S.fail(asJson, 'network', `文件夹 "${cleanId}" 为空`, null, 5);
    return S.emitRows(asJson, { columns: cols, rows: items.slice(0, limit).map((it, i) => ({ rank: i + 1, ...it })) });
  }

  if (scope === 'personal') {
    // 私人空间文档：网页用 /v1/spaces/root/pages?categoryId=root（root=私人空间根），返回正常文档。
    // 注意：不要用 /v1/pages?spaceId=$userId —— 该端点会把已删除(status=0)的 tombstone 也返回且封顶 20 条，
    //       最近删除记录会占满前排把正常文档挤出，导致误判“无文档”。
    const r = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, `/v1/spaces/root/pages?categoryId=root&sort=-updated_at&start=0&length=${limit}`));
    const raw = r && r.data;
    const pages = Array.isArray(raw && raw.pages) ? raw.pages : (Array.isArray(raw) ? raw : []);
    const active = pages.filter((it) => it.status === 1);
    if (!active.length) return S.fail(asJson, 'network', '私人空间无文档', null, 5);
    const rows = active.slice(0, limit).map((it, i) => ({
      rank: i + 1, name: it.title || it.full_name || '(untitled)', type: S.PAGE_TYPE_MAP[it.page_type] || '文档',
      owner: (it.author && it.author.name) || it.created_by || '-', updated: it.updated_at || '-',
      url: it.id ? `https://joyspace.jd.com/pages/${it.id}` : '-',
    }));
    return S.emitRows(asJson, { columns: cols, rows });
  }

  if (scope === 'trash') {
    // 回收站列表：翻页拉全，输出 trashId（彻底删除用）+ 标题 + 类型 + 删除时间 + 原文档 id
    let all = [];
    let start = 0;
    for (;;) {
      const r = await S.apiWithAuth(cookieRef, autoLogin, `/v2/trashes/getTrashesList?sort=-updated_at&traType=3&start=${start}&length=20&search=`);
      const arr = (r && r.data && r.data.trashes) || [];
      all = all.concat(arr);
      if (arr.length < 20 || all.length >= limit) break;
      start += 20;
    }
    if (!all.length) return S.fail(asJson, 'network', '回收站为空', null, 5);
    const tcols = ['rank', 'trashId', 'name', 'type', 'deletedAt', 'originId'];
    const rows = all.slice(0, limit).map((t, i) => ({
      rank: i + 1,
      trashId: t.id,
      name: t.title || (t.origin && t.origin.title) || '(untitled)',
      type: S.PAGE_TYPE_MAP[t.page_type] || '文档',
      deletedAt: t.updated_at || '-',
      originId: t.origin_id || (t.origin && t.origin.id) || '-',
    }));
    return S.emitRows(asJson, { columns: tcols, rows });
  }

  return S.fail(asJson, 'args', `未知 scope "${scope}"。支持: spaces / space / folder / personal / trash（recent/created 需浏览器，用 MCP）`, null, 2);
}

module.exports = { run: cmdList };
