'use strict';

// 输出渲染：表格（自动横/竖排）+ JSON。

function strWidth(s) {
  // 粗略中文宽度：非 ASCII 记 2 宽
  let w = 0;
  for (const ch of String(s)) {
    w += ch.charCodeAt(0) > 255 ? 2 : 1;
  }
  return w;
}

function pad(s, width) {
  s = String(s);
  const diff = width - strWidth(s);
  return s + (diff > 0 ? ' '.repeat(diff) : '');
}

// 横排表格
function renderHorizontal(columns, rows) {
  const headers = columns.map((c) => c.name);
  const widths = headers.map((h) => strWidth(h));
  for (const row of rows) {
    columns.forEach((c, i) => {
      const v = row[c.name] === null || row[c.name] === undefined ? 'NULL' : String(row[c.name]);
      widths[i] = Math.max(widths[i], strWidth(v));
    });
  }
  const sep = '+' + widths.map((w) => '-'.repeat(w + 2)).join('+') + '+';
  const lines = [];
  lines.push(sep);
  lines.push('| ' + headers.map((h, i) => pad(h, widths[i])).join(' | ') + ' |');
  lines.push(sep);
  for (const row of rows) {
    const cells = columns.map((c, i) => {
      const v = row[c.name] === null || row[c.name] === undefined ? 'NULL' : String(row[c.name]);
      return pad(v, widths[i]);
    });
    lines.push('| ' + cells.join(' | ') + ' |');
  }
  lines.push(sep);
  return lines.join('\n');
}

// 竖排 key: value（每条记录一块）
function renderVertical(columns, rows) {
  const keyWidth = columns.reduce((m, c) => Math.max(m, strWidth(c.name)), 0);
  const blocks = [];
  rows.forEach((row, idx) => {
    const head = `*************************** ${idx + 1}. row ***************************`;
    const body = columns
      .map((c) => {
        const v = row[c.name] === null || row[c.name] === undefined ? 'NULL' : String(row[c.name]);
        return `${pad(c.name, keyWidth)} : ${v}`;
      })
      .join('\n');
    blocks.push(head + '\n' + body);
  });
  return blocks.join('\n');
}

/**
 * 渲染查询结果为表格文本。
 * @param {object} result { columns, rows }
 * @param {object} opts { style: 'auto'|'horizontal'|'vertical', wideThreshold }
 */
function renderTable(result, opts = {}) {
  const { columns, rows } = result;
  const style = opts.style || 'auto';
  const wideThreshold = opts.wideThreshold || 6;
  if (rows.length === 0) {
    return '(空结果，0 行)';
  }
  let useVertical;
  if (style === 'horizontal') useVertical = false;
  else if (style === 'vertical') useVertical = true;
  else useVertical = columns.length > wideThreshold;
  return useVertical ? renderVertical(columns, rows) : renderHorizontal(columns, rows);
}

function renderSummary(result) {
  const ds = result.datasource || {};
  return `\n${result.rowCount} 行，耗时 ${result.duration}ms，数据源 ${ds.ds || ds.dbName}(dbId=${ds.dbId})`;
}

module.exports = { renderTable, renderSummary };
