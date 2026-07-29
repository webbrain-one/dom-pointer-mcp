'use strict';

const S = require('./shared');

// 拉取分组配置文件树，返回叶子节点（真实配置文件）数组
async function fetchConfigFiles(cookieRef, autoLogin, app, group) {
  const result = await S.apiWithAuth(
    cookieRef,
    autoLogin,
    `/jdos/api/apps/${app}/groups/${group}/config/files`
  );
  if (!result || result.code !== 200 || !Array.isArray(result.data)) {
    const e = new Error(`获取应用 "${app}" 分组 "${group}" 的配置文件失败`);
    e.errorType = 'network';
    throw e;
  }
  return result.data
    .filter((n) => n.configFile && n.configFile.uuid)
    .map((n) => n.configFile);
}

async function cmdConfigList(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, ['app']);
  const app = parsed.app || parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun config-list --app <app> [--group <g>]', null, 2);
  const group = await S.resolveGroup(cookieRef, autoLogin, app, parsed.group);
  const files = await fetchConfigFiles(cookieRef, autoLogin, app, group);
  const rows = files.map((f) => ({
    path: f.filePath || '',
    uuid: f.uuid,
    operator: f.operator || '',
    updateTime: f.createTime || '',
    changed: f.fileChanged ? '是' : '',
  }));
  return S.emitRows(asJson, { columns: ['path', 'uuid', 'operator', 'updateTime', 'changed'], rows });
}

module.exports = { run: cmdConfigList, fetchConfigFiles };
