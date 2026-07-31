'use strict';

const S = require('./shared');

// 对已有工作项按天填报百分比（jtime percent 接口）。
// 默认预览，加 --confirm 才提交。projId 未给时自动从 fill/entity 匹配。
// 用法：iramcli pmp percent-fill --entity <entityId> --date YYYY-MM-DD [--percent 1] [--project <projId>] [--confirm]
async function cmdPercentFill(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const entityId = parsed.entity ? String(parsed.entity) : '';
    if (!entityId) throw S.errArgs('缺少 --entity <entityId>。next: iramcli pmp worktime-entities（取 entityId）。');
    if (!parsed.date) throw S.errArgs('缺少 --date YYYY-MM-DD。');
    const fillDate = S.dateStrToMs(parsed.date);
    const dateStr = S.msToDateStr(fillDate);

    let percent = parsed.percent != null && parsed.percent !== '' ? Number(parsed.percent) : 1;
    if (!(percent > 0 && percent <= 1)) throw S.errArgs('--percent 需为 0~1 之间（默认 1=当天 100%）。');

    let projId = parsed.project ? String(parsed.project) : '';
    let entityName = '';
    // 未给 projId：从 fill/entity 匹配该 entity 所在项目，并校验该日期可填
    if (!projId) {
      const weekStart = S.thisMondayMs();
      const url = `${S.JTIME_BASE}/worktime/api/v1/worktime/fill/entity?startDate=${weekStart}&endDate=${weekStart + 6 * 86400000}&searchType=all`;
      const r = await S.apiWithAuth(cookieRef, autoLogin, url, { appId: 'jacp-worktime' });
      for (const grp of ((r && r.data) || [])) {
        for (const e of (grp.fillEntityList || [])) {
          if (String(e.entityId) === entityId) {
            projId = grp.projId || '';
            entityName = e.entityName || '';
            if ((e.disableDates || []).includes(fillDate)) {
              throw S.errBiz(`工作项 ${entityId}（${entityName}）在 ${dateStr} 不可填（disableDates）。`);
            }
          }
        }
      }
      if (!projId) throw S.errBiz(`未在本周可填工作项中找到 entityId ${entityId}。请用 --project 显式指定 projId，或检查 entityId。`);
    }

    const preview = !parsed.confirm || parsed['dry-run'];
    if (preview) {
      return S.emitFields(asJson, [
        { field: '_preview', value: '仅预览，未执行（加 --confirm 才提交）' },
        { field: 'entityId', value: entityId },
        { field: '工作项', value: entityName || '(未知)' },
        { field: 'projId', value: projId },
        { field: '日期', value: dateStr },
        { field: 'percent', value: `${percent}（${Math.round(percent * 100)}%）` },
      ]);
    }

    const body = [{
      disabled: false, entityId, fillDate, hours: '', percent,
      baseHours: 0, focus: false, id: 0, rejected: false, status: 10,
      showKeyboard: false, projId, type: 1,
    }];
    const resp = await S.apiWithAuth(cookieRef, autoLogin, `${S.JTIME_BASE}/worktime/api/v1/percent`, {
      method: 'POST', appId: 'jacp-worktime', body,
    });
    if (!resp || resp.code !== 200) {
      throw S.errBiz(`填报失败：code ${resp && resp.code}${resp && resp.message ? '，' + resp.message : ''}。（code 304 通常为登录态失效或该日不可填）`);
    }
    const out = (resp.data && resp.data[0]) || {};
    return S.emitFields(asJson, [
      { field: 'status', value: '填报成功' },
      { field: 'entityId', value: entityId },
      { field: '工作项', value: entityName || '' },
      { field: '日期', value: dateStr },
      { field: 'hours', value: out.hours != null ? out.hours : '' },
      { field: 'percent', value: out.percent != null ? out.percent : percent },
    ]);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdPercentFill };
