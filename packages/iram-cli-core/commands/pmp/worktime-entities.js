'use strict';

const S = require('./shared');

// 列出某周「可按天填报的工作项」（jtime fill/entity）。
// 每个工作项给出各工作日是否可填（disableDates 之外）、已用/计划人日。
// 供 percent-fill 选 entityId 用。
async function cmdWorktimeEntities(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const startMs = parsed.start ? S.dateStrToMs(parsed.start) : S.thisMondayMs();
    const days = S.collectWorkingDays(startMs, 5);
    const endMs = days[days.length - 1];
    const dayLabels = days.map((d) => S.msToDateStr(d).slice(5));

    const url = `${S.JTIME_BASE}/worktime/api/v1/worktime/fill/entity?startDate=${startMs}&endDate=${endMs + 86400000}&searchType=all`;
    const r = await S.apiWithAuth(cookieRef, autoLogin, url, { appId: 'jacp-worktime' });
    if (!r || r.code !== 200) throw S.errBiz(`拉取可填工作项失败：${(r && r.message) || '未知错误'}`);

    const rows = [];
    for (const grp of (r.data || [])) {
      const projId = grp.projId || '';
      for (const e of (grp.fillEntityList || [])) {
        if (e.fillAble === false) continue;
        const dis = new Set(e.disableDates || []);
        const able = days.filter((d) => !dis.has(d)).map((d) => S.msToDateStr(d).slice(5));
        rows.push({
          entityId: String(e.entityId),
          projId,
          fillableDays: able.join(',') || '(无)',
          usedDays: e.usedHours != null ? e.usedHours : '',
          planDays: e.planHours != null ? e.planHours : '',
          entityName: e.entityName || '',
        });
      }
    }
    if (!asJson) {
      process.stdout.write(`本周可填日：${dayLabels.join(', ')}\n`);
    }
    return S.emitRows(asJson, { columns: ['entityId', 'projId', 'fillableDays', 'usedDays', 'planDays', 'entityName'], rows });
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdWorktimeEntities };
