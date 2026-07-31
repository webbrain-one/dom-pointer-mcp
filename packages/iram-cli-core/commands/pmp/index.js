'use strict';

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const { cmdLogin, cmdStatus } = require('./login');

function failFromErr(asJson, e) {
  const type = e.errorType || 'network';
  const code = type === 'args' ? 2 : type === 'auth' ? 3 : type === 'sql' ? 4 : 5;
  if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType: type, message: e.message, detail: e.detail || null }) + '\n');
  else process.stderr.write(`错误：${e.message}\n`);
  return code;
}

const CMDS = {
  list: require('./list').run,
  worktime: require('./worktime').run,
  'worktime-entities': require('./worktime-entities').run,
  'percent-fill': require('./percent-fill').run,
  load: require('./load').run,
  audit: require('./audit').run,
  fill: require('./fill').run,
  assign: require('./assign').run,
  create: require('./create').run,
  edit: require('./edit').run,
  delete: require('./delete').run,
};

async function run(argv) {
  config.loadConfig();
  const action = argv[0];
  const rest = argv.slice(1);
  if (action === 'login') return cmdLogin(rest);
  if (action === 'status') return cmdStatus(rest);
  const handler = CMDS[action];
  if (handler) {
    const asJson = rest.includes('--json');
    try {
      return await handler(rest, config.loadConfig());
    } catch (e) {
      return failFromErr(asJson, e);
    }
  }
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli pmp —— 行云项目管理（PMP：工时/任务/工作项/迭代）',
      commands: [
        { usage: 'login', desc: '打开浏览器登录并抓取 cookie' },
        { usage: 'status', desc: '查看登录态' },
        {
          usage: 'list <scope> [...]',
          desc: '列表查询。scope: spaces / projects / cards / tasks / sprints / members',
          sub: [
            'list spaces',
            'list projects [--keyword k] [--status 立项中/进行中/结项中/暂停]',
            'list cards --space <id> [--keyword k] [--mine|--owner <erp>] [--all-stages]',
            'list tasks --card <id> --space <id>',
            'list sprints --space <id>',
            'list members',
          ],
        },
        { usage: 'worktime [--date <毫秒时间戳>]', desc: '个人某日工时填报（默认今日）' },
        { usage: 'worktime-entities [--start YYYY-MM-DD]', desc: '本周可按天填报的工作项（取 entityId，看各天可填性）' },
        { usage: 'percent-fill --entity <id> --date YYYY-MM-DD [--percent 1] [--project <projId>] [--confirm]', desc: '对已有工作项按天填百分比（默认预览）' },
        { usage: 'load [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--weeks N]', desc: '个人计划负载（应排/已排人日、负载率、逐日明细）' },
        { usage: 'audit [--project <id>]', desc: '待审核工作项（需关联项目参数）' },
        { usage: 'fill --card <id> --content <名> --days <n> --project <id> [--start YYYY-MM-DD] [--confirm]', desc: '填报工时' },
        { usage: 'assign --card <id> --content <名> --erp <erp> --days <n> --project <id> [--start] [--confirm]', desc: '为他人指派工时' },
        { usage: 'create --type card|task|sprint [--name/--content --space/--card ...] [--confirm]', desc: '新建工作项/任务/迭代' },
        { usage: 'edit --space <id> --card <id> --props \'{"cardStatusId":13}\' [--confirm]', desc: '编辑工作项' },
        { usage: 'delete --task <id> [--confirm]  |  delete --card <id> --space <id> [--confirm]', desc: '删除任务/工作项' },
      ],
      notes: [
        '带 [--confirm] 的为写操作，默认仅预览，加 --confirm 才执行（fill/assign 也支持 --dry-run）',
        '发现流程：list spaces → list cards --space <id> → 拿 cardId；list projects → 拿 projectId',
      ],
    })
  );
  return action ? 2 : 0;
}

const meta = {
  desc: '行云项目管理',
  core: ['list', 'worktime', 'percent-fill'],
  actions: {
    查询: ['list', 'worktime', 'worktime-entities', 'load', 'audit'],
    写操作: ['percent-fill', 'fill', 'assign', 'create', 'edit', 'delete'],
  },
};

module.exports = { run, meta };
