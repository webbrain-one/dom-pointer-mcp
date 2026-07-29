'use strict';

const S = require('./shared');
const cmdBuildLog = require('./build-log').run;

async function cmdLog(argv, cfg) {
  const parsed = S.parseArgs(argv, { string: ['type', 'group', 'keyword', 'lines', 'index', 'tail'], boolean: ['json', 'auto-login'] });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const app = parsed._[0];
  if (!app) return S.fail(asJson, 'args', '缺少应用代码。用法：iramcli xingyun log <app> [--type startup|runtime|build]', null, 2);
  const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };
  const type = parsed.type || 'startup';

  try {
    if (type === 'build') {
      // 复用 build-log 逻辑
      const extra = [app];
      if (parsed.index) extra.push('--index', parsed.index);
      if (parsed.tail) extra.push('--tail', parsed.tail);
      if (asJson) extra.push('--json');
      if (autoLogin) extra.push('--auto-login');
      return cmdBuildLog(extra, cfg);
    }
    const group = await S.resolveGroup(cookieRef, autoLogin, app, parsed.group);
    if (type === 'startup') {
      const podResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/groupDeployPodPage?pageNum=1&pageSize=10`, { method: 'POST', body: {} });
      const pods = (podResult && podResult.data && podResult.data.list) || [];
      const pod = pods.find((p) => p.status === 'Running') || pods[0];
      if (!pod) return S.fail(asJson, 'network', `分组 "${group}" 无运行实例`, null, 5);
      const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/pod/${pod.podName}/log`);
      if (!result || result.code !== 200 || !result.data || !result.data.log) {
        return S.fail(asJson, 'network', `Pod "${pod.podName}" 无启动日志`, null, 5);
      }
      if (asJson) process.stdout.write(JSON.stringify({ ok: true, pod: pod.podName, log: result.data.log }) + '\n');
      else process.stdout.write(result.data.log + '\n');
      return 0;
    }
    if (type === 'runtime') {
      const instances = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/groups/${group}/groupDeployPodPage?pageNum=1&pageSize=10`, { method: 'POST', body: {} });
      const pods = (instances && instances.data && instances.data.list) || [];
      if (!pods.length) return S.fail(asJson, 'network', `分组 "${group}" 没有运行中的实例`, null, 5);
      const ip = pods[0].podIP || '';
      if (!ip) return S.fail(asJson, 'network', '无法获取实例 IP', null, 5);
      const file = await S.probeLogFile(cookieRef, autoLogin, app, group, ip);
      const keyword = parsed.keyword || '';
      const lines = parseInt(parsed.lines, 10) || 100;
      const result = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/logbook/apps/${app}/getSceneLogs`, {
        method: 'POST',
        body: {
          appName: app, file, ip, groupName: group, maxLines: lines, reverseScan: true, showPlain: true, scanRange: 1,
          excludedWords: [], includedWord: keyword.startsWith('/') ? keyword.slice(1) : keyword,
          regexMatch: keyword.startsWith('/'), ignoreCase: false, offset: '', fileSize: null, direction: null,
        },
      });
      const messages = (result && result.data && result.data.messages) || [];
      if (!messages.length) return S.fail(asJson, 'network', `没有找到日志 (ip=${ip}, file=${file})`, null, 5);
      if (asJson) process.stdout.write(JSON.stringify({ ok: true, ip, file, messages }) + '\n');
      else process.stdout.write(messages.map((m) => m.message).join('\n') + '\n');
      return 0;
    }
    return S.fail(asJson, 'args', `未知日志类型 "${type}"，支持: startup, runtime, build`, null, 2);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdLog };
