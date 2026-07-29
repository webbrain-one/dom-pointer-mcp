'use strict';

const S = require('./shared');

// 待审核工作项。注意：该接口需要「关联项目锁定」类参数，
// webcli 原实现仅传 page/size 会返回 400（业务参数缺失）。
// 迁移保留最小实现：传 --project 时带上，未传则透传接口的业务报错供排查。
async function cmdAudit(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const body = {
      currentPage: parsed.page ? Number(parsed.page) : 1,
      pageSize: parsed.size ? Number(parsed.size) : 20,
    };
    if (parsed.project) body.projectId = Number(parsed.project);
    const r = await S.apiWithAuth(cookieRef, autoLogin, `${S.PMP_BASE}/proj/api/v1/workItem/audit/queryWorkItem`, {
      method: 'POST', appId: 'pmp', body,
    });
    if (r && r.code && r.code !== 200) {
      throw S.errBiz(`待审核查询失败（code ${r.code}）：${r.message || ''}。该接口可能需要 --project 关联项目参数。`);
    }
    const data = r && r.data;
    const records = (data && data.records) || (Array.isArray(data) ? data : []);
    const rows = records.map((x) => ({
      id: x.id || x.workItemId || '',
      name: x.name || x.workItemName || '',
      type: x.typeName || x.workItemTypeName || '',
      submitUser: x.submitUser || x.submitter || '',
      submitTime: x.submitTime ? new Date(x.submitTime).toISOString().slice(0, 16).replace('T', ' ') : '',
      project: x.projectName || x.projName || '',
    }));
    return S.emitRows(asJson, { columns: ['id', 'name', 'type', 'submitUser', 'submitTime', 'project'], rows });
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdAudit };
