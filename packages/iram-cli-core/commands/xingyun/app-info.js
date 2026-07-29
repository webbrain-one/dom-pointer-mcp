'use strict';

const S = require('./shared');

async function cmdAppInfo(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun app-info <app>', null, 2);
  const info = await S.getAppInfo(cookieRef, autoLogin, app);
  const rows = [
    { field: '应用名', value: info.nickname || info.appName },
    { field: '应用代码', value: info.appName },
    { field: '所属系统', value: info.systemName },
    { field: '类型', value: info.appType || info.type || '' },
    { field: '负责人', value: `${info.appOwnerName || ''}(${info.appOwner || ''})` },
    { field: '语言', value: info.appLanguage || '' },
    { field: '部署类型', value: info.deployType || '' },
    { field: '创建时间', value: info.createTime || '' },
    { field: '描述', value: info.desc || '' },
    { field: 'URL', value: `http://xingyun.jd.com/jdosCD/ls/app/${info.appName}` },
  ];
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdAppInfo };
