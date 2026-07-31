'use strict';

const S = require('./shared');

// 查当前用户的计划负载（jtask hr/workload）。
// 概览：应排人日 / 已排人日 / 负载率；明细：各工作日已排人日与负载百分比（>100% 为超载）。
// 用法：iramcli pmp load [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--weeks N]
async function cmdLoad(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const startMs = parsed.start ? S.dateStrToMs(parsed.start) : S.thisMondayMs();
    let endMs;
    if (parsed.end) {
      endMs = S.dateStrToMs(parsed.end);
    } else {
      const weeks = parsed.weeks ? Number(parsed.weeks) : 2;
      if (!(weeks >= 1)) throw S.errArgs('--weeks 需为正整数。');
      endMs = startMs + (weeks * 7 - 1) * 86400000;
    }
    if (endMs < startMs) throw S.errArgs('--end 不能早于 --start。');

    const user = await S.getMeUser(cookieRef, autoLogin);
    if (!user.erp) throw S.errBiz('无法获取当前用户信息，请确认已登录行云。');

    const body = {
      positionList: [], userList: [user], orderEnum: 'WORKLOAD_ASC',
      orgId: user.orgId, startDate: startMs, endDate: endMs,
    };
    const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.JTASK_BASE}/jacp/api/v1/hr/workload`, {
      method: 'POST', appId: 'jacp', body,
    });
    if (!r || r.code !== 200) throw S.errBiz(`查询计划负载失败：${(r && r.message) || '未知错误'}`);

    const data = r.data || {};
    const wl = (data.workloadList || [])[0] || {};
    const stage = wl.stageWorkload || {};

    if (asJson) {
      const daily = (wl.dailyWorkloadList || []).map((x) => ({
        date: S.msToDateStr(x.date),
        plannedDays: x.totalPerDay != null ? x.totalPerDay : 0,
        workloadPercent: x.workload != null ? x.workload : 0,
        workDay: !!x.workDay,
      }));
      process.stdout.write(JSON.stringify({
        ok: true,
        erp: user.erp,
        range: `${S.msToDateStr(startMs)} ~ ${S.msToDateStr(endMs)}`,
        shouldPlanDays: data.shouldPlanDays != null ? data.shouldPlanDays : '',
        plannedDays: stage.plannedDays != null ? stage.plannedDays : '',
        workloadPercent: stage.workload != null ? stage.workload : '',
        unPlanTaskCount: wl.unPlanTaskCount != null ? wl.unPlanTaskCount : '',
        daily,
      }) + '\n');
      return 0;
    }

    process.stdout.write(`计划负载：${user.name}（${user.erp}）  ${S.msToDateStr(startMs)} ~ ${S.msToDateStr(endMs)}\n`);
    process.stdout.write(`应排 ${data.shouldPlanDays} 人日 / 已排 ${stage.plannedDays} 人日 / 负载率 ${stage.workload}%  未排任务 ${wl.unPlanTaskCount}\n`);
    const rows = (wl.dailyWorkloadList || [])
      .filter((x) => x.workDay)
      .map((x) => ({
        date: S.msToDateStr(x.date),
        plannedDays: x.totalPerDay != null ? x.totalPerDay : 0,
        workloadPercent: (x.workload != null ? x.workload : 0) + '%',
        flag: (x.workload || 0) > 100 ? '超载' : (x.workload || 0) === 0 ? '空闲' : '',
      }));
    return S.emitRows(asJson, { columns: ['date', 'plannedDays', 'workloadPercent', 'flag'], rows });
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdLoad };
