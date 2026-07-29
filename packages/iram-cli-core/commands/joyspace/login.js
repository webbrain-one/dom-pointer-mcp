'use strict';

const S = require('./shared');

// ===== 子命令：login / auth-status =====
async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = S.config.loadConfig();
  if (!cfg.browserPath) return S.fail(asJson, 'args', '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath。', null, 2);
  process.stderr.write('正在打开浏览器登录 JoySpace，登录后自动抓取 cookie（超时 120s）…\n');
  try {
    await S.auth.login({ domain: S.JOYSPACE_DOMAIN, loginUrl: S.JOYSPACE_LOGIN_URL, requiredCookie: S.REQUIRED_COOKIE, allCookies: true });
  } catch (e) {
    return S.fail(asJson, 'auth', '登录失败：' + e.message, null, 3);
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.JOYSPACE_DOMAIN }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存（域 ${S.JOYSPACE_DOMAIN}）\n`);
  return 0;
}

async function cmdAuthStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  S.config.loadConfig();
  const st = S.auth.getStatus(S.JOYSPACE_DOMAIN);
  const fallback = S.auth.getStatus('xingyun.jd.com');
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st, fallbackXingyun: fallback.hasCookie }) + '\n');
    return 0;
  }
  if (st.hasCookie) process.stdout.write(`JoySpace（${S.JOYSPACE_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  else if (fallback.hasCookie) process.stdout.write(`JoySpace：无独立 cookie，但可复用行云登录态（SSO 互通）。\n`);
  else process.stdout.write(`JoySpace（${S.JOYSPACE_DOMAIN}）：未登录。运行 iramcli joyspace login 登录。\n`);
  return 0;
}

module.exports = { cmdLogin, cmdAuthStatus };
