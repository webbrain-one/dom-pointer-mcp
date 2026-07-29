'use strict';

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const { cmdLogin, cmdAuthStatus } = require('./login');

function failFromErr(asJson, e) {
  const type = e.errorType || 'network';
  const code = type === 'args' ? 2 : type === 'auth' ? 3 : type === 'sql' ? 4 : 5;
  if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType: type, message: e.message, detail: e.detail || null }) + '\n');
  else process.stderr.write(`错误：${e.message}\n`);
  return code;
}

// ===== 域入口 =====
const READ_CMDS = {
  apps: require('./apps').run,
  'app-info': require('./app-info').run,
  groups: require('./groups').run,
  instances: require('./instances').run,
  builds: require('./builds').run,
  branches: require('./branches').run,
  'deploy-status': require('./deploy-status').run,
  'deploy-history': require('./deploy-history').run,
  'config-list': require('./config-list').run,
  'config-get': require('./config-get').run,
  domains: require('./domains').run,
  me: require('./me').run,
  status: require('./status').run,
  'build-log': require('./build-log').run,
  'instance-log': require('./instance-log').run,
  log: require('./log').run,
  build: require('./build').run,
  deploy: require('./deploy').run,
  rollback: require('./rollback').run,
  scale: require('./scale').run,
};

async function run(argv) {
  const cfg = config.loadConfig();
  const action = argv[0];
  const rest = argv.slice(1);
  if (action === 'login') return cmdLogin(rest);
  if (action === 'auth-status') return cmdAuthStatus(rest);
  const handler = READ_CMDS[action];
  if (handler) {
    const asJson = rest.includes('--json');
    try {
      return await handler(rest, cfg);
    } catch (e) {
      return failFromErr(asJson, e);
    }
  }
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli xingyun —— 行云部署应用管理',
      commands: [
        { usage: 'login', desc: '打开浏览器登录行云并抓取 cookie' },
        { usage: 'auth-status', desc: '查看行云登录态' },
        { usage: 'apps [keyword] [--limit 20]', desc: '我的应用列表' },
        { usage: 'app-info <app>', desc: '应用详情' },
        { usage: 'status <app> [--group <g>]', desc: '应用全貌（分组/运行态/Pod/版本）' },
        { usage: 'groups <app>', desc: '分组列表' },
        { usage: 'instances <app> --group <g>', desc: 'Pod 实例详情' },
        { usage: 'builds <app> [--limit 10]', desc: '构建历史' },
        { usage: 'branches <app>', desc: '构建分支列表' },
        { usage: 'deploy-status <app> --group <g>', desc: '当前部署状态' },
        { usage: 'deploy-history <app> --group <g>', desc: '部署历史' },
        { usage: 'config-list --app <app> [--group <g>]', desc: '配置文件列表（路径/uuid/修改人）' },
        { usage: 'config-get --app <app> --file <路径或uuid> [--group <g>]', desc: '查看配置文件正文' },
        { usage: 'domains <app>', desc: '域名列表' },
        { usage: 'me [app]', desc: '当前用户/角色' },
        { usage: 'log <app> [--type startup|runtime|build] [--group <g>] [--keyword k] [--lines n]', desc: '应用日志' },
        { usage: 'build-log <app> [--index N] [--tail N] [--output path]', desc: '构建日志' },
        { usage: 'instance-log <app> --group <g> [--keyword k] [--lines n] [--ip addr] [--no-reverse] [--ignore-case]', desc: 'Pod 实例日志' },
        { usage: 'build <app> [--index N] [--confirm] [--wait]', desc: '触发构建' },
        { usage: 'deploy <app> --group <g> [--image img] [--confirm]', desc: '部署应用' },
        { usage: 'rollback <app> --group <g> [--confirm]', desc: '回滚部署' },
        { usage: 'scale <app> --group <g> --count <n> [--confirm]', desc: '扩缩容' },
      ],
      notes: ['带 [--confirm] 的为写操作，默认仅预览，加 --confirm 才执行'],
    })
  );
  return action ? 2 : 0;
}

const meta = {
  desc: '行云部署应用管理',
  core: ['apps', 'groups', 'deploy'],
  actions: {
    查询: [
      'apps', 'app-info', 'groups', 'instances', 'builds', 'branches',
      'deploy-status', 'deploy-history', 'config-list', 'config-get', 'domains', 'me', 'status',
      'build-log', 'instance-log', 'log',
    ],
    写操作: ['build', 'deploy', 'rollback', 'scale'],
  },
};

module.exports = { run, meta };
