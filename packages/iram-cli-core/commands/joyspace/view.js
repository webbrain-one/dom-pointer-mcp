'use strict';

const S = require('./shared');

// 读元数据（纯 API）
async function fetchMeta(cookieRef, autoLogin, docId) {
  const r = S.unwrap(await S.apiWithAuth(cookieRef, autoLogin, `/v1/pages/${encodeURIComponent(docId)}`));
  const page = r && r.data && r.data.page;
  if (!page) return null;
  return {
    title: page.title || '(untitled)',
    type: S.PAGE_TYPE_MAP[page.page_type] || String(page.page_type),
    author: (page.author && page.author.name) || page.created_by || '-',
    created_at: page.created_at || '-',
    updated_at: page.updated_at || '-',
    team_id: page.team_id || '-',
    url: page.link || `https://joyspace.jd.com/pages/${docId}`,
  };
}

// ===== 子命令：view =====
// 默认：经浏览器抓正文文本 + 元数据；--images 额外拉正文图片落盘；--meta-only 只读元数据
async function cmdView(argv) {
  const {
    parsed, asJson, autoLogin, cookieRef,
  } = await S.prep(argv, { boolean: ['json', 'auto-login', 'images', 'meta-only'] });

  let docId = String(parsed._[0] || '').trim();
  if (!docId) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace view <doc-id> [--images] [--meta-only]', null, 2);
  const m = docId.match(/\/(?:pages|sheets)\/([a-zA-Z0-9]+)/);
  if (m) docId = m[1];

  const meta = await fetchMeta(cookieRef, autoLogin, docId);
  if (!meta) return S.fail(asJson, 'network', `文档 "${docId}" 不存在或无权限`, null, 5);

  // --meta-only：保留旧的纯 API 元数据视图
  if (parsed['meta-only']) {
    const rows = Object.entries(meta).map(([field, value]) => ({ field, value }));
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  }

  // 默认：浏览器读正文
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
      ok: true, docId, meta, text, images,
    }) + '\n');
    return 0;
  }

  // 人读：元数据表 + 正文 + 图片路径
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
