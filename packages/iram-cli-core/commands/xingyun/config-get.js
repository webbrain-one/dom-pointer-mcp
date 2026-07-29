'use strict';

const S = require('./shared');
const { fetchConfigFiles } = require('./config-list');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function cmdConfigGet(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, ['app', 'file']);
  const app = parsed.app || parsed._[0];
  const fileArg = parsed.file || parsed._[1];
  if (!app || !fileArg) {
    return S.fail(asJson, 'args', '用法：iramcli xingyun config-get --app <app> --file <路径或uuid> [--group <g>]', null, 2);
  }
  const group = await S.resolveGroup(cookieRef, autoLogin, app, parsed.group);

  let uuid = fileArg;
  if (!UUID_RE.test(fileArg)) {
    const files = await fetchConfigFiles(cookieRef, autoLogin, app, group);
    const match = files.find((f) => f.filePath === fileArg)
      || files.find((f) => f.filePath && f.filePath.endsWith(fileArg));
    if (!match) {
      const hint = files.map((f) => f.filePath).join('\n  ');
      return S.fail(asJson, 'args', `未找到配置文件 "${fileArg}"。可用文件：\n  ${hint}`, null, 2);
    }
    uuid = match.uuid;
  }

  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/config/file/${uuid}`);
  if (!result || result.code !== 200 || !result.data) {
    return S.fail(asJson, 'network', `获取配置文件内容失败（uuid=${uuid}）`, null, 5);
  }
  const d = result.data;
  if (asJson) {
    process.stdout.write(JSON.stringify({
      ok: true,
      filePath: d.filePath,
      uuid: d.uuid,
      operator: d.operator,
      updateTime: d.createTime,
      content: d.fileContent || '',
    }) + '\n');
    return 0;
  }
  process.stdout.write(`# ${d.filePath}  (operator: ${d.operator || '-'}, ${d.createTime || '-'})\n\n`);
  process.stdout.write((d.fileContent || '') + '\n');
  return 0;
}

module.exports = { run: cmdConfigGet };
