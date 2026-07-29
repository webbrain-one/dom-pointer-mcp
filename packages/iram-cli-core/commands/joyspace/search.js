'use strict';

const S = require('./shared');

// ===== 子命令：search =====
const SEARCH_TYPE_MAP = { doc: 1, 文档: 1, sheet: 3, 表格: 3, slide: 5, 幻灯片: 5, mind: 8, 思维导图: 8, multitable: 10, 多维表格: 10, whiteboard: 11, 白板: 11, folder: 0, 文件夹: 0 };
const SEARCH_TIME_MAP = { day: 1, '1d': 1, week: 2, '1w': 2, month: 3, '1m': 3, quarter: 4, '3m': 4 };
const SEARCH_RESULT_TYPE = { 0: '文件夹', 6: '文件', 10: '表格', 12: '传统文档', 13: '文档', 15: '会议文档', 18: '表格', 21: '多维表格', 25: '白板' };

function searchBody(query, classification, opts = {}) {
  return {
    search: query, clear: false, classiFication: classification, pageType: opts.pageType || [], tags: opts.tags || [],
    timeRange: opts.timeRange !== undefined ? opts.timeRange : -1, scene: opts.scene || 'global',
    sender: [], receiver: [], digestLength: 80, start: opts.start || 0, length: opts.length || 30,
    ...(opts.teamId ? { teamId: opts.teamId } : {}),
  };
}

async function cmdSearch(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, { string: ['limit', 'scope', 'team', 'type', 'time', 'filter'], boolean: ['json', 'auto-login'] });
  const query = String(parsed._[0] || '').trim();
  if (!query) return S.fail(asJson, 'args', '缺少搜索关键词。用法：iramcli joyspace search <query> [--scope auto|related|all|team] [--team <name>] [--type doc] [--limit 20]', null, 2);
  const limit = Math.min(Math.max(parseInt(parsed.limit, 10) || 20, 1), 100);
  const scope = String(parsed.scope || 'auto').trim();
  const teamArg = String(parsed.team || '').trim();
  const typeArg = String(parsed.type || '').trim();
  const timeArg = String(parsed.time || '').trim();
  const filter = String(parsed.filter || '').trim();

  const isWeekly = typeArg === 'weekly' || typeArg === '周报';
  const pageType = isWeekly ? [] : typeArg && SEARCH_TYPE_MAP[typeArg] !== undefined ? [SEARCH_TYPE_MAP[typeArg]] : [];
  const tags = isWeekly ? [4] : [];
  const timeRange = timeArg ? SEARCH_TIME_MAP[timeArg] || -1 : -1;
  const SEARCH_API = '/v2/search/global?sort=-updated_at';

  // 解析 teamId
  let teamId = '';
  let userTeamIds = [];
  const teamsRes = await S.apiWithAuth(cookieRef, autoLogin, `/v3/teams`);
  const teamList = (teamsRes && teamsRes.data && (Array.isArray(teamsRes.data) ? teamsRes.data : teamsRes.data.teams)) || [];
  if (teamArg) {
    if (teamArg.length > 15 && /^[$a-zA-Z0-9]+$/.test(teamArg)) teamId = teamArg;
    else {
      const matched = teamList.find((t) => t.name && t.name.includes(teamArg));
      if (matched) teamId = matched.id;
      else return S.fail(asJson, 'args', `未找到匹配 "${teamArg}" 的团队。你所属：${teamList.map((t) => t.name).filter(Boolean).join('、') || '(无)'}`, null, 2);
    }
  } else if (scope === 'auto') {
    userTeamIds = teamList.filter((t) => t.id).map((t) => t.id);
  }

  let filterCls = null;
  if (filter === 'receivedByMe') filterCls = [1];
  else if (filter === 'sentByMe') filterCls = [2];
  else if (filter === 'recentlyOpened') filterCls = [3];
  else if (filter === 'createdByMe') filterCls = [4];

  const fmt = (item) => {
    const url = item.jumpUrl || item.link || (item.page_id ? `https://joyspace.jd.com/pages/${item.page_id}` : '');
    return {
      title: (item.title || '').replace(/<[^>]+>/g, ''),
      type: SEARCH_RESULT_TYPE[item.page_type] || '文档',
      author: item.create_name || '-', erp: item.create_erp || '-', url: url || '-',
      page_id: item.page_id || item.id || '-', team_id: item.team_id || '-',
      updated_at: item.updated_at || '-',
    };
  };

  const seen = new Set();
  const merged = [];
  const addItems = (items) => { for (const it of items) { const k = it.page_id; if (!k || k === '-' || seen.has(k)) continue; seen.add(k); merged.push(it); } };

  async function doSearch(cls, opts) {
    const r = await S.apiWithAuth(cookieRef, autoLogin, SEARCH_API, { method: 'POST', body: searchBody(query, cls, opts) });
    const items = (r && r.data && r.data.data) || [];
    return items.map(fmt);
  }

  if (scope === 'related' || scope === 'auto') addItems(await doSearch(filterCls || [0], { length: limit, pageType, tags, timeRange }));
  if (scope === 'team' || (scope === 'auto' && !filterCls && (teamId || userTeamIds.length))) {
    for (const tid of (teamId ? [teamId] : userTeamIds)) addItems(await doSearch([5], { scene: 'team', teamId: tid, length: limit, pageType, tags, timeRange }));
  }
  if (scope === 'all' || scope === 'auto') addItems(await doSearch(filterCls || [6], { length: limit, pageType, tags, timeRange }));

  if (!merged.length) return S.fail(asJson, 'network', `未找到 "${query}" 相关文档`, null, 5);
  const rows = merged.slice(0, limit).map((it, i) => ({ rank: i + 1, title: it.title || '(untitled)', type: it.type, author: it.author, url: it.url, updated_at: it.updated_at }));
  return S.emitRows(asJson, { columns: ['rank', 'title', 'type', 'author', 'url', 'updated_at'], rows });
}

module.exports = { run: cmdSearch };
