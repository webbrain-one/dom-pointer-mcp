'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const xlsx = require('../lib/xlsx');

// 用最小 ZIP(STORE，不压缩)组装 xlsx 验证解析器；末尾放一个非本地头 signature 让 unzip 自然停止。
function zipEntry(name, content) {
  const nameBuf = Buffer.from(name, 'utf8');
  const data = Buffer.from(content, 'utf8');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0, 8);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  return Buffer.concat([header, nameBuf, data]);
}

function buildXlsx(entries) {
  const parts = Object.entries(entries).map(([n, c]) => zipEntry(n, c));
  const end = Buffer.alloc(4);
  end.writeUInt32LE(0x06054b50, 0);
  return Buffer.concat([...parts, end]);
}

test('xlsx.parse: 共享字符串/inline/数字/多 sheet/稀疏列', () => {
  const shared = '<sst><si><t>姓名</t></si><si><t>业务场景</t></si><si><t>代码研发</t></si></sst>';
  const wb = '<workbook><sheets><sheet name="表A" r:id="rId1"/><sheet name="表B" r:id="rId2"/></sheets></workbook>';
  const rels = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>';
  const sheet1 = '<worksheet><sheetData>'
    + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
    + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>42</v></c></row>'
    + '</sheetData></worksheet>';
  const sheet2 = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>内联</t></is></c></row></sheetData></worksheet>';

  const buf = buildXlsx({
    'xl/sharedStrings.xml': shared,
    'xl/workbook.xml': wb,
    'xl/_rels/workbook.xml.rels': rels,
    'xl/worksheets/sheet1.xml': sheet1,
    'xl/worksheets/sheet2.xml': sheet2,
  });

  const { sheets } = xlsx.parse(buf);
  assert.strictEqual(sheets.length, 2);
  assert.strictEqual(sheets[0].name, '表A');
  assert.deepStrictEqual(sheets[0].rows[0], ['姓名', '业务场景']);
  assert.deepStrictEqual(sheets[0].rows[1], ['代码研发', '', '42']);
  assert.strictEqual(sheets[1].name, '表B');
  assert.deepStrictEqual(sheets[1].rows[0], ['内联']);
});

test('xlsx.parse: DEFLATE 压缩条目可解 + 实体解码', () => {
  const shared = '<sst><si><t>a&amp;b&lt;c</t></si></sst>';
  const comp = zlib.deflateRawSync(Buffer.from(shared, 'utf8'));
  const nameBuf = Buffer.from('xl/sharedStrings.xml', 'utf8');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(comp.length, 18);
  header.writeUInt32LE(shared.length, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  const end = Buffer.alloc(4);
  end.writeUInt32LE(0x06054b50, 0);
  const buf = Buffer.concat([header, nameBuf, comp, end]);

  const strings = xlsx.parseSharedStrings(xlsx.unzip(buf)['xl/sharedStrings.xml']);
  assert.deepStrictEqual(strings, ['a&b<c']);
});
