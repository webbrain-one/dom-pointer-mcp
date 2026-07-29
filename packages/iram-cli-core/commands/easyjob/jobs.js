'use strict';

const S = require('./shared');

async function cmdJobs(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const app = S.normApp(parsed.app);
    const fp = await S.getFp(cookieRef, autoLogin);
    const qs = new URLSearchParams({ tenantId: '', appId: app });
    const json = await S.apiWithAuth(cookieRef, autoLogin, `/normalJob/list?${qs.toString()}`, { fp });
    let jobs = Array.isArray(json.data) ? json.data : [];
    const keyword = parsed._[0];
    if (keyword) jobs = jobs.filter((j) => S.jobMatches(j, keyword));
    const rows = jobs.map((j) => {
      const cls = String(j.jobClass || '');
      return {
        name: j.name,
        description: j.description || '',
        cron: j.cronExpression || '',
        jobClass: cls.includes('.') ? cls.split('.').pop() : cls,
        state: j.state || '',
      };
    });
    return S.emitRows(asJson, { columns: ['name', 'description', 'cron', 'jobClass', 'state'], rows }, 'horizontal');
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdJobs };
