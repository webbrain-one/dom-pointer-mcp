'use strict';

// MyDB 登录态管理（login / status）。
// MyDB 用自己的 rememberMe cookie，与 .jd.com SSO 互不通用，各登各的。

const S = require('./shared');
const config = require('../../lib/config');

async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = config.loadConfig();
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
  const st = S.auth.getStatus(S.MYDB_DOMAIN);
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st }) + '\n');
    return 0;
  }
  if (!st.hasCookie) {
    process.stdout.write(`MyDB（${S.MYDB_DOMAIN}）：未登录。运行 iramcli db login 登录。\n`);
  } else {
    process.stdout.write(`MyDB（${S.MYDB_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  }
  return 0;
}

module.exports = { cmdLogin, cmdStatus };
