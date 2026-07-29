'use strict';

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const { cmdLogin, cmdAuthStatus } = require('./login');

const CMDS = {
  grep: require('./grep').run,
  apps: require('./apps').run,
};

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
      return require('./shared').failFromErr(asJson, e);
    }
  }
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli logbook —— Logbook（DongMonitor）日志检索（纯 API）',
      commands: [
        { usage: 'login', desc: '打开浏览器登录 Logbook 并抓取 cookie（独立 SSO，不与行云互通）' },
        { usage: 'auth-status', desc: '查看登录态' },
        { usage: 'apps [--keyword <kw>] [--erp <erp>] [--platform jdos]', desc: '列出当前 erp 名下登记的应用（≠ 可 grep 的全部应用）' },
        {
          usage: 'grep <关键词> --app <应用> [选项]',
          desc: '按关键词检索日志',
          sub: [
            '--mode live|history          live=现场日志（默认）；history=历史日志',
            '--host <IP>                  指定单台机器；不传查全部 host',
            '--exact-path <路径>          精确日志文件路径',
            '--path-keyword <kw>          按路径关键词筛选日志文件',
            '--limit <n>                  最大匹配行数（默认 500）',
            '--range 1|2|3                现场扫描范围：1=100M 2=500M 3=1G（默认 3）',
            '--regex                      正则匹配（.* 模糊 / a.*b 与 / a|b 或；性能较差，非必要用完全匹配）',
            '--exclude <词[,词2]>         排除关键字（含这些词的行不返回；多个用逗号分隔）',
            '--ignore-case                忽略大小写',
            '--forward                    现场日志正向查询（默认反向，先看最新）',
            '--start-time / --end-time    历史日志时间范围（ISO 日期或毫秒时间戳）',
            '--hours <n>                  历史日志回溯小时数（默认 2；start-time 优先）',
            '--search-timeout <秒>        检索总预算（live 默认 30，history 默认 60）',
            '--erp <erp>                  指定 pin（默认登录时自动抓取并缓存，一般无需手动传）',
          ],
        },
      ],
      examples: [
        'iramcli logbook grep "NullPointerException" --app ccs-am-server',
        'iramcli logbook grep "orderId=123" --app ccs-am-server --host 6.48.84.106 --limit 200',
        'iramcli logbook grep "timeout" --app ccs-am-server --mode history --start-time 2026-07-25 --end-time 2026-07-26',
      ],
    })
  );
  return action ? 2 : 0;
}

const meta = {
  desc: 'Logbook 日志检索',
  core: ['grep', 'apps'],
  actions: ['grep', 'apps'],
};

module.exports = { run, meta };
