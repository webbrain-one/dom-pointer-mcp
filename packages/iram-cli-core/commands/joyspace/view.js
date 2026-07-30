'use strict';

const S = require('./shared');

// 表格类文档：URL 命中 /table//sheets/，或 page_type ∈ {10,11,18}
const SHEET_PAGE_TYPES = new Set([10, 11, 18]);

function looksLikeSheetUrl(input) {
  return /\/(?:sheets|table)\//.test(String(input));
}

// 纯 API 读元数据（仅协作文档类 /v1/pages 有效；表格类多半返回空）
async function fetchMeta(cookieRef, autoLogin, docId) {
  const r = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, `/v1/pages/${encodeURIComponent(docId)}`));
  const page = r && r.data && r.data.page;
  if (!page) return null;
  return {
    title: page.title || '(untitled)',
    page_type: page.page_type,
    type: S.PAGE_TYPE_MAP[page.page_type] || String(page.page_type),
    author: (page.author && page.author.name) || page.created_by || '-',
    created_at: page.created_at || '-',
    updated_at: page.updated_at || '-',
    team_id: page.team_id || '-',
    url: page.link || `https://joyspace.jd.com/pages/${docId}`,
  };
}

// 表格 → export xlsx → 解析为 { sheets:[{name, headers, rows}] }
async function readSheet(cookieRef, autoLogin, docId, title) {
  const buf = await S.exportSheetBuffer(cookieRef, autoLogin, docId, title);
  const { sheets } = S.xlsx.parse(buf);
  return sheets.map((s) => {
    const headers = (s.rows[0] || []).map((h, i) => (String(h).trim() || `col${i + 1}`));
    const body = s.rows.slice(1).map((r) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = r[i] !== undefined ? r[i] : ''; });
      return obj;
    });
    return { name: s.name, headers, rowCount: body.length, rows: body };
  });
}

function renderSheetText(sheets) {
  const out = [];
  sheets.forEach((s, si) => {
    if (si > 0) out.push('');
    out.push(`=== 工作表：${s.name}（${s.rowCount} 行）===`);
    out.push(s.headers.join(' | '));
    s.rows.forEach((row) => {
      out.push(s.headers.map((h) => String(row[h] === undefined ? '' : row[h]).replace(/\n/g, ' ')).join(' | '));
    });
  });
  return out.join('\n');
}

// ===== 子命令：view =====
// 表格类（/table、/sheets、page_type 10/11/18）→ 导出解析为行列；
// 协作文档 → 经浏览器抓 slate 正文；--meta-only 只读元数据。
async function cmdView(argv) {
  const {
    parsed, asJson, autoLogin, cookieRef,
  } = await S.prep(argv, { boolean: ['json', 'auto-login', 'images', 'meta-only'] });

  const rawInput = String(parsed._[0] || '').trim();
  if (!rawInput) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace view <doc-id> [--images] [--meta-only]', null, 2);
  const docId = S.extractId(rawInput);

  const meta = await fetchMeta(cookieRef, autoLogin, docId);

  // 判定是否表格类：URL 命中 / page_type 命中 / 元数据缺失（table 的 page 接口常返回空）
  const isSheet = looksLikeSheetUrl(rawInput)
    || (meta && SHEET_PAGE_TYPES.has(meta.page_type))
    || !meta;

  if (parsed['meta-only']) {
    if (!meta) return S.fail(asJson, 'network', `文档 "${docId}" 无元数据（表格类文档去掉 --meta-only 可读内容）`, null, 5);
    const { page_type, ...shown } = meta;
    const rows = Object.entries(shown).map(([field, value]) => ({ field, value }));
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }

  if (isSheet) {
    const sheets = await readSheet(cookieRef, autoLogin, docId, meta && meta.title);
    if (asJson) {
      process.stdout.write(JSON.stringify({
        ok: true, docId, type: 'sheet', meta: meta || null, sheets,
      }) + '\n');
      return 0;
    }
    const out = [];
    if (meta) out.push(`标题：${meta.title}  类型：${meta.type}  更新：${meta.updated_at}`);
    out.push(renderSheetText(sheets));
    process.stdout.write(out.join('\n') + '\n');
    return 0;
  }

  // 协作文档：浏览器读 slate 正文
  let text = '';
  let images = [];
  let tabId;
  try {
    const res = await S.openDocAndReadText(docId);
    tabId = res.tabId;
    text = res.text;
    if (parsed.images) {
      const outDir = S.resetViewImgDir();
      images = await S.fetchDocImages(tabId, outDir);
    }
  } catch (e) {
    if (e.tabId) { try { await S.sendCommand('closetab', { args: { id: e.tabId } }); } catch (_) {} }
    return S.fail(
      asJson,
      e.errorType || 'network',
      `读取正文失败：${e.message}`,
      '提示：需 dom-pointer 扩展已开启且 MCP server 在运行（iramcli browser status 可自查）',
      5,
    );
  } finally {
    if (tabId) { try { await S.sendCommand('closetab', { args: { id: tabId } }); } catch (_) {} }
  }

  if (asJson) {
    process.stdout.write(JSON.stringify({
      ok: true, docId, type: 'doc', meta, text, images,
    }) + '\n');
    return 0;
  }

  const out = [];
  out.push(`标题：${meta.title}`);
  out.push(`类型：${meta.type}  作者：${meta.author}  更新：${meta.updated_at}`);
  out.push(`链接：${meta.url}`);
  out.push('');
  out.push('=== 正文 ===');
  out.push(text || '(空)');
  if (parsed.images) {
    out.push('');
    out.push(`=== 图片（${images.length}）===`);
    images.forEach((img) => {
      if (img.path) out.push(`[${img.index}] ${img.width}x${img.height}  ${img.path}`);
      else out.push(`[${img.index}] 失败：${img.error}  ${img.src}`);
    });
  }
  process.stdout.write(out.join('\n') + '\n');
  return 0;
}

module.exports = { run: cmdView };
