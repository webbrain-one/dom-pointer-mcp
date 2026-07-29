'use strict';

const S = require('./shared');

// Logbook 走 origin-gateway-new 独立 SSO，不能复用行云登录态。
async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = S.config.loadConfig();
  if (!cfg.browserPath) return S.fail(asJson, 'args', '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath。', null, 2);
  process.stderr.write('正在打开浏览器登录 Logbook（dongmonitor.jd.com），登录后自动抓取 cookie（超时 180s）…\n');
  let erp = '';
  try {
    const r = await S.auth.login({
      domain: S.LOGBOOK_DOMAIN,
      loginUrl: S.LOGIN_URL,
      requiredCookie: S.REQUIRED_COOKIE,
      allCookies: true,
      timeoutMs: 180000,
      evalOnCapture: S.ERP_EVAL,
    });
    erp = r.pageValue ? String(r.pageValue).trim() : '';
    if (erp) S.setStoredErp(erp);
  } catch (e) {
    return S.fail(asJson, 'auth', '登录失败：' + e.message, null, 3);
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.LOGBOOK_DOMAIN, erp: erp || null }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存（域 ${S.LOGBOOK_DOMAIN}）${erp ? `，erp=${erp}` : '（未获取到 erp，检索时可加 --erp）'}\n`);
  return 0;
}

async function cmdAuthStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  S.config.loadConfig();
  const st = S.auth.getStatus(S.LOGBOOK_DOMAIN);
  const erp = S.getStoredErp();
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st, erp: erp || null }) + '\n');
    return 0;
  }
  if (st.hasCookie) process.stdout.write(`Logbook（${S.LOGBOOK_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}${erp ? `，erp=${erp}` : ''}\n`);
  else process.stdout.write(`Logbook（${S.LOGBOOK_DOMAIN}）：未登录。运行 iramcli logbook login 登录。\n`);
  return 0;
}

module.exports = { cmdLogin, cmdAuthStatus };
