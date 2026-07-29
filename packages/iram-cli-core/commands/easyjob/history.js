'use strict';

const S = require('./shared');
const { resolveJobName } = require('./job');

async function cmdHistory(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const app = S.normApp(parsed.app);
    const fp = await S.getFp(cookieRef, autoLogin);
    const jobName = await resolveJobName(cookieRef, autoLogin, app, parsed.job, fp);
    const qs = new URLSearchParams({ jobName, tenantId: '', appId: app });
    const json = await S.apiWithAuth(cookieRef, autoLogin, `/normalJob/detail/taskLogs?${qs.toString()}`, { fp });
    let logs = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];
    const limit = parseInt(parsed.limit, 10);
    if (Number.isFinite(limit) && limit > 0) logs = logs.slice(0, limit);
    const rows = logs.map((t) => {
      const cls = String(t.jobClass || '');
      return {
        taskId: t.taskId,
        status: S.formatTaskStatus(t.status),
        acceptor: t.acceptor || '',
        progress: t.progress,
        group: t.groupDescr || t.group || '',
        jobClass: cls.includes('.') ? cls.split('.').pop() : cls,
        msg: (t.msg || '').slice(0, 60),
      };
    });
    return S.emitRows(asJson, { columns: ['taskId', 'status', 'acceptor', 'progress', 'group', 'jobClass', 'msg'], rows }, 'horizontal');
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdHistory };
