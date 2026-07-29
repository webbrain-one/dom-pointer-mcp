'use strict';

const S = require('./shared');

async function cmdInstanceLog(argv, cfg) {
  const parsed = S.parseArgs(argv, { string: ['group', 'keyword', 'lines', 'file', 'ip'], boolean: ['json', 'auto-login', 'reverse', 'ignore-case', 'no-reverse'] });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun instance-log <app> --group <g> [--keyword k] [--lines n]', null, 2);
  if (!parsed.group) return S.fail(asJson, 'args', '缺少 --group。', null, 2);
  const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };
  const group = parsed.group;
  const lines = parseInt(parsed.lines, 10) || 100;
  const reverse = parsed['no-reverse'] ? false : parsed.reverse !== false;

  let ip = parsed.ip;
  if (!ip) {
    const instances = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/groupDeployPodPage?pageNum=1&pageSize=10`, { method: 'POST', body: {} });
    const pods = (instances && instances.data && instances.data.list) || [];
    if (!pods.length) return S.fail(asJson, 'network', `分组 "${group}" 没有运行中的实例`, null, 5);
    ip = pods[0].podIP || pods[0].podIp || '';
    if (!ip) return S.fail(asJson, 'network', '无法获取实例 IP', null, 5);
  }
  const file = parsed.file || (await S.probeLogFile(cookieRef, autoLogin, app, group, ip));
  const keyword = parsed.keyword || '';
  const regexMatch = keyword.startsWith('/');
  const includedWord = regexMatch ? keyword.slice(1) : keyword;

  const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/logbook/apps/${app}/getSceneLogs`, {
    method: 'POST',
    body: {
      appName: app, excludedWords: [], file, ignoreCase: !!parsed['ignore-case'], includedWord, ip,
      maxLines: lines, offset: '', regexMatch, fileSize: null, reverseScan: reverse, direction: null,
      showPlain: true, scanRange: 1, groupName: group,
    },
  });
  if (result && result.code && result.code !== 200) return S.fail(asJson, 'network', `日志查询失败: ${result.message || ''}`, null, 5);
  const data = (result && result.data) || result;
  const messages = (data && data.messages) || [];
  if (!messages.length) return S.fail(asJson, 'network', `没有找到日志 (ip=${ip}, file=${file})`, null, 5);

  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ip, file, count: messages.length, messages }) + '\n');
    return 0;
  }
  process.stdout.write(messages.map((m) => m.message).join('\n') + '\n');
  return 0;
}

module.exports = { run: cmdInstanceLog };
