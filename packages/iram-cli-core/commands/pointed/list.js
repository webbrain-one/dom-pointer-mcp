'use strict';

const fs = require('fs');
const S = require('./shared');

function preview(note) {
  const t = (note || '').trim().replace(/\s+/gu, ' ');
  return t.length <= 100 ? t : `${t.slice(0, 97)}...`;
}

function runList(asJson) {
  const state = S.readState();
  const items = state ? S.historyData(state) : [];
  const rows = items.map((it) => {
    const sel = it.processedPointedSelection;
    return {
      selectionId: it.selectionId,
      url: sel.url,
      timestamp: sel.timestamp,
      elementCount: (sel.elements || []).length,
      userNotePreview: preview(sel.userNote),
      screenshotPath: sel.screenshot && sel.screenshot.path,
    };
  });
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: true, count: rows.length, selections: rows })}\n`);
    return 0;
  }
  if (rows.length === 0) {
    process.stdout.write('暂无选区历史。\n');
    return 0;
  }
  rows.forEach((r) => {
    process.stdout.write(`${r.selectionId}  [${r.elementCount}元素]  ${r.userNotePreview || '(无note)'}  ${r.url}\n`);
  });
  return 0;
}

function runClear(selectionId, asJson) {
  const state = S.readState();
  if (!state) {
    if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, removed: 0 })}\n`);
    else process.stdout.write('无可清理的选区。\n');
    return 0;
  }
  if (!selectionId) {
    try { fs.unlinkSync(S.STATE_PATH); } catch (_) { /* already gone */ }
    if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, removed: 'all' })}\n`);
    else process.stdout.write('已清理全部选区。\n');
    return 0;
  }
  const items = S.historyData(state);
  const next = items.filter((it) => it.selectionId !== selectionId);
  const removed = items.length - next.length;
  if (removed === 0) {
    if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, removed: 0 })}\n`);
    else process.stdout.write(`未找到选区：${selectionId}\n`);
    return 0;
  }
  if (next.length === 0) {
    try { fs.unlinkSync(S.STATE_PATH); } catch (_) { /* already gone */ }
  } else {
    fs.writeFileSync(S.STATE_PATH, `${JSON.stringify({ data: next[0], history: next }, null, 2)}\n`, { mode: 0o600 });
  }
  if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, removed })}\n`);
  else process.stdout.write(`已清理 ${removed} 条选区。\n`);
  return 0;
}

module.exports = { runList, runClear };
