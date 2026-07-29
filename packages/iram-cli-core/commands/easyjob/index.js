'use strict';

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const S = require('./shared');
const { run: runApps } = require('./apps');
const { run: runJobs } = require('./jobs');
const { run: runJob } = require('./job');
const { run: runHistory } = require('./history');
const { run: runLog } = require('./log');

async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = config.loadConfig();
  if (!cfg.browserPath) return S.fail(asJson, 'args', '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath。', null, 2);
  process.stderr.write('正在打开浏览器登录 EasyJob（schedule.jd.com），登录后自动抓取 cookie（超时 120s）…\n');
  try {
    await S.auth.login({ domain: S.EASYJOB_DOMAIN, loginUrl: S.EASYJOB_LOGIN_URL, requiredCookie: S.REQUIRED_COOKIE, allCookies: true });
  } catch (e) {
    return S.fail(asJson, 'auth', '登录失败：' + e.message, null, 3);
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.EASYJOB_DOMAIN }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存（域 ${S.EASYJOB_DOMAIN}）\n`);
  return 0;
}

async function cmdAuthStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  config.loadConfig();
  const st = S.auth.getStatus(S.EASYJOB_DOMAIN);
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st }) + '\n');
    return 0;
  }
  if (st.hasCookie) {
    process.stdout.write(`EasyJob（${S.EASYJOB_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  } else {
    process.stdout.write(`EasyJob（${S.EASYJOB_DOMAIN}）：未登录。运行 iramcli easyjob login 登录（独立会话，不复用行云 SSO）。\n`);
  }
  return 0;
}

const CMDS = {
  apps: runApps,
  jobs: runJobs,
  job: runJob,
  history: runHistory,
  log: runLog,
};

function printHelp() {
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli easyjob —— 泰山 EasyJob 定时任务（schedule.jd.com，只读查询）',
      commands: [
        { usage: 'login', desc: '打开浏览器登录 schedule.jd.com 并抓取 cookie（独立会话，不复用行云/DUCC SSO）' },
        { usage: 'auth-status', desc: '查看登录态' },
        { usage: 'apps [keyword]', desc: '我有权限的应用列表（可按 appId 关键词过滤）' },
        { usage: 'jobs --app <appId> [keyword]', desc: '某应用的定时任务列表（keyword 匹配名/描述/类名）' },
        { usage: 'job --app <appId> --job <j>', desc: '任务详情（--job 支持 jobName/描述/类短名）' },
        { usage: 'history --app <appId> --job <j> [--limit N]', desc: '任务历史执行记录' },
        { usage: 'log --app <appId> --task-log <taskId>', desc: '单次执行详情（taskId 从 history 取）' },
      ],
      examples: [
        'iramcli easyjob apps',
        'iramcli easyjob jobs --app ccs_quality',
        'iramcli easyjob history --app ccs_quality --job 个微消息离线质检 --limit 20',
        'iramcli easyjob log --app ccs_quality --task-log 1380965138241456913 --json',
      ],
    })
  );
}

async function run(argv) {
  config.loadConfig();
  const action = argv[0];
  const rest = argv.slice(1);
  if (action === 'login') return cmdLogin(rest);
  if (action === 'auth-status') return cmdAuthStatus(rest);
  const handler = CMDS[action];
  if (handler) {
    const asJson = rest.includes('--json');
    try {
      return await handler(rest);
    } catch (e) {
      return S.failFromErr(asJson, e);
    }
  }
  printHelp();
  return action ? 2 : 0;
}

const meta = {
  desc: '泰山 EasyJob 定时任务只读查询',
  core: ['apps', 'jobs', 'history'],
  actions: ['apps', 'jobs', 'job', 'history', 'log'],
};

module.exports = { run, meta };
