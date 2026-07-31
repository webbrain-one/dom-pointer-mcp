'use strict';

const S = require('./shared');

async function cmdList(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const scope = String(parsed._[0] || '').toLowerCase();
  if (!scope) return S.failFromErr(asJson, S.errArgs('缺少查询对象。用法：iramcli pmp list <spaces|projects|cards|tasks|sprints|members>'));
  const currentPage = parsed.page ? Number(parsed.page) : 1;
  const pageSize = parsed.size ? Number(parsed.size) : 20;

  try {
    if (scope === 'spaces') {
      const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/spaces/query`, {
        method: 'POST', appId: 'jacp', body: { currentPage, pageSize },
      });
      const data = r && r.data;
      const records = (data && data.records) || (Array.isArray(data) ? data : []);
      const rows = records.map((x) => ({ id: x.id, name: x.name, key: x.spaceKey || x.key, memberCount: x.memberCount, totalCardCount: x.totalCardCount }));
      return S.emitRows(asJson, { columns: ['id', 'name', 'key', 'memberCount', 'totalCardCount'], rows });
    }

    if (scope === 'projects') {
      const statusMap = { '立项中': 0, '进行中': 1, '结项中': 2, '暂停': 3 };
      let statusArray = [0, 1, 2, 3];
      if (parsed.status) {
        statusArray = String(parsed.status).split(',').map((s) => statusMap[s.trim()]).filter((n) => n !== undefined);
        if (!statusArray.length) statusArray = [0, 1, 2, 3];
      }
      const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.PMP_BASE}/proj/api/v1/project/query`, {
        method: 'POST', appId: 'pmp',
        body: { isJoin: 3, nameLike: parsed.keyword ? String(parsed.keyword) : '', currentPage, pageSize, statusArray },
      });
      const records = (r && r.data && r.data.records) || [];
      const rows = records.map((x) => ({ id: x.id, number: x.number, name: x.name, status: x.statusName, level: x.levelName, type: x.projTypeName, pm: x.pmErpName, dept: x.deptCodeName }));
      return S.emitRows(asJson, { columns: ['id', 'number', 'name', 'status', 'level', 'type', 'pm', 'dept'], rows });
    }

    if (scope === 'cards') {
      if (!parsed.space) throw S.errArgs('查工作项需要 --space 参数。next: iramcli pmp list spaces');
      // --mine 用当前用户 erp 过滤；--owner <erp> 指定他人
      let owner = parsed.owner ? String(parsed.owner) : '';
      if (parsed.mine) {
        const me = await S.getMe(cookieRef, autoLogin);
        if (!me.erp) throw S.errBiz('无法获取当前用户 erp，请确认已登录行云。');
        owner = me.erp;
      }
      const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/queryConditionCard`, {
        method: 'POST', appId: 'jacp',
        body: {
          spaceId: Number(parsed.space),
          // 默认只列进行中阶段；--all-stages 列全部（含已上线/已关闭）
          stageIds: parsed['all-stages'] ? [] : ['10', '20', '30', '50', '70', '80', '90', '110', '130', '170'],
          owner, followers: [], processorList: [], cardTypeList: [],
          keyword: parsed.keyword ? String(parsed.keyword) : '',
          orderField: 'index', orderType: 'asc', currentPage, pageSize,
        },
      });
      const data = r && r.data;
      const records = (data && data.records) || (Array.isArray(data) ? data : []);
      const rows = records.map((x) => ({
        id: x.id, name: x.name || x.cardName,
        type: (x.workitemType && x.workitemType.name) || '',
        status: x.cardStatusName || x.mergeStageName || '',
        owner: (x.receiver && x.receiver.name) || '',
        sprint: (x.spaceSprint && x.spaceSprint.name) || '',
        deadline: x.deadline ? S.msToDateStr(Number(x.deadline)) : '',
        expectRelease: x.expectedReleaseDate ? S.msToDateStr(Number(x.expectedReleaseDate)) : '',
        code: x.cardCode || '',
      }));
      return S.emitRows(asJson, { columns: ['id', 'name', 'type', 'status', 'owner', 'sprint', 'deadline', 'expectRelease', 'code'], rows });
    }

    if (scope === 'tasks') {
      if (!parsed.card) throw S.errArgs('查任务需要 --card 参数。next: iramcli pmp list cards --space <id>');
      const spaceId = parsed.space ? Number(parsed.space) : 0;
      const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours/advanced/query`, {
        method: 'POST', appId: 'jacp',
        body: { cardId: Number(parsed.card), spaceId, sprintId: -1, pageSize, pageNum: currentPage },
      });
      const records = (r && r.data && r.data.records) || [];
      if (records.length === 0 && !parsed.space) {
        throw S.errArgs('未查到任务，可能需要指定 --space。next: iramcli pmp list spaces；再 iramcli pmp list tasks --card ' + parsed.card + ' --space <spaceId>');
      }
      const statusName = (s) => (s === 1 ? '未开始' : s === 2 ? '进行中' : s === 3 ? '已完成' : s);
      const rows = records.map((x) => ({ id: x.id, content: x.content, erp: x.erp, name: x.name, status: statusName(x.status), plannedHours: x.plannedHours, code: x.code }));
      return S.emitRows(asJson, { columns: ['id', 'content', 'erp', 'name', 'status', 'plannedHours', 'code'], rows });
    }

    if (scope === 'sprints') {
      if (!parsed.space) throw S.errArgs('查迭代需要 --space 参数。next: iramcli pmp list spaces');
      const sid = encodeURIComponent(String(parsed.space));
      const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/spaces/sprints?spaceId=${sid}`, { appId: 'jacp' });
      const data = r && r.data;
      const arr = Array.isArray(data) ? data : (data && data.records) || [];
      const rows = arr.map((x) => ({
        id: x.id || x.sprintId || '',
        name: x.name || x.sprintName || '',
        status: x.status || x.statusName || '',
        startDate: x.startDate ? S.msToDateStr(Number(x.startDate)) : '',
        endDate: x.endDate ? S.msToDateStr(Number(x.endDate)) : '',
      }));
      return S.emitRows(asJson, { columns: ['id', 'name', 'status', 'startDate', 'endDate'], rows });
    }

    if (scope === 'members' || scope === 'me') {
      const me = await S.getMe(cookieRef, autoLogin);
      const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/user/info`, { appId: 'jacp' });
      const d = (r && r.data) || {};
      const rows = [{ erp: me.erp, name: me.name, org: d.orgName || (d.org && d.org.fullName) || '' }];
      return S.emitRows(asJson, { columns: ['erp', 'name', 'org'], rows });
    }

    throw S.errArgs(`未知查询对象："${scope}"。可选：spaces, projects, cards, tasks, sprints, members`);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdList };
