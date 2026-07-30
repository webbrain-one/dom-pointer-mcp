'use strict';

// ===== browser 域共享层 =====
//
// 浏览器自动化经 dom-pointer 扩展（MV3 service worker）通信。本层集中：
//   - sendCommand（从 lib/browser-bridge 引入并再导出，供各功能文件复用）
//   - parseArgs（零依赖参数解析）
//   - out(asJson, ok, payload)：统一输出
//   - buildArgs(action, p)：action → 从 argv 取参数的映射
//   - exec(action, p, asJson, post)：通用执行体（sendCommand + 输出 + 可选后处理钩子）
// 各功能文件只声明自己的 ACTIONS + 复用 exec，screenshot 的落盘特判由 page.js 通过 post 钩子注入。

const { sendCommand } = require('../../lib/browser-bridge');
const { parseArgs } = require('../../lib/args');

// json 模式输出 {ok, ...payload}；非 json 且失败打 stderr；否则打 result（字符串直出，对象缩进 2）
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

// 通用执行体：解析参数 → sendCommand → 输出（catch 统一走 browser 错误，退出码 3）。
// post(result, p, asJson) 为可选后处理钩子：返回 true 表示已自行输出（如 screenshot 落盘），
// 否则走默认 out(result)。screenshot 的落盘特判由 page.js 提供该钩子。
async function exec(action, p, asJson, post) {
  const tabId = p.tab ? Number(p.tab) : undefined;
  const { args } = buildArgs(action, p);
  try {
    const result = await sendCommand(action, { tabId, args });
    if (!post || !post(result, p, asJson)) {
      out(asJson, true, { result });
    }
    return 0;
  } catch (e) {
    out(asJson, false, { errorType: 'browser', message: e.message });
    return 3;
  }
}

module.exports = { sendCommand, parseArgs, out, buildArgs, exec };
