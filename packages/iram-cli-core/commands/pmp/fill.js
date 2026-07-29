'use strict';

const S = require('./shared');

// 创建任务 + 设置计划工时 + 提交工时（三步）。默认 --dry-run 预览，加 --confirm 才真正执行。
async function cmdFill(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const content = parsed.content ? String(parsed.content) : '';
    if (!content) throw S.errArgs('缺少 --content 任务名称。');
    const targetDays = Number(parsed.days);
    if (!targetDays || targetDays < 1) throw S.errArgs('--days 需为正整数。');
    if (!parsed.project) throw S.errArgs('缺少 --project 参数。next: iramcli pmp list projects（取 id）。');
    if (!parsed.card) throw S.errArgs('缺少 --card 参数。next: iramcli pmp list spaces → iramcli pmp list cards --space <id>（取 id）。');
    const projectId = String(parsed.project);
    const cardId = Number(parsed.card);

    const startMs = parsed.start ? S.dateStrToMs(parsed.start) : S.thisMondayMs();
    const fillDates = S.collectWorkingDays(startMs, targetDays);
    const endMs = fillDates[fillDates.length - 1];
    const startStr = S.msToDateStr(startMs);
    const endStr = S.msToDateStr(endMs);
    const totalHours = targetDays * 8;

    // 默认预览：无 --confirm 即视为 dry-run
    const preview = !parsed.confirm || parsed['dry-run'];
    if (preview) {
      return S.emitFields(asJson, [
        { field: '_preview', value: '仅预览，未执行（加 --confirm 才提交）' },
        { field: '任务名称', value: content },
        { field: '所属需求', value: `cardId ${cardId}` },
        { field: '项目', value: projectId },
        { field: '日期范围', value: `${startStr} ~ ${endStr}` },
        { field: '工作日数', value: `${targetDays} 天` },
        { field: '计划工时', value: `${totalHours} 小时` },
        { field: '填报日期', value: fillDates.map(S.msToDateStr).join(', ') },
      ]);
    }

    const me = await S.getMe(cookieRef, autoLogin);
    const erp = me.erp || '';
    if (!erp) throw S.errBiz('无法获取当前用户信息，请确认已登录行云。');

    // 查 spaceId（从该卡片已有任务）
    const sp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours/advanced/query`, {
      method: 'POST', appId: 'jacp', body: { cardId, spaceId: 0, sprintId: -1, pageSize: 1, pageNum: 1 },
    });
    const spaceId = (sp && sp.data && sp.data.records && sp.data.records[0] && sp.data.records[0].spaceId) || 0;

    // Step 1: 创建任务
    const createResp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours`, {
      method: 'POST', appId: 'jacp',
      body: { content, erp, startDate: startStr, deadline: endStr, status: 1, cardId, typeCode: 11, plannedHours: totalHours },
    });
    if (!createResp || createResp.code !== 200 || !(createResp.data && createResp.data.id)) {
      throw S.errBiz(`创建任务失败：${(createResp && createResp.message) || '未知错误'}。请确认 --card 和 --project 正确。`);
    }
    const taskId = createResp.data.id;

    // Step 2: 拿 demandId 并 PUT 计划工时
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

    // Step 3: 提交工时到 jtime
    const worktimeBody = fillDates.map((d) => ({ fillDate: d, hours: 8, entityId: String(taskId), entityType: 1, projId: projectId, type: 1 }));
    const fillResp = await S.apiWithAuth(cookieRef, autoLogin, `${S.JTIME_BASE}/worktime/api/v1/operation/fill/worktime/${erp}`, {
      method: 'POST', appId: 'jacp-worktime', body: worktimeBody,
    });
    if (!fillResp || fillResp.code !== 200) {
      throw S.errBiz(`工时填报失败：${(fillResp && fillResp.message) || '未知错误'}。任务已创建(taskId ${taskId})。可删除后重试：iramcli pmp delete --task ${taskId} --confirm`);
    }

    return S.emitFields(asJson, [
      { field: 'status', value: '工时填报成功' },
      { field: 'taskId', value: taskId },
      { field: '任务名称', value: content },
      { field: '日期范围', value: `${startStr} ~ ${endStr}` },
      { field: '填报天数', value: `${targetDays} 天` },
      { field: '总计', value: `${totalHours} 小时` },
    ]);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdFill };
