'use strict';

const S = require('./shared');

async function cmdBranches(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun branches <app>', null, 2);
  const system = await S.getSystemName(cookieRef, autoLogin, app);
  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/builder/systems/${system}/apps/${app}/code_branches?task_type=app`);
  const branches = Array.isArray(result) ? result : [];
  if (!branches.length) return S.fail(asJson, 'network', `应用 "${app}" 没有代码分支`, null, 5);
  return S.emitRows(asJson, { columns: ['branch'], rows: branches.map((b) => ({ branch: b })) });
}

module.exports = { run: cmdBranches };
