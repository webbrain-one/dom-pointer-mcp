'use strict';

// iramcli auth —— MyDB 登录态管理（login / status）

const S = require('./shared');
const { renderDomainHelp } = require('../../lib/help');

async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = S.config.loadConfig();
  if (!cfg.browserPath) {
    const msg = '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath（Chromium 系浏览器可执行文件路径）。';
    if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType: 'args', message: msg }) + '\n');
    else process.stderr.write('错误：' + msg + '\n');
    return 2;
  }
  process.stderr.write(`正在打开浏览器（${cfg.browserPath}）登录 MyDB，登录后自动抓取 cookie（超时 120s）…\n`);
  try {
    await S.auth.login({
      domain: S.MYDB_DOMAIN,
      loginUrl: S.MYDB_LOGIN_URL,
      requiredCookie: S.REQUIRED_COOKIE,
    });
  } catch (e) {
    if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType: 'auth', message: e.message }) + '\n');
    else process.stderr.write('登录失败：' + e.message + '\n');
    return 3;
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.MYDB_DOMAIN }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存到 ~/.iramcli/cookies.json（域 ${S.MYDB_DOMAIN}）\n`);
  return 0;
}

async function cmdStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  S.config.loadConfig();
  const st = S.auth.getStatus(S.MYDB_DOMAIN);
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st }) + '\n');
    return 0;
  }
  if (!st.hasCookie) {
    process.stdout.write(`MyDB（${S.MYDB_DOMAIN}）：未登录。运行 iramcli auth login 登录。\n`);
  } else {
    process.stdout.write(`MyDB（${S.MYDB_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  }
  return 0;
}

async function run(argv) {
  const action = argv[0];
  const rest = argv.slice(1);
  switch (action) {
    case 'login':
      return cmdLogin(rest);
    case 'status':
      return cmdStatus(rest);
    default:
      process.stderr.write(
        renderDomainHelp({
          title: 'iramcli auth —— MyDB 登录态管理',
          commands: [
            { usage: 'login', desc: '打开浏览器登录 MyDB 并抓取 cookie' },
            { usage: 'status', desc: '查看当前登录态' },
          ],
          notes: ['MyDB 用自己的 rememberMe 认证，与 .jd.com SSO 互不通用，各登各的'],
          common: '--json 结构化输出',
        })
      );
      return action ? 2 : 0;
  }
}

const meta = {
  desc: 'MyDB 登录态管理',
  core: ['login', 'status'],
  actions: ['login', 'status'],
};

module.exports = { run, meta };
