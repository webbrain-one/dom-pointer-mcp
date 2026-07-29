'use strict';

const S = require('./shared');

async function cmdLog(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const app = S.normApp(parsed.app);
    const taskLogId = String(parsed['task-log'] || '').trim();
    if (!taskLogId) return S.fail(asJson, 'args', '缺少 --task-log（执行记录 taskId，从 history 命令获取）', null, 2);
    const fp = await S.getFp(cookieRef, autoLogin);
    const qs = new URLSearchParams({ taskLogId, tenantId: '', appId: app });
    const json = await S.apiWithAuth(cookieRef, autoLogin, `/taskLog/detail?${qs.toString()}`, { fp });
    const t = json.taskLog || json;
    const props = t.properties || {};
    const rows = [
      { field: 'taskId', value: t.taskId || '' },
      { field: 'jobName', value: t.jobName || '' },
      { field: 'description', value: props.description || '' },
      { field: 'status', value: S.formatTaskStatus(t.status) },
      { field: 'acceptor(执行IP)', value: t.acceptor || '' },
      { field: 'group', value: t.groupDescr || t.group || '' },
      { field: 'jobClass', value: t.jobClass || '' },
      { field: 'fireId', value: t.fireId || '' },
      { field: 'params', value: t.params || '' },
      { field: 'progress', value: t.progress },
      { field: 'sub/subFin/subSucc', value: `${t.sub}/${t.subFin}/${t.subSucc}` },
      { field: 'msg', value: t.msg || '' },
    ];
    return S.emitRows(asJson, { columns: ['field', 'value'], rows }, 'vertical');
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdLog };
