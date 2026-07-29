'use strict';

const S = require('./shared');

async function resolveJobName(cookieRef, autoLogin, app, token, fp) {
  const raw = String(token || '').trim();
  if (!raw) throw S.errArgs('缺少 --job（任务名/描述/类名）');
  if (/^\d{6,}$/.test(raw)) return raw;
  const qs = new URLSearchParams({ tenantId: '', appId: app });
  const json = await S.apiWithAuth(cookieRef, autoLogin, `/normalJob/list?${qs.toString()}`, { fp });
  const jobs = Array.isArray(json.data) ? json.data : [];
  const matches = jobs.filter((j) => S.jobMatches(j, raw));
  if (matches.length === 0) throw S.errArgs(`任务 "${raw}" 不在应用 ${app} 的任务列表中`, `可用 jobs 命令查看：iramcli easyjob jobs --app ${app}`);
  if (matches.length > 1) {
    const opts = matches.slice(0, 10).map((j) => `${j.name}(${j.description || ''})`).join('; ');
    throw S.errArgs(`任务 "${raw}" 匹配到多个，请用精确 jobName`, opts);
  }
  return matches[0].name;
}

async function cmdJob(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const app = S.normApp(parsed.app);
    const fp = await S.getFp(cookieRef, autoLogin);
    const jobName = await resolveJobName(cookieRef, autoLogin, app, parsed.job, fp);
    const qs = new URLSearchParams({ jobName, tenantId: '', appId: app });
    const json = await S.apiWithAuth(cookieRef, autoLogin, `/normalJob/detail?${qs.toString()}`, { fp });
    const job = json.job || json;
    const props = job.properties || {};
    const rows = [
      { field: 'name', value: job.name || '' },
      { field: 'description', value: job.description || '' },
      { field: 'cron', value: job.cronExpression || '' },
      { field: 'cronInterval(秒)', value: job.cronInterval || '' },
      { field: 'jobClass', value: job.jobClass || '' },
      { field: 'state', value: job.state || '' },
      { field: 'jobType', value: job.jobType },
      { field: 'triggerGroup', value: job.triggerGroup || '' },
      { field: 'triggerAmount', value: job.triggerAmount },
      { field: 'expired(秒)', value: props.expired ?? '' },
      { field: 'concurrency', value: props.concurrency },
      { field: 'rawParameter', value: job.rawParameter || '' },
    ];
    return S.emitRows(asJson, { columns: ['field', 'value'], rows }, 'vertical');
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdJob, resolveJobName };
