'use strict';

const { renderDomainHelp } = require('../../lib/help');
const { runGet, runUse } = require('./get');
const { runList, runClear } = require('./list');
const { runInstall } = require('./install');

function printHelp() {
  process.stderr.write(renderDomainHelp({
    title: 'iramcli pointed —— 取回浏览器 Option+Click 圈选的元素并执行 note',
    commands: [
      { usage: 'get [textDetail] [cssLevel]', desc: '取最新选区（默认执行模式的数据源）' },
      { usage: 'list', desc: '列出最近选区历史' },
      { usage: 'use <selectionId> [textDetail] [cssLevel]', desc: '按 id 取历史选区' },
      { usage: 'clear [selectionId]', desc: '清理选区（省略 id 清全部）' },
      { usage: 'install [--agents a,b] [--all]', desc: '为各 AI 工具铺 /pointed skill 并清理旧 MCP；默认交互式多选，--all 全装，--agents 指定' },
    ],
    notes: [
      'textDetail: 0 无 / 1 可见 / 2 完整(默认)；cssLevel: 0 无 / 1 布局(默认) / 2 盒模型 / 3 完整。',
      '选区数据由常驻 daemon 接收扩展推送后写入 ~/.iramcli/pointed/；读命令直接读文件。',
      '返回 JSON 含 screenshot.path 与 referenceImages[].path，用读图能力打开这些本地路径。',
    ],
    examples: [
      'iramcli pointed get --json',
      'iramcli pointed get 1 2 --json',
      'iramcli pointed list --json',
      'iramcli pointed install',
    ],
  }));
}

async function run(argv) {
  const asJson = argv.includes('--json');
  const rest = argv.filter((a) => a !== '--json');
  const action = rest.find((a) => !a.startsWith('-'));
  const afterAction = rest.slice(rest.indexOf(action) + 1);
  const positional = afterAction.filter((a) => !a.startsWith('-'));

  switch (action) {
    case 'get': return runGet(positional, asJson);
    case 'list':
    case 'history': return runList(asJson);
    case 'use': return runUse(positional[0], positional.slice(1), asJson);
    case 'clear': return runClear(positional[0], asJson);
    case 'install': return runInstall(afterAction, asJson);
    default:
      printHelp();
      return action ? 2 : 0;
  }
}

const meta = {
  desc: '取回浏览器圈选元素并执行 note（/pointed skill 的数据源）',
  core: ['get', 'list', 'install'],
  actions: ['get', 'list', 'use', 'clear', 'install'],
};

module.exports = { run, meta };
