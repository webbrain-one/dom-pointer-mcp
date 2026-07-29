'use strict';

const S = require('./shared');

async function cmdBuild(argv, cfg) {
  const parsed = S.parseArgs(argv, { string: ['index'], boolean: ['json', 'auto-login', 'confirm', 'wait'] });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun build <app> [--index N] [--confirm] [--wait]', null, 2);
  const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };
  const index = parseInt(parsed.index, 10) || 1;

  const system = await S.getSystemName(cookieRef, autoLogin, app);
  const tasksResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/systems/${system}/apps/${app}/tasks?page_size=20&order=create_at%3A-1&page_num=0`);
  const tasks = Array.isArray(tasksResult) ? tasksResult : [];
  if (!tasks.length) return S.fail(asJson, 'network', `应用 "${app}" 没有构建任务`, null, 5);
  if (index - 1 >= tasks.length) return S.fail(asJson, 'args', `序号 ${index} 超出范围，共 ${tasks.length} 个构建任务`, null, 2);
  const task = tasks[index - 1];

  if (!parsed.confirm) {
    const rows = [
      { field: '应用', value: app },
      { field: '构建任务', value: task.name },
      { field: '分支', value: task.code_branch || '(默认)' },
      { field: '构建方式', value: task.build_method || '' },
      { field: '上次状态', value: S.formatBuildStatus(task.latest_status) },
      { field: '上次耗时', value: S.formatDurationMs(task.build_duration) },
      { field: '上次制品', value: task.latest_artifact || '(无)' },
      { field: '操作', value: '⚠️ 添加 --confirm 执行构建' },
    ];
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }

  const buildResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/systems/${system}/apps/${app}/tasks/${task.id}`, {
    method: 'POST',
    body: { gitType: task.git_type || 1, gitValue: task.code_branch || '', javaProfile: task.compile_profile || '', operator: '', packageLink: '', packageCommitId: '' },
  });
  if (buildResult && buildResult.msg) return S.fail(asJson, 'network', `触发构建失败: ${JSON.stringify(buildResult.msg)}`, null, 5);
  const buildId = (buildResult && buildResult.build_id) || '';

  if (!parsed.wait) {
    const rows = [
      { field: '结果', value: '✅ 构建已触发' },
      { field: '应用', value: app },
      { field: '分支', value: task.code_branch || '(默认)' },
      { field: '构建ID', value: buildId },
      { field: '提示', value: '使用 --wait 等待完成，或稍后用 builds 查看状态' },
    ];
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }

  const maxWait = 300000;
  const interval = 10000;
  const startTime = Date.now();
  let finalStatus = 'running';
  let finalTask = task;
  process.stderr.write('构建已触发，轮询等待完成（最多 5 分钟）…\n');
  while (Date.now() - startTime < maxWait) {
    await S.sleep(interval);
    const pollResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/systems/${system}/apps/${app}/tasks?page_size=20&order=create_at%3A-1&page_num=0`);
    const pollTasks = Array.isArray(pollResult) ? pollResult : [];
    const current = pollTasks.find((t) => t.id === task.id);
    if (!current) break;
    finalTask = current;
    finalStatus = current.latest_status || '';
    if (finalStatus === 'succeed' || finalStatus === 'failed' || finalStatus === 'cancelled') break;
  }
  const elapsed = Math.round((Date.now() - startTime) / 1000);
  const rows = [
    { field: '结果', value: S.formatBuildStatus(finalStatus) },
    { field: '应用', value: app },
    { field: '分支', value: finalTask.code_branch || '' },
    { field: '耗时', value: finalTask.build_duration ? S.formatDurationMs(finalTask.build_duration) : `${elapsed}s (等待中)` },
    { field: '构建ID', value: String(finalTask.latest_build_id || buildId) },
  ];
  if (finalStatus === 'succeed' && finalTask.latest_artifact) rows.push({ field: '制品', value: finalTask.latest_artifact });
  if (finalStatus !== 'succeed' && finalStatus !== 'failed' && finalStatus !== 'cancelled') {
    rows.push({ field: '⚠️ 超时', value: `等待 ${elapsed}s 后仍未完成，请稍后用 builds 查看` });
  }
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdBuild };
