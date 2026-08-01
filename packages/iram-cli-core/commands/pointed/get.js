'use strict';

const S = require('./shared');

function output(asJson, selection) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: true, selection })}\n`);
    return;
  }
  const imgs = [
    selection.screenshot && `  截图: ${selection.screenshot.path}`,
    ...(selection.referenceImages || []).map((r, i) => `  参考图[${i + 1}]: ${r.path}`),
  ].filter(Boolean);
  process.stdout.write([
    `选区 ${selection.selectionId}（${selection.elements.length} 个元素）`,
    `URL: ${selection.url}`,
    `Note: ${selection.userNote || '(空)'}`,
    ...imgs,
    JSON.stringify(selection.elements, null, 2),
  ].join('\n') + '\n');
}

function notFound(asJson, msg) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: true, selection: null, message: msg })}\n`);
  } else {
    process.stdout.write(`${msg}\n`);
  }
}

// get：取最新选区。textDetail/cssLevel 为可选位置整数（0-3）。
function runGet(positional, asJson) {
  const { textDetail, cssLevel } = S.normalizeDetail(positional[0], positional[1]);
  const state = S.readState();
  const latest = state && state.data && state.data.processedPointedSelection;
  if (!latest) {
    notFound(asJson, '暂无选区。请在浏览器 Option+Click 元素、写 note 后按 Cmd/Ctrl+Enter，再重试。');
    return 0;
  }
  output(asJson, S.serializeSelection(latest, textDetail, cssLevel));
  return 0;
}

// use：按 selectionId 取历史选区。
function runUse(selectionId, positional, asJson) {
  const { textDetail, cssLevel } = S.normalizeDetail(positional[0], positional[1]);
  const state = S.readState();
  if (!state) {
    notFound(asJson, '暂无选区历史。');
    return 0;
  }
  const entry = S.historyData(state).find((it) => it.selectionId === selectionId);
  if (!entry) {
    notFound(asJson, `未找到选区：${selectionId}`);
    return 0;
  }
  output(asJson, S.serializeSelection(entry.processedPointedSelection, textDetail, cssLevel));
  return 0;
}

module.exports = { runGet, runUse };
