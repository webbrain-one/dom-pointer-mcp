'use strict';

// iramcli jes —— JES（泰山 tpaas Elasticsearch）查询
//
// 认证复用 .jd.com SSO（可复用行云 cookie，零登录成本）。详见 shared.js。

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const S = require('./shared');
const query = require('./query');
const instanceList = require('./instance-list');
const templateList = require('./template-list');
const templateDetail = require('./template-detail');

// ===== 认证子命令 =====
async function cmdLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = config.loadConfig();
  if (!cfg.browserPath) return S.fail(asJson, 'args', '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath。', null, 2);
  process.stderr.write('正在打开浏览器登录 JES（taishan.jd.com），登录后自动抓取 cookie（超时 120s）…\n');
  try {
    await S.doLogin();
  } catch (e) {
    return S.fail(asJson, 'auth', '登录失败：' + e.message, null, 3);
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.JES_DOMAIN }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存（域 ${S.JES_DOMAIN}）\n`);
  return 0;
}

async function cmdAuthStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  config.loadConfig();
  const st = S.auth.getStatus(S.JES_DOMAIN);
  const xy = S.auth.getStatus('xingyun.jd.com');
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st, reusableXingyun: xy.hasCookie }) + '\n');
    return 0;
  }
  if (st.hasCookie) process.stdout.write(`JES（${S.JES_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  else if (xy.hasCookie) process.stdout.write(`JES（${S.JES_DOMAIN}）：未直接登录，但可复用行云 SSO cookie（抓取于 ${xy.capturedAtText}）\n`);
  else process.stdout.write(`JES（${S.JES_DOMAIN}）：未登录。运行 iramcli jes login，或先登录行云复用其 SSO。\n`);
  return 0;
}

// ===== tpaas 认证子命令（索引模板接口用；jdcloud UAS，独立登录态）=====
async function cmdTpaasLogin(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  const cfg = config.loadConfig();
  if (!cfg.browserPath) return S.fail(asJson, 'args', '未探测到浏览器。请在 ~/.iramcli/config.json 配置 browserPath。', null, 2);
  process.stderr.write('正在打开浏览器登录 tpaas（es.tpaas.jd.com），登录后自动抓取 cookie（超时 120s）…\n');
  try {
    await S.tpaasDoLogin();
  } catch (e) {
    return S.fail(asJson, 'auth', '登录失败：' + e.message, null, 3);
  }
  if (asJson) process.stdout.write(JSON.stringify({ ok: true, domain: S.TPAAS_DOMAIN }) + '\n');
  else process.stdout.write(`登录成功，cookie 已保存（域 ${S.TPAAS_DOMAIN}）\n`);
  return 0;
}

async function cmdTpaasStatus(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;
  config.loadConfig();
  const st = S.auth.getStatus(S.TPAAS_DOMAIN);
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...st }) + '\n');
    return 0;
  }
  if (st.hasCookie) process.stdout.write(`tpaas（${S.TPAAS_DOMAIN}）：已缓存 cookie，抓取于 ${st.capturedAtText}\n`);
  else process.stdout.write(`tpaas（${S.TPAAS_DOMAIN}）：未登录。运行 iramcli jes tpaas-login（模板接口用，jdcloud UAS 鉴权，与 query 的 SSO 分开）。\n`);
  return 0;
}

const CMDS = {
  query: query.run,
  'instance-list': instanceList.run,
  'template-list': templateList.run,
  'template-detail': templateDetail.run,
};

function printHelp() {
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli jes —— JES（泰山 tpaas Elasticsearch）查询',
      commands: [
        { usage: 'login', desc: '打开浏览器登录 JES 并抓取 cookie（复用 .jd.com SSO，可复用行云 cookie）' },
        { usage: 'auth-status', desc: '查看登录态' },
        { usage: 'tpaas-login', desc: '登录 tpaas（索引模板接口用，jdcloud UAS，与 query 分开）' },
        { usage: 'tpaas-status', desc: '查看 tpaas 登录态' },
        {
          usage: 'query --index <索引> --query \'<DSL JSON>\' [--cluster <名>|--cluster-id <id>|--node <ip:port>] [--env prod|test]',
          desc: '执行 ES DSL 查询',
          sub: [
            '--cluster <名称>       按集群名查（唯一子串匹配，多匹配报错）',
            '--cluster-id <数字id>  直接指定集群数字 id（如 1793=预发 1960=生产）',
            '--node <ip:port>       直接指定 ES 节点，省去查节点',
            '--query 也可从 stdin 传入',
          ],
        },
        { usage: 'instance-list [--name <名>] [--status <状态>] [--page-size 50]', desc: '列出所有 ES 实例（集群），拿 instanceId/名称' },
        { usage: 'template-list [--cluster <名>|--instance-id <id>|--env pre|prod] [--page 1] [--page-size 10] [--filter-name <名>]', desc: '索引模板列表' },
        { usage: 'template-detail --template <模板名> [--cluster <名>|--instance-id <id>|--env pre|prod]', desc: '索引模板详情' },
      ],
      notes: [
        'instance-list / template-* 走 tpaas openApi，需先 tpaas-login',
        '集群定位优先级：--instance-id > --cluster（按名查）> --env 映射（pre=es-v4vwhii0g4 / prod=es-n8g5iua8ud）',
      ],
      examples: [
        'iramcli jes query --cluster-id 1793 --node 11.14.22.12:9200 \\',
        '  --index index_swechat_record_pre_202606 \\',
        '  --query \'{"size":10,"query":{"match_all":{}}}\' --json',
        'echo \'{"size":0,"query":{"match_all":{}}}\' | \\',
        '  iramcli jes query --cluster-id 1960 --index index_swechat_record_202607',
        'iramcli jes instance-list',
        'iramcli jes template-list --env pre',
        'iramcli jes template-detail --template index_swechat_record_pre --env pre --json',
      ],
    })
  );
}

async function run(argv) {
  const action = argv[0];
  const rest = argv.slice(1);

  if (action === 'login') return cmdLogin(rest);
  if (action === 'auth-status') return cmdAuthStatus(rest);
  if (action === 'tpaas-login') return cmdTpaasLogin(rest);
  if (action === 'tpaas-status') return cmdTpaasStatus(rest);

  if (action === undefined || action === '-h' || action === '--help' || action === 'help') {
    printHelp();
    return 0;
  }

  const cmd = CMDS[action];
  if (!cmd) {
    process.stderr.write(`未知命令：jes ${action}\n\n`);
    printHelp();
    return 2;
  }
  return cmd(rest);
}

const meta = {
  desc: 'JES 泰山 tpaas ES 查询',
  core: ['query', 'instance-list'],
  actions: ['query', 'instance-list', 'template-list', 'template-detail'],
};

module.exports = { run, meta };
