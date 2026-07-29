'use strict';

const S = require('./shared');
const { fs, path } = S;

async function cmdBuildLog(argv, cfg) {
  const parsed = S.parseArgs(argv, { string: ['index', 'tail', 'output'], boolean: ['json', 'auto-login'] });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun build-log <app> [--index N] [--tail N] [--output path]', null, 2);
  const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };
  const index = parseInt(parsed.index, 10) || 1;
  const tail = parseInt(parsed.tail, 10) || 0;

  const system = await S.getSystemName(cookieRef, autoLogin, app);
  const tasksResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/systems/${system}/apps/${app}/tasks?page_size=20&order=create_at%3A-1&page_num=0`);
  const tasks = Array.isArray(tasksResult) ? tasksResult : [];
  if (!tasks.length) return S.fail(asJson, 'network', `应用 "${app}" 没有构建记录`, null, 5);
  if (index - 1 >= tasks.length) return S.fail(asJson, 'args', `序号 ${index} 超出范围，共 ${tasks.length} 个构建任务`, null, 2);
  const task = tasks[index - 1];
  const buildId = task.latest_bamboo_build_id;
  if (!buildId) return S.fail(asJson, 'network', `构建任务 "${task.name}" 没有构建记录`, null, 5);

  const logUrlData = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/builds/${buildId}/log_url?build_type=normal`);
  const logUrl = logUrlData && logUrlData.log_url;
  if (!logUrl) return S.fail(asJson, 'network', '无法获取构建日志 URL', null, 5);
  const r = await fetch(logUrl);
  if (!r.ok) return S.fail(asJson, 'network', `获取构建日志失败: HTTP ${r.status}`, null, 5);
  let logText = await r.text();
  if (tail > 0) logText = logText.split('\n').slice(-tail).join('\n');

  if (parsed.output) {
    const outPath = path.resolve(parsed.output);
    fs.writeFileSync(outPath, logText, 'utf8');
    if (asJson) process.stdout.write(JSON.stringify({ ok: true, output: outPath }) + '\n');
    else process.stdout.write(`✅ 日志已保存到 ${outPath}\n`);
    return 0;
  }
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, log: logText }) + '\n');
    return 0;
  }
  process.stdout.write(logText + '\n');
  return 0;
}

module.exports = { run: cmdBuildLog };
