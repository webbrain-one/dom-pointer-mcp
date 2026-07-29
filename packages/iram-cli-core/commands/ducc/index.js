'use strict';

// iramcli ducc —— DUCC 配置中心（只读）
//
// 认证复用 .jd.com SSO（可复用行云 cookie）；只读，不支持增删改发布。

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const S = require('./shared');
const { runConfig, runList } = require('./config');

// ===== 认证子命令 =====
async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = config.loadConfig();
  if (!cfg.browserPath) return S.fail(asJson, 'args', '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath。', null, 2);
  process.stderr.write('正在打开浏览器登录 DUCC（taishan.jd.com），登录后自动抓取 cookie（超时 120s）…\n');
  try {
    await S.auth.login({ domain: S.DUCC_DOMAIN, loginUrl: S.DUCC_LOGIN_URL, requiredCookie: S.REQUIRED_COOKIE, allCookies: true });
  } catch (e) {
    return S.fail(asJson, 'auth', '登录失败：' + e.message, null, 3);
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.DUCC_DOMAIN }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存（域 ${S.DUCC_DOMAIN}）\n`);
  return 0;
}

async function cmdAuthStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  config.loadConfig();
  const st = S.auth.getStatus(S.DUCC_DOMAIN);
  const xy = S.auth.getStatus('xingyun.jd.com');
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st, reusableXingyun: xy.hasCookie }) + '\n');
    return 0;
  }
  if (st.hasCookie) {
    process.stdout.write(`DUCC（${S.DUCC_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  } else if (xy.hasCookie) {
    process.stdout.write(`DUCC（${S.DUCC_DOMAIN}）：未直接登录，但可复用行云 SSO cookie（抓取于 ${xy.capturedAtText}）\n`);
  } else {
    process.stdout.write(`DUCC（${S.DUCC_DOMAIN}）：未登录。运行 iramcli ducc login 登录，或先登录行云复用其 SSO。\n`);
  }
  return 0;
}

const READ_CMDS = {
  config: runConfig,
  get: runConfig,
  list: runList,
};

function printHelp() {
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli ducc —— DUCC 配置中心（只读，不支持增删改/发布）',
      commands: [
        { usage: 'login', desc: '打开浏览器登录 DUCC 并抓取 cookie' },
        { usage: 'auth-status', desc: '查看 DUCC 登录态（可复用行云 SSO）' },
        {
          usage: 'list [keyword] --namespace <ns> --configuration <cfg> --ducc-profile <profile> [选项]',
          desc: '列出配置项 key 列表（可按关键词过滤）',
        },
        {
          usage: 'config <key> --namespace <ns> --configuration <cfg> --ducc-profile <profile> [选项]',
          desc: '读取单个配置项的 value（别名 get）',
          sub: ['--details  输出详情（默认只输出 value）'],
        },
      ],
      notes: [
        '定位参数（config/list 必填，支持 id / name / name:id）：',
        '  --namespace <ns>          命名空间，如 ccs-mob-erp 或 20644',
        '  --configuration <cfg>     配置，如 pre.business 或 2529158',
        '  --ducc-profile <profile>  环境 profile，如 DUCC_DEFAULT_PROFILE 或 3112424',
        '可选参数：',
        '  --config-env online|pre   业务环境（idc/生产=online，预发=pre；默认 idc→online）',
        '  --env prod|test           DUCC 环境（默认 prod）',
        '  --page-size <n>           items/search 单页条数（1-200）',
        '  --max-pages <n>           最大翻页数（1-100）',
      ],
      examples: [
        'iramcli ducc config last.app.version --namespace ccs-mob-erp \\',
        '  --configuration pre.business --ducc-profile DUCC_DEFAULT_PROFILE',
        'iramcli ducc list --namespace 20644 --configuration 2529158 \\',
        '  --ducc-profile 3112424 --json',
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
  const handler = READ_CMDS[action];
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
  desc: 'DUCC 配置中心只读查询',
  core: ['config', 'list'],
  actions: ['config', 'get', 'list'],
};

module.exports = { run, meta };
