'use strict';

const S = require('./shared');

async function cmdInstances(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun instances <app> --group <g>', null, 2);
  if (!parsed.group) return S.fail(asJson, 'args', '缺少 --group。先用 groups 命令获取分组名。', null, 2);
  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${parsed.group}/groupDeployPodPage?pageNum=1&pageSize=100`, { method: 'POST', body: {} });
  if (!result || result.code !== 200 || !result.data || !result.data.list || !result.data.list.length) {
    return S.fail(asJson, 'network', `分组 "${parsed.group}" 无运行实例`, null, 5);
  }
  const rows = result.data.list.map((p) => ({
    podName: p.podName,
    status: p.status || p.phase || '',
    podIP: p.podIP || p.podIp || '',
    image: p.image || '',
    flavor: p.flavor ? `${p.flavor.cpu}C/${p.flavor.memory}G` : '',
    createTime: p.createTime || '',
  }));
  return S.emitRows(asJson, { columns: ['podName', 'status', 'podIP', 'image', 'flavor', 'createTime'], rows });
}

module.exports = { run: cmdInstances };
