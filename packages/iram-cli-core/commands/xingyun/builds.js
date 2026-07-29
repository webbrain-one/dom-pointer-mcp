'use strict';

const S = require('./shared');

async function cmdBuilds(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun builds <app>', null, 2);
  const limit = parseInt(parsed.limit, 10) || 10;
  const system = await S.getSystemName(cookieRef, autoLogin, app);
  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/systems/${system}/apps/${app}/tasks?page_size=${limit}&order=create_at%3A-1&page_num=0`);
  const tasks = Array.isArray(result) ? result : [];
  if (!tasks.length) return S.fail(asJson, 'network', `应用 "${app}" 没有构建记录`, null, 5);
  const rows = tasks.map((t, i) => ({
    index: i + 1,
    branch: t.code_branch || '',
    status: S.formatBuildStatus(t.latest_status),
    duration: S.formatDurationMs(t.build_duration),
    artifact: t.latest_artifact || '',
    commitMsg: (t.code_commit_msg || '').trim().split('\n')[0],
    builder: t.builder_name || t.builder || '',
    buildTime: t.build_time || '',
  }));
  return S.emitRows(asJson, { columns: ['index', 'branch', 'status', 'duration', 'artifact', 'commitMsg', 'builder', 'buildTime'], rows });
}

module.exports = { run: cmdBuilds };
