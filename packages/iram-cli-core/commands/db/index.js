'use strict';

// iramcli db —— MyDB SQL 查询
//
// 认证：MyDB rememberMe，与 .jd.com SSO 互不通用，各登各的（login/status 见 login.js）。

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const query = require('./query');
const listDs = require('./list-ds');
const { cmdLogin, cmdStatus } = require('./login');

function printHelp() {
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli db —— MyDB SQL 查询',
      commands: [
        { usage: 'login', desc: '打开浏览器登录 MyDB 并抓取 cookie' },
        { usage: 'status', desc: '查看当前登录态' },
        { usage: 'list-ds [--query <关键字>]', desc: '列出数据源（可按关键字过滤）' },
        {
          usage: 'query --ds <名字|--db-id <id>> [--sql "..." | --file x.sql | stdin] [--limit 200] [--offset 0] [--style auto|horizontal|vertical]',
          desc: '执行 SQL 查询',
          sub: [
            '--ds <名字>       按数据源名查询（或用 --db-id <id> 直接指定）',
            'SQL 来源三选一：--sql "..." / --file x.sql / stdin 管道输入',
          ],
        },
      ],
      notes: ['MyDB 用自己的 rememberMe 认证，与 .jd.com SSO 互不通用，各登各的。首次使用先运行 iramcli db login'],
      common: '--json 结构化输出；--auto-login cookie 失效时自动弹浏览器登录',
    })
  );
}

async function run(argv) {
  const cfg = config.loadConfig();
  const action = argv[0];
  const rest = argv.slice(1);
  switch (action) {
    case 'login':
      return cmdLogin(rest);
    case 'status':
      return cmdStatus(rest);
    case 'query':
      return query.run(rest, cfg);
    case 'list-ds':
      return listDs.run(rest, cfg);
    default:
      printHelp();
      return action ? 2 : 0;
  }
}

const meta = {
  desc: 'MyDB SQL 查询',
  core: ['query', 'list-ds'],
  actions: ['login', 'status', 'query', 'list-ds'],
};

module.exports = { run, meta };
