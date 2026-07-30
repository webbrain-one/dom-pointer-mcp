'use strict';

const S = require('./shared');
const { mdToSlate } = require('./md-to-slate');

// ===== 子命令：write =====
// 把 markdown 正文写入已存在的协作文档（末尾追加，或 --position 指定位置）。
// 依赖 dom-pointer 扩展驱动浏览器，且该浏览器需已登录 JoySpace。
// 纯 API 无写正文接口，故经浏览器拿 Slate 实例 apply insert_node（OT 自动同步服务端）。
async function cmdWrite(argv) {
  const {
    parsed, asJson, autoLogin, cookieRef,
  } = await S.prep(argv, {
    string: ['content', 'file', 'position'],
    boolean: ['json', 'auto-login'],
  });
  // cookieRef 仅用于触发登录态自检（写正文本身走浏览器，不用 cookie），此处消费以免 lint 未用告警。
  void cookieRef; void autoLogin;

  const rawInput = String(parsed._[0] || '').trim();
  if (!rawInput) return S.fail(asJson, 'args', '缺少文档 ID。用法：iramcli joyspace write <doc-id> --content <markdown> | --file <path>', null, 2);
  const docId = S.extractId(rawInput);

  let md = '';
  if (parsed.file) {
    const fp = String(parsed.file).trim();
    if (!S.fs.existsSync(fp) || !S.fs.statSync(fp).isFile()) {
      return S.fail(asJson, 'args', `文件不存在：${fp}`, null, 2);
    }
    md = S.fs.readFileSync(fp, 'utf8');
  } else if (parsed.content != null) {
    // 命令行 --content 里的字面 \n 还原为换行（与 deeptest/edit 惯例一致）
    md = String(parsed.content).replace(/\\n/g, '\n');
  } else {
    return S.fail(asJson, 'args', '缺少内容。用 --content <markdown> 或 --file <path> 提供正文', null, 2);
  }

  const position = String(parsed.position || 'end').trim() || 'end';
  const nodes = mdToSlate(md);
  if (nodes.length === 0) return S.fail(asJson, 'args', 'markdown 解析后无内容可写', null, 2);

  let tabId;
  try {
    const res = await S.openDocAndInsertNodes(docId, nodes, position);
    tabId = res.tabId;
    // 留出时间让 OT 把改动同步到协同后端（真机验证 ~2-4s 足够）
    await S.sleep(3000);
    const rows = [
      { field: 'status', value: '✅ 正文已写入' },
      { field: 'doc', value: `https://joyspace.jd.com/pages/${docId}` },
      { field: 'blocks_added', value: String(res.after - res.before) },
      { field: 'position', value: position },
    ];
    return S.emitRows(asJson, { columns: ['field', 'value'], rows });
  } catch (e) {
    if (e.tabId) tabId = e.tabId;
    return S.fail(
      asJson,
      e.errorType || 'network',
      `写入正文失败：${e.message}`,
      '提示：需 dom-pointer 扩展已开启、MCP server 在运行，且该浏览器已登录 JoySpace（iramcli browser status 可自查）',
      5,
    );
  } finally {
    if (tabId) { try { await S.sendCommand('closetab', { args: { id: tabId } }); } catch (_) { /* ignore */ } }
  }
}

module.exports = { run: cmdWrite };
