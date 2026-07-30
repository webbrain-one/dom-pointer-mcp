'use strict';

// 零依赖 xlsx 读取器：Node 内置 zlib 解 ZIP + 正则提取 XML，还原每个 sheet 的行列。
const zlib = require('zlib');

// 扫 ZIP 本地文件头（signature 0x04034b50），逐条 inflate；不依赖中央目录。
function unzip(buf) {
  const files = {};
  let i = 0;
  const len = buf.length;
  while (i + 4 <= len) {
    if (buf.readUInt32LE(i) !== 0x04034b50) break;
    const flags = buf.readUInt16LE(i + 6);
    const method = buf.readUInt16LE(i + 8);
    let compSize = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extraLen = buf.readUInt16LE(i + 28);
    const nameStart = i + 30;
    const name = buf.toString('utf8', nameStart, nameStart + nameLen);
    const dataStart = nameStart + nameLen + extraLen;

    // flag bit3：size 移到数据后的 data descriptor，local header compSize=0，
    // 需扫描下一个 signature（PK\x07\x08/\x03\x04/\x01\x02）定位数据末尾。
    if ((flags & 0x08) && compSize === 0) {
      let j = dataStart;
      while (j + 4 <= len) {
        const s = buf.readUInt32LE(j);
        if (s === 0x08074b50 || s === 0x04034b50 || s === 0x02014b50) break;
        j += 1;
      }
      compSize = j - dataStart;
    }

    const comp = buf.slice(dataStart, dataStart + compSize);
    if (method === 0) files[name] = comp;
    else if (method === 8) files[name] = zlib.inflateRawSync(comp);

    i = dataStart + compSize;
    if ((flags & 0x08) && i + 4 <= len && buf.readUInt32LE(i) === 0x08074b50) i += 16;
  }
  return files;
}

function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&'); // 必须最后解 &amp;，否则 &amp;lt; 会被二次还原成 <
}

function extractTexts(chunk) {
  let out = '';
  const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(chunk)) !== null) out += m[1];
  return decodeEntities(out);
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const text = xml.toString('utf8');
  const strings = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  let m;
  while ((m = re.exec(text)) !== null) strings.push(m[1] !== undefined ? extractTexts(m[1]) : '');
  return strings;
}

function colToIndex(ref) {
  const letters = String(ref).replace(/[^A-Za-z]/g, '');
  let n = 0;
  for (let k = 0; k < letters.length; k += 1) n = n * 26 + (letters.charCodeAt(k) - 64);
  return n - 1;
}

function parseSheet(xml, sharedStrings) {
  const text = xml.toString('utf8');
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g;
  let rm;
  while ((rm = rowRe.exec(text)) !== null) {
    const body = rm[1] || '';
    const cells = {};
    let maxCol = -1;
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let seq = -1;
    while ((cm = cellRe.exec(body)) !== null) {
      const attrs = cm[1] || '';
      const inner = cm[2] || '';
      const refM = attrs.match(/\br="([A-Z]+)\d+"/);
      const ci = refM ? colToIndex(refM[1]) : (seq + 1);
      seq = ci;
      const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || 'n';
      let val = '';
      if (t === 'inlineStr') {
        val = extractTexts(inner);
      } else {
        const raw = (inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
        const dec = raw !== undefined ? decodeEntities(raw) : '';
        if (t === 's') {
          const idx = parseInt(dec, 10);
          val = Number.isNaN(idx) ? '' : (sharedStrings[idx] || '');
        } else {
          val = dec;
        }
      }
      cells[ci] = val;
      if (ci > maxCol) maxCol = ci;
    }
    const arr = [];
    for (let c = 0; c <= maxCol; c += 1) arr.push(cells[c] !== undefined ? cells[c] : '');
    rows.push(arr);
  }
  return rows;
}

function parseSheetList(files) {
  const wb = files['xl/workbook.xml'];
  if (!wb) return [];
  const wbText = wb.toString('utf8');
  const rels = files['xl/_rels/workbook.xml.rels'];
  const relMap = {};
  if (rels) {
    const relRe = /<Relationship\b([^>]*)\/?>/g;
    let r;
    while ((r = relRe.exec(rels.toString('utf8'))) !== null) {
      const a = r[1] || '';
      const id = (a.match(/\bId="([^"]+)"/) || [])[1];
      const tgt = (a.match(/\bTarget="([^"]+)"/) || [])[1];
      if (id && tgt) relMap[id] = tgt.replace(/^\//, '').replace(/^xl\//, '');
    }
  }
  const list = [];
  const sheetRe = /<sheet\b([^>]*)\/?>/g;
  let sm;
  let n = 0;
  while ((sm = sheetRe.exec(wbText)) !== null) {
    const a = sm[1] || '';
    n += 1;
    const name = (a.match(/\bname="([^"]*)"/) || [])[1];
    const rid = (a.match(/r:id="([^"]+)"/) || [])[1];
    const file = rid && relMap[rid] ? `xl/${relMap[rid]}` : `xl/worksheets/sheet${n}.xml`;
    list.push({ name: name ? decodeEntities(name) : `Sheet${n}`, file });
  }
  return list;
}

function parse(buf) {
  const files = unzip(buf);
  const sharedStrings = parseSharedStrings(files['xl/sharedStrings.xml']);
  const sheets = [];
  for (const s of parseSheetList(files)) {
    if (files[s.file]) sheets.push({ name: s.name, rows: parseSheet(files[s.file], sharedStrings) });
  }
  return { sheets };
}

module.exports = { parse, unzip, parseSharedStrings, parseSheet };
