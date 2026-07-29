'use strict';
const { sendCommand } = require('../../lib/browser-bridge');
const { parseArgs } = require('../../lib/args');
const { renderDomainHelp } = require('../../lib/help');

function out(asJson, ok, payload) {
  if (asJson) { process.stdout.write(JSON.stringify({ ok, ...payload }) + '\n'); return; }
  if (!ok) { process.stderr.write('错误：' + (payload.message || '') + '\n'); return; }
  const r = payload.result;
  process.stdout.write((typeof r === 'string' ? r : JSON.stringify(r, null, 2)) + '\n');
}

// action → 从 argv 取参数的映射
function buildArgs(action, p) {
  const pos = p._;
  switch (action) {
    case 'navigate': return { args: { url: pos[0] } };
    case 'evaluate': return { args: { expression: pos[0] } };
    case 'click': case 'hover': return { args: { selector: pos[0] } };
    case 'type': return { args: { selector: pos[0], text: pos[1] } };
    case 'press': return { args: { key: pos[0] } };
    case 'scroll': return { args: { dy: p.dy ? Number(p.dy) : undefined, dx: p.dx ? Number(p.dx) : undefined } };
    case 'screenshot': return { args: { path: p.path } };
    case 'content': return { args: { html: !!p.html } };
    case 'waitfor': return { args: { selector: pos[0], timeoutMs: p.timeout ? Number(p.timeout) * 1000 : undefined } };
    case 'upload': return { args: { selector: pos[0], file: pos[1] } };
    case 'emulate': return { args: { width: p.w && Number(p.w), height: p.h && Number(p.h), mobile: !!p.mobile, reset: !!p.reset } };
    case 'newtab': return { args: { url: pos[0] } };
    case 'closetab': return { args: { id: pos[0] ? Number(pos[0]) : undefined } };
    case 'dialog': return { args: { accept: pos[0] !== 'dismiss', text: p.text } };
    case 'network': return { args: { filter: p.filter, type: p.type, limit: p.limit ? Number(p.limit) : undefined } };
    case 'network-get': return { args: { reqId: pos[0], body: !!p.body } };
    default: return { args: {} };
  }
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

  const tabId = p.tab ? Number(p.tab) : undefined;
  const { args } = buildArgs(action, p);
  try {
    const result = await sendCommand(action, { tabId, args });
    if (action === 'screenshot' && p.path && result && result.dataBase64) {
      require('fs').writeFileSync(p.path, Buffer.from(result.dataBase64, 'base64'));
      out(asJson, true, { result: { saved: p.path } });
    } else {
      out(asJson, true, { result });
    }
    return 0;
  } catch (e) {
    out(asJson, false, { errorType: 'browser', message: e.message });
    return 3;
  }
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
