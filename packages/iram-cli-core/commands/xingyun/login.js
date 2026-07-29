'use strict';

const S = require('./shared');
const { auth, config } = S;

async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = config.loadConfig();
  if (!cfg.browserPath) return S.fail(asJson, 'args', '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath。', null, 2);
  process.stderr.write('正在打开浏览器登录行云，登录后自动抓取 cookie（超时 120s）…\n');
  try {
    await auth.login({ domain: S.XINGYUN_DOMAIN, loginUrl: S.XINGYUN_LOGIN_URL, requiredCookie: S.REQUIRED_COOKIE, allCookies: true });
  } catch (e) {
    return S.fail(asJson, 'auth', '登录失败：' + e.message, null, 3);
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.XINGYUN_DOMAIN }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存（域 ${S.XINGYUN_DOMAIN}）\n`);
  return 0;
}

async function cmdAuthStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  config.loadConfig();
  const st = auth.getStatus(S.XINGYUN_DOMAIN);
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st }) + '\n');
    return 0;
  }
  if (!st.hasCookie) process.stdout.write(`行云（${S.XINGYUN_DOMAIN}）：未登录。运行 iramcli xingyun login 登录。\n`);
  else process.stdout.write(`行云（${S.XINGYUN_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  return 0;
}

module.exports = { cmdLogin, cmdAuthStatus };
