'use strict';

// iramcli browser —— 浏览器自动化（经 dom-pointer 扩展驱动真实浏览器）
//
// 本文件只负责：解析 argv、渲染 help、按 action 分发到功能模块、导出 { run, meta }。
// 具体执行逻辑在各功能模块（session/navigation/page/interact/viewport/tabs/dialog/network），
// 共享执行体与参数映射在 shared.js。

const { parseArgs } = require('../../lib/args');
const { renderDomainHelp } = require('../../lib/help');
const S = require('./shared');

const modules = [
  require('./session'),
  require('./navigation'),
  require('./page'),
  require('./interact'),
  require('./viewport'),
  require('./tabs'),
  require('./dialog'),
  require('./network'),
];

// action → 功能模块 映射（由各模块的 ACTIONS 构建）
const ACTION_MAP = {};
for (const m of modules) {
  for (const a of m.ACTIONS) ACTION_MAP[a] = m;
}

async function run(argv) {
  const action = argv[0];
  const rest = argv.slice(1);
  const p = parseArgs(rest, {
    string: ['tab', 'path', 'filter', 'type', 'limit', 'timeout', 'w', 'h', 'text', 'dy', 'dx'],
    boolean: ['json', 'html', 'mobile', 'reset', 'body'],
  });
  const asJson = !!p.json;

  if (!action || action === 'help' || action === '--help' || action === '-h') {
    process.stderr.write(renderDomainHelp({
      title: 'iramcli browser —— 浏览器自动化（需 dom-pointer 扩展开启 + Cookie/调试通道）',
      commands: [
        { usage: 'attach [--tab N]', desc: '接入浏览器标签会话' },
        { usage: 'detach', desc: '断开会话' },
        { usage: 'status', desc: '查看会话状态' },
        { usage: 'navigate <url>', desc: '导航到 URL' },
        { usage: 'reload', desc: '刷新当前页' },
        { usage: 'back', desc: '后退' },
        { usage: 'forward', desc: '前进' },
        { usage: 'content [--html]', desc: '获取页面内容（默认文本，--html 取 HTML）' },
        { usage: 'snapshot', desc: '获取可访问性快照' },
        { usage: 'screenshot [--path f]', desc: '截图（--path 落盘）' },
        { usage: 'evaluate <js>', desc: '在页面执行 JS 表达式' },
        { usage: 'click <sel>', desc: '点击元素' },
        { usage: 'hover <sel>', desc: '悬停元素' },
        { usage: 'type <sel> <text>', desc: '输入文本' },
        { usage: 'press <key>', desc: '按键' },
        { usage: 'scroll [--dy N] [--dx N]', desc: '滚动页面' },
        { usage: 'waitfor <sel> [--timeout s]', desc: '等待元素出现' },
        { usage: 'upload <sel> <file>', desc: '上传文件' },
        { usage: 'emulate [--w N --h N --mobile|--reset]', desc: '模拟视口/设备' },
        { usage: 'tabs', desc: '列出标签' },
        { usage: 'newtab <url>', desc: '新建标签' },
        { usage: 'closetab <id>', desc: '关闭标签' },
        { usage: 'dialog [accept|dismiss]', desc: '处理对话框' },
        { usage: 'network [--filter --type --limit]', desc: '列出网络请求' },
        { usage: 'network-get <reqId> [--body]', desc: '获取单个请求详情（--body 含响应体）' },
      ],
      notes: ['--tab <id> 指定标签（缺省当前活动标签）'],
      common: '--json 结构化输出',
    }));
    return action ? 0 : 2;
  }

  if (action.startsWith('-')) {
    process.stderr.write('错误：未知选项 ' + action + '（用 browser help 查看用法）\n');
    return 2;
  }

  const mod = ACTION_MAP[action];
  // 未知 action 也照原样透传给扩展（sendCommand 返回错误 → browser 错误，退出码 3）
  if (!mod) return S.exec(action, p, asJson);
  return mod.run(action, p, asJson);
}

const meta = {
  desc: '浏览器自动化，需 dom-pointer 扩展',
  core: ['navigate', 'click', 'screenshot'],
  actions: [
    'navigate', 'content', 'screenshot', 'waitfor', 'network', 'network-get',
    'newtab', 'closetab', 'emulate', 'dialog', 'click', 'hover', 'type',
    'press', 'scroll', 'upload', 'evaluate',
  ],
};

module.exports = { run, meta };
