'use strict';

// Markdown → JoySpace Slate JSON 节点。纯函数，无副作用，无 I/O。
// 移植自旧版 webcli joyspace/edit.js（已抓包 + 真机验证节点结构正确）。
// 只做“建文档后灌正文/追加内容”够用的子集：标题、段落、列表(含任务/嵌套)、
// 引用、代码块、表格、分割线、行内(粗/斜/删/码/链接/图片)。

// 行内 markdown → Slate leaf/inline 节点数组
function parseInline(text) {
  if (!text) return [{ text: '' }];
  const nodes = [];
  const TOKEN_RE = /(\*\*\*(.+?)\*\*\*)|(\*\*(.+?)\*\*)|(\*(.+?)\*)|(`(.+?)`)|(~~(.+?)~~)|(\[([^\]]+)\]\(([^)]+)\))|(!\[([^\]]*)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match;
  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push({ text: text.slice(lastIndex, match.index) });
    if (match[1]) nodes.push({ text: match[2], bold: true, italic: true });
    else if (match[3]) nodes.push({ text: match[4], bold: true });
    else if (match[5]) nodes.push({ text: match[6], italic: true });
    else if (match[7]) nodes.push({ text: match[8], code: true });
    else if (match[9]) nodes.push({ text: match[10], strike: true });
    else if (match[11]) nodes.push({ type: 'link', url: match[13], children: [{ text: match[12] }] });
    else if (match[14]) nodes.push({ type: 'img', url: match[16], children: [{ text: '' }] });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) nodes.push({ text: text.slice(lastIndex) });
  if (nodes.length === 0) nodes.push({ text: '' });
  return nodes;
}

const TABLE_TOTAL_WIDTH = 758;
const TABLE_MIN_COL_WIDTH = 40;

function displayWidth(str) {
  let w = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0);
    w += (code > 0x7F && code < 0x10000) ? 2 : 1;
  }
  return w;
}

function parseTable(tableLines) {
  if (tableLines.length < 2) return null;
  const dataLines = tableLines.filter((l) => !l.match(/^\|[\s\-:|]+\|$/));
  if (dataLines.length === 0) return null;
  const parsedRows = dataLines.map((line) => line.split('|').slice(1, -1).map((c) => c.trim()));
  const colCount = (parsedRows[0] && parsedRows[0].length) || 1;

  const maxLens = new Array(colCount).fill(0);
  for (const row of parsedRows) {
    for (let c = 0; c < colCount; c += 1) {
      const len = displayWidth(row[c] || '');
      if (len > maxLens[c]) maxLens[c] = len;
    }
  }
  const totalLen = maxLens.reduce((s, l) => s + Math.max(l, 1), 0);
  const width = maxLens.map((l) => Math.max(TABLE_MIN_COL_WIDTH, Math.round((Math.max(l, 1) / totalLen) * TABLE_TOTAL_WIDTH)));
  const widthSum = width.reduce((s, w) => s + w, 0);
  if (widthSum !== TABLE_TOTAL_WIDTH) {
    const diff = TABLE_TOTAL_WIDTH - widthSum;
    const maxIdx = width.indexOf(Math.max(...width));
    width[maxIdx] += diff;
  }
  const rows = parsedRows.map((cells) => ({
    type: 'table-row',
    children: cells.map((cell) => ({
      type: 'table-cell',
      children: [{ type: 'p', children: parseInline(cell) }],
    })),
  }));
  return { type: 'table', width, children: rows };
}

function parseListBlock(lines, startIndex) {
  const nodes = [];
  let i = startIndex;
  const firstMatch = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
  if (!firstMatch) return { nodes: [], nextIndex: i + 1 };
  const baseIndent = firstMatch[1].length;
  const isOrdered = /^\d+\./.test(firstMatch[2]);
  const listValue = isOrdered ? 'ordered' : 'bullet';

  while (i < lines.length) {
    const match = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
    if (!match) break;
    const indent = match[1].length;
    if (indent < baseIndent) break;

    if (indent === baseIndent) {
      const content = match[3];
      const taskMatch = content.match(/^\[([ xX])\]\s*(.*)$/);
      if (taskMatch) {
        const checked = taskMatch[1].toLowerCase() === 'x';
        nodes.push({ type: 'list', value: listValue, checked, todoChecked: checked, children: parseInline(taskMatch[2]) });
      } else {
        nodes.push({ type: 'list', value: listValue, children: parseInline(content) });
      }
      i += 1;
    } else {
      const nestedOrdered = /^\d+\./.test(match[2]);
      const indentLevel = Math.max(1, Math.floor((indent - baseIndent) / 2));
      const nestedContent = match[3];
      const nestedTaskMatch = nestedContent.match(/^\[([ xX])\]\s*(.*)$/);
      const node = { type: 'list', value: nestedOrdered ? 'ordered' : 'bullet', indent: indentLevel, depth: indentLevel };
      if (nestedTaskMatch) {
        const checked = nestedTaskMatch[1].toLowerCase() === 'x';
        node.checked = checked;
        node.todoChecked = checked;
        node.children = parseInline(nestedTaskMatch[2]);
      } else {
        node.children = parseInline(nestedContent);
      }
      nodes.push(node);
      i += 1;
    }
  }
  return { nodes, nextIndex: i };
}

// markdown 全文 → Slate 块级节点数组
function mdToSlate(md) {
  const lines = String(md == null ? '' : md).split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') { i += 1; continue; }

    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push({ type: 'divider', void: true, children: [{ text: '' }] });
      i += 1;
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({ type: 'p', header: headingMatch[1].length, children: parseInline(headingMatch[2]) });
      i += 1;
      continue;
    }

    const codeMatch = line.match(/^```(\w*)$/);
    if (codeMatch) {
      const lang = codeMatch[1] || 'plaintext';
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].match(/^```\s*$/)) { codeLines.push(lines[i]); i += 1; }
      i += 1;
      blocks.push({
        type: 'block-code',
        lang,
        children: codeLines.length > 0
          ? codeLines.map((l) => ({ type: 'block-code-line', children: [{ text: l }] }))
          : [{ type: 'block-code-line', children: [{ text: '' }] }],
      });
      continue;
    }

    if (line.startsWith('> ') || line === '>') {
      while (i < lines.length && (lines[i].startsWith('> ') || lines[i] === '>')) {
        blocks.push({ type: 'block-quote', children: parseInline(lines[i].replace(/^>\s?/, '')) });
        i += 1;
      }
      continue;
    }

    if (line.startsWith('|') && line.endsWith('|')) {
      const tableLines = [];
      while (i < lines.length && lines[i].startsWith('|') && lines[i].endsWith('|')) { tableLines.push(lines[i]); i += 1; }
      const tableNode = parseTable(tableLines);
      if (tableNode) blocks.push(tableNode);
      continue;
    }

    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (imgMatch) {
      blocks.push({ type: 'img', url: imgMatch[2], children: [{ text: '' }] });
      i += 1;
      continue;
    }

    if (line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/)) {
      const listResult = parseListBlock(lines, i);
      blocks.push(...listResult.nodes);
      i = listResult.nextIndex;
      continue;
    }

    blocks.push({ type: 'p', children: parseInline(line) });
    i += 1;
  }
  return blocks;
}

module.exports = { mdToSlate, parseInline, parseTable };
