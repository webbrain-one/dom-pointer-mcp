'use strict';

const S = require('./shared');

async function cmdWorktime(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    let qd = parsed.date ? String(parsed.date) : '';
    if (!qd) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      qd = String(d.getTime());
    }
    const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.JTIME_BASE}/worktime/api/v1/worktime/day?queryDate=${encodeURIComponent(qd)}&searchType=all`, { appId: 'jacp-worktime' });
    const data = (r && r.data) || {};
    const list = data.worktimeList || [];
    if (list.length === 0) {
      const rows = [{ projectName: '(无填报)', taskName: '', hours: '', percent: '', fillProportion: data.fillProportion != null ? data.fillProportion : 0, totalHours: data.totalHours != null ? data.totalHours : 0 }];
      return S.emitRows(asJson, { columns: ['projectName', 'taskName', 'hours', 'percent', 'fillProportion', 'totalHours'], rows });
    }
    const rows = list.map((x) => ({
      projectName: x.projectName || x.projName || '',
      taskName: x.taskName || x.name || '',
      hours: x.hours != null ? x.hours : (x.workHours != null ? x.workHours : ''),
      percent: x.percent != null ? x.percent : (x.percentage != null ? x.percentage : ''),
      fillProportion: data.fillProportion != null ? data.fillProportion : '',
      totalHours: data.totalHours != null ? data.totalHours : '',
    }));
    return S.emitRows(asJson, { columns: ['projectName', 'taskName', 'hours', 'percent', 'fillProportion', 'totalHours'], rows });
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdWorktime };
