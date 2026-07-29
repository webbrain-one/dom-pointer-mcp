'use strict';

const S = require('./shared');

// 给某人派任务：创建任务 + 设置计划工时（不提交工时，由对方自己填）。默认预览，加 --confirm 执行。
async function cmdAssign(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const content = parsed.content ? String(parsed.content) : '';
    if (!content) throw S.errArgs('缺少 --content 任务内容。');
    if (!parsed.erp) throw S.errArgs('缺少 --erp 处理人。');
    const targetDays = Number(parsed.days);
    if (!targetDays || targetDays < 1) throw S.errArgs('--days 需为正整数。');
    if (!parsed.project) throw S.errArgs('缺少 --project 参数。next: iramcli pmp list projects。');
    if (!parsed.card) throw S.errArgs('缺少 --card 参数。next: iramcli pmp list cards --space <id>。');
    const cardId = Number(parsed.card);
    const erp = String(parsed.erp);
    const projectId = String(parsed.project);

    const startMs = parsed.start ? S.dateStrToMs(parsed.start) : S.thisMondayMs();
    const fillDates = S.collectWorkingDays(startMs, targetDays);
    const endMs = fillDates[fillDates.length - 1];
    const startStr = S.msToDateStr(startMs);
    const endStr = S.msToDateStr(endMs);
    const totalHours = targetDays * 8;

    const preview = !parsed.confirm || parsed['dry-run'];
    if (preview) {
      return S.emitFields(asJson, [
        { field: '_preview', value: '仅预览，未执行（加 --confirm 才派发）' },
        { field: '任务内容', value: content },
        { field: '处理人', value: erp },
        { field: '所属需求', value: `cardId ${cardId}` },
        { field: '日期范围', value: `${startStr} ~ ${endStr}` },
        { field: '工作日数', value: `${targetDays} 天` },
        { field: '计划工时', value: `${totalHours} 小时` },
      ]);
    }

    // Step 1: 创建任务
    const createResp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours`, {
      method: 'POST', appId: 'jacp',
      body: { content, erp, startDate: startStr, deadline: endStr, status: 1, cardId, typeCode: 11, plannedHours: totalHours },
    });
    if (!createResp || createResp.code !== 200 || !(createResp.data && createResp.data.id)) {
      throw S.errBiz(`创建任务失败：${(createResp && createResp.message) || '未知错误'}。请确认 --card 和 --erp 正确。`);
    }
    const taskId = createResp.data.id;

    // Step 2: 查 spaceId + demandId，PUT 计划工时
    const sp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours/advanced/query`, {
      method: 'POST', appId: 'jacp', body: { cardId, spaceId: 0, sprintId: -1, pageSize: 1, pageNum: 1 },
    });
    const spaceId = (sp && sp.data && sp.data.records && sp.data.records[0] && sp.data.records[0].spaceId) || 0;
    const tq = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours/advanced/query`, {
      method: 'POST', appId: 'jacp', body: { cardId, spaceId, sprintId: -1, erp, pageSize: 50, pageNum: 1 },
    });
    const taskRec = (tq && tq.data && tq.data.records || []).find((r) => r.id === taskId);
    const demandId = (taskRec && taskRec.demandId) || 0;
    if (demandId) {
      await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/demand/${demandId}/task/${taskId}`, {
        method: 'PUT', appId: 'jacp',
        body: {
          id: taskId, demandId, cardId, content, erp,
          startDate: startMs, deadline: endMs + 86399000,
          plannedDays: targetDays, plannedHours: totalHours,
          status: 1, typeCode: 11, spaceId: spaceId || 0, projectId,
        },
      });
    }

    return S.emitFields(asJson, [
      { field: 'status', value: '任务已派发' },
      { field: 'taskId', value: taskId },
      { field: '任务内容', value: content },
      { field: '处理人', value: erp },
      { field: '日期范围', value: `${startStr} ~ ${endStr}` },
      { field: '计划天数', value: `${targetDays} 天` },
      { field: '计划工时', value: `${totalHours} 小时` },
    ]);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdAssign };
