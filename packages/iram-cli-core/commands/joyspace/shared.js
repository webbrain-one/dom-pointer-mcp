'use strict';

const fs = require('fs');
const path = require('path');
const { parseArgs } = require('../../lib/args');
const http = require('../../lib/http');
const auth = require('../../lib/auth');
const output = require('../../lib/output');
const config = require('../../lib/config');
const xlsx = require('../../lib/xlsx');
const { sendCommand } = require('../../lib/browser-bridge');

// ===== JoySpace 平台常量 =====
// JoySpace 与行云同为 .jd.com SSO，登录态互通；这里独立登录 joyspace.jd.com，
// 抓全量 cookie（含 focus-* 相关），存到 joyspace.jd.com 键下。
const JOYSPACE_DOMAIN = 'joyspace.jd.com';
const JOYSPACE_LOGIN_URL = 'https://joyspace.jd.com';
const REQUIRED_COOKIE = 'sso.jd.com';
const API_BASE = 'https://apijoyspace.jd.com';

const PAGE_TYPE_MAP = { 1: '文档', 10: '表格', 11: '旧版表格', 13: '文档', 15: '白板', 16: '幻灯片', 18: '多维表格' };

// create 支持的内容类型
const TYPE_CONFIG = {
  doc: { label: '文档', apiType: 'v1', pageType: 13 },
  'classic-doc': { label: '传统文档', apiType: 'v1', pageType: 1 },
  whiteboard: { label: '白板', apiType: 'v1', pageType: 15 },
  mindmap: { label: '思维导图', apiType: 'v1', pageType: 14 },
  slide: { label: '幻灯片', apiType: 'v1', pageType: 16 },
  sheet: { label: '多维表格', apiType: 'v2', pageType: 18 },
  table: { label: '表格', apiType: 'v2', pageType: 10 },
  'old-table': { label: '旧版表格', apiType: 'v2', pageType: 11 },
  folder: { label: '文件夹', apiType: 'folder' },
  meeting: { label: '会议文档', apiType: 'v1', pageType: 15 },
  weekly: { label: '工作周报', apiType: 'v1', pageType: 13, templateId: 'Hw4BatBm9E3vBzXh4vU9' },
  'product-doc': { label: '产品文档', apiType: 'v1', pageType: 13, templateId: 'LU9hdF68mG60A5dtnWIg', scene: 'cjgPrd' },
};
const VALID_TYPES = Object.keys(TYPE_CONFIG);

const EXPORT_DIR = path.join(config.HOME, 'Downloads');

// view --images 的临时图片目录：~/.iramcli/tmp/joyspace-view
// 语义"用完即删"= 每次拉图前清空旧图（图需保留到 AI Read，故不在返回后删）
const VIEW_IMG_DIR = path.join(config.BASE_DIR, 'tmp', 'joyspace-view');

function resetViewImgDir() {
  try { fs.rmSync(VIEW_IMG_DIR, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  fs.mkdirSync(VIEW_IMG_DIR, { recursive: true, mode: 0o700 });
  return VIEW_IMG_DIR;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function unwrap(payload) {
  if (payload && typeof payload === 'object' && 'session' in payload && 'data' in payload) return payload.data;
  return payload;
}

// ===== 认证 =====
async function getCookieOrThrow(allowLogin) {
  // 优先用 joyspace 自己的 cookie；没有则回退行云 cookie（SSO 互通）
  let ch = auth.getCookieHeader(JOYSPACE_DOMAIN) || auth.getCookieHeader('xingyun.jd.com');
  if (ch) return ch;
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: 'JoySpace', loginUrl: JOYSPACE_LOGIN_URL, loginCmd: 'iramcli joyspace login' }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('未检测到 JoySpace 登录态，正在打开浏览器登录（登录后自动继续，超时 120s）…\n');
  const { cookieHeader } = await auth.login({ domain: JOYSPACE_DOMAIN, loginUrl: JOYSPACE_LOGIN_URL, requiredCookie: REQUIRED_COOKIE, allCookies: true });
  return cookieHeader;
}

async function reloginOrThrow(allowLogin) {
  if (!allowLogin) {
    const e = new Error(auth.authErrorMessage({ platform: 'JoySpace', loginUrl: JOYSPACE_LOGIN_URL, loginCmd: 'iramcli joyspace login', expired: true }));
    e.errorType = 'auth';
    throw e;
  }
  process.stderr.write('JoySpace 登录态失效，正在打开浏览器重新登录…\n');
  const { cookieHeader } = await auth.login({ domain: JOYSPACE_DOMAIN, loginUrl: JOYSPACE_LOGIN_URL, requiredCookie: REQUIRED_COOKIE, allCookies: true });
  return cookieHeader;
}

// GET/POST JSON，SSO 失效识别（返回登录占位 HTML 或 302）
async function api(cookieHeader, apiPath, opts = {}) {
  const method = opts.method || 'GET';
  const url = apiPath.startsWith('http') ? apiPath : `${API_BASE}${apiPath}`;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', ...(opts.headers || {}) };
  const body = opts.body !== undefined ? JSON.stringify(opts.body) : null;
  const { text, json } = await http.request(url, { method, headers, body, cookieHeader });
  // 未登录时接口返回 HTML 占位（“请在浏览器内打开”）
  if (json == null && /请登录|请在浏览器|<h1>/i.test(text || '')) {
    throw new http.AuthError('JoySpace 登录态失效（接口返回登录占位）');
  }
  return json;
}

async function apiWithAuth(cookieRef, allowLogin, apiPath, opts) {
  try {
    return await api(cookieRef.value, apiPath, opts);
  } catch (e) {
    if (e instanceof http.AuthError) {
      cookieRef.value = await reloginOrThrow(allowLogin);
      return await api(cookieRef.value, apiPath, opts);
    }
    throw e;
  }
}

// 换取 focus-token（export 等需要）
async function getFocusToken(cookieRef, allowLogin) {
  const res = await apiWithAuth(cookieRef, allowLogin, `/v1/auth/exchangeFocusToken?_=${Date.now()}`);
  const d = (res && res.data) || unwrap(res) || {};
  const token = d.accessToken || d.access_token;
  const teamId = d.teamId || d.team_id || '00046419';
  if (!token) {
    const e = new Error('获取 focus-token 失败');
    e.errorType = 'network';
    throw e;
  }
  return { token, teamId };
}

// 触发表格导出 → 轮询 → 下载，返回 xlsx Buffer（不落盘）。view/export 共用。
async function exportSheetBuffer(cookieRef, allowLogin, docId, title) {
  const { token, teamId } = await getFocusToken(cookieRef, allowLogin);
  const focusHeaders = { 'focus-token': token, 'focus-team-id': teamId, 'focus-client': 'WEB' };
  const trig = unwrap(await apiWithAuth(cookieRef, allowLogin, '/v2/sm/export', { method: 'POST', headers: focusHeaders, body: { fileId: docId, title: title || docId, exportType: '' } }));
  if (!trig || trig.status !== 'success' || !(trig.data && trig.data.taskId)) {
    const e = new Error('导出触发失败：' + ((trig && trig.errMsg) || JSON.stringify(trig)) + '（仅表格类文档可导出；协作文档正文用 view 读、write 写）');
    e.errorType = 'network';
    throw e;
  }
  const { taskId } = trig.data;
  let downloadUrl = null;
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    await sleep(2000);
    const poll = unwrap(await apiWithAuth(cookieRef, allowLogin, '/v2/sm/getExportProcess', { method: 'POST', headers: focusHeaders, body: { fileId: docId, taskId } }));
    if (!poll || poll.status !== 'success') {
      const e = new Error('导出轮询失败：' + ((poll && poll.errMsg) || ''));
      e.errorType = 'network';
      throw e;
    }
    const progress = parseInt((poll.data && poll.data.progress) || '0', 10);
    if (progress >= 100 && poll.data && poll.data.downloadUrl) { downloadUrl = poll.data.downloadUrl; break; }
  }
  if (!downloadUrl) { const e = new Error('导出超时（180s）'); e.errorType = 'network'; throw e; }
  const resp = await fetch(downloadUrl, { redirect: 'follow' });
  if (!resp.ok) { const e = new Error(`下载失败 (HTTP ${resp.status})`); e.errorType = 'network'; throw e; }
  return Buffer.from(await resp.arrayBuffer());
}

// ===== 上传（本地文件 → JoySpace 文档）=====
// 链路（抓包实证）：
//   1) POST /v3/web-files/init      {fileSize,fileName,mimeType} → {uploadId,partCount,partSize,partInfos[],pageType}
//   2) PUT  <partInfos[i].uploadUrl> (headers 由 init 下发) 直传分片字节 → 响应头 X-Wps3-Info-Token
//   3) POST /v3/web-files/complete  {uploadId,parts:[{partNumber,storeResponseInfos:[{name,value:token}]}]} → {fileId}
//   4) POST /v2/pages               {title,pageType,partCount,uploadId,partSize,partInfos,
//                                    storeResponseHeaderKeys:["X-Wps3-Info-Token"],folderId,teamId,pageId:"",relateFileId} → {id,editUrl}
// pageType 由 init 服务端按文件类型下发，CLI 全程透传，无需本地映射。

// JoySpace 上传入口仅接受 Office 文档（Word/Excel/PPT，新旧格式），
// 上传后转为 WPS weboffice 在线文档。PDF/图片/纯文本走的是别的入口，此处不支持。
const MIME_MAP = {
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
};

function guessMime(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  return MIME_MAP[ext] || null;
}

const STORE_HEADER_KEY = 'X-Wps3-Info-Token';

// 上传单个本地文件，返回 { id, title, editUrl, url, fileId }
async function uploadFile(cookieRef, allowLogin, { filePath, teamId, folderId, title }) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    const e = new Error(`文件不存在或不是普通文件：${filePath}`);
    e.errorType = 'args';
    throw e;
  }
  const buf = fs.readFileSync(filePath);
  const fileName = path.basename(filePath);
  const mimeType = guessMime(fileName);
  if (!mimeType) {
    const e = new Error(`不支持的文件类型：${path.extname(fileName) || fileName}。JoySpace 上传仅支持 Office 文档（.doc/.docx/.xls/.xlsx/.ppt/.pptx）`);
    e.errorType = 'args';
    throw e;
  }

  // 1) init
  const init = unwrap(await apiWithAuth(cookieRef, allowLogin, '/v3/web-files/init', {
    method: 'POST',
    body: { fileSize: buf.length, fileName, mimeType },
  }));
  if (!init || init.status !== 'success' || !init.data || !init.data.uploadId) {
    const msg = (init && (init.errMsg || init.error)) || JSON.stringify(init);
    const e = new Error(`init 失败：${msg}（仅支持 Office 文档：.doc/.docx/.xls/.xlsx/.ppt/.pptx）`);
    e.errorType = 'network';
    throw e;
  }
  const { uploadId, partSize, partInfos } = init.data;
  const pageType = init.data.pageType;
  const partCount = init.data.partCount || (partInfos ? partInfos.length : 1);
  if (!Array.isArray(partInfos) || partInfos.length === 0) {
    const e = new Error('init 未返回分片上传地址（partInfos 为空）');
    e.errorType = 'network';
    throw e;
  }

  // 2) 逐分片 PUT 直传到对象存储；收集每片响应头的 X-Wps3-Info-Token
  const parts = [];
  for (const info of partInfos) {
    const partNumber = info.partNumber;
    const start = (partNumber - 1) * partSize;
    const chunk = buf.subarray(start, Math.min(start + partSize, buf.length));
    // eslint-disable-next-line no-await-in-loop
    const resp = await fetch(info.uploadUrl, {
      method: 'PUT',
      headers: info.headers || {},
      body: chunk,
    });
    if (!resp.ok) {
      const e = new Error(`分片 ${partNumber} 上传失败（HTTP ${resp.status}）`);
      e.errorType = 'network';
      throw e;
    }
    const token = resp.headers.get(STORE_HEADER_KEY) || resp.headers.get(STORE_HEADER_KEY.toLowerCase());
    if (!token) {
      const e = new Error(`分片 ${partNumber} 未返回 ${STORE_HEADER_KEY} 响应头`);
      e.errorType = 'network';
      throw e;
    }
    parts.push({ partNumber, storeResponseInfos: [{ name: STORE_HEADER_KEY, value: token }] });
  }

  // 3) complete → fileId
  const done = unwrap(await apiWithAuth(cookieRef, allowLogin, '/v3/web-files/complete', {
    method: 'POST',
    body: { uploadId, parts },
  }));
  if (!done || done.status !== 'success' || !done.data || !done.data.fileId) {
    const e = new Error('complete 失败：' + ((done && (done.errMsg || done.error)) || JSON.stringify(done)));
    e.errorType = 'network';
    throw e;
  }
  const fileId = done.data.fileId;

  // 4) 建文档页并关联文件
  const page = unwrap(await apiWithAuth(cookieRef, allowLogin, '/v2/pages', {
    method: 'POST',
    body: {
      title: title || fileName,
      pageType,
      partCount,
      uploadId,
      partSize,
      partInfos,
      storeResponseHeaderKeys: [STORE_HEADER_KEY],
      folderId: folderId || 'root',
      teamId: teamId || 'root',
      pageId: '',
      relateFileId: fileId,
    },
  }));
  if (!page || page.status !== 'success' || !page.data || !page.data.id) {
    const e = new Error('建文档页失败：' + ((page && (page.errMsg || page.error)) || JSON.stringify(page)));
    e.errorType = 'network';
    throw e;
  }
  const id = page.data.id;
  return {
    id,
    fileId,
    title: page.data.title || title || fileName,
    editUrl: page.data.editUrl || '',
    url: `https://joyspace.jd.com/pages/${id}`,
  };
}

// ===== 参数前置 =====
async function prep(argv, spec) {
  const parsed = parseArgs(argv, spec);
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const cookieRef = { value: await getCookieOrThrow(autoLogin) };
  return { parsed, asJson, autoLogin, cookieRef };
}

function extractTeamId(input) {
  if (!input) return { teamId: '', folderId: '' };
  const trimmed = input.trim().replace(/\/$/, '');
  if (trimmed.startsWith('http')) {
    const m = trimmed.match(/\/teams\/([^/]+)(?:\/([^/?]+))?/);
    if (m) return { teamId: m[1], folderId: m[2] || '' };
    return { teamId: trimmed.split('/').pop(), folderId: '' };
  }
  return { teamId: trimmed, folderId: '' };
}

function safeFileName(s) {
  return String(s).replace(/[/\\:*?"<>|]/g, '_').slice(0, 100) || 'export';
}

function extractId(input) {
  if (!input) return '';
  const str = String(input).trim();
  const m = str.match(/\/(?:pages|sheets|slides|table|documents|folder)\/([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  const m2 = str.match(/\/([A-Za-z0-9_-]{10,})(?:\?|$)/);
  if (m2) return m2[1];
  return str;
}

// ===== 浏览器读正文（经 dom-pointer 扩展 CDP）=====
// JoySpace 协作文档正文走 WebSocket OT 协同 + Slate 渲染，纯 API 读不到；
// 但渲染后 DOM 里的 [data-slate-editor=true] 就是完整正文，用浏览器桥接读它。
const SLATE_SELECTOR = '[data-slate-editor=true]';

// 清洗 Slate innerText：去零宽字符(U+FEFF)、把列表编号占位 "1.$ "/"a.$ " 还原为 "1. "/"a. "
function cleanSlateText(raw) {
  return String(raw || '')
    .replace(/\uFEFF/g, '')
    .replace(/([0-9a-zA-Z]+)\.\$\s*/g, '$1. ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// 在目标 tab 打开文档、等 slate 渲染、返回 { tabId, text }
async function openDocAndReadText(docId) {
  const url = `https://joyspace.jd.com/pages/${encodeURIComponent(docId)}`;
  const tab = await sendCommand('newtab', { args: { url } });
  const tabId = tab && tab.id;
  if (typeof tabId !== 'number') {
    const e = new Error('打开文档失败：无法创建浏览器标签（dom-pointer 扩展是否已开启？）');
    e.errorType = 'network';
    throw e;
  }
  // 等待 slate 正文出现（最多 ~15s）
  try {
    await sendCommand('waitfor', { tabId, args: { selector: SLATE_SELECTOR, timeoutMs: 15000 } });
  } catch (_) {
    const e = new Error('正文渲染超时：未找到 slate 编辑器（可能无权限、非文档类型或需登录）');
    e.errorType = 'network';
    e.tabId = tabId;
    throw e;
  }
  const expr = `(function(){var el=document.querySelector('${SLATE_SELECTOR}');return el?el.innerText:'';})()`;
  const raw = await sendCommand('evaluate', { tabId, args: { expression: expr } });
  return { tabId, text: cleanSlateText(raw) };
}

// 抓正文里所有 <img>（跳过 storage.360buyimg 图标类），页面内 fetch→base64→落盘
async function fetchDocImages(tabId, outDir) {
  // 图片懒加载：先滚到底触发加载，再等图片解码完成
  await sendCommand('evaluate', {
    tabId,
    args: {
      expression: '(async function(){var h=document.scrollingElement||document.body;'
        + 'for(var y=0;y<=h.scrollHeight;y+=800){window.scrollTo(0,y);'
        + 'await new Promise(function(r){setTimeout(r,150);});}'
        + 'window.scrollTo(0,0);'
        + 'await Promise.all(Array.from(document.images).map(function(i){return i.decode?i.decode().catch(function(){}):null;}));'
        + 'return document.images.length;})()',
    },
  });
  const listExpr = `JSON.stringify(Array.from(document.querySelector('${SLATE_SELECTOR}').querySelectorAll('img'))`
    + `.map(function(i){return {src:i.src,w:i.naturalWidth,h:i.naturalHeight};})`
    + `.filter(function(x){return x.src&&x.src.indexOf('storage.360buyimg')<0&&x.w>32&&x.h>32;}))`;
  const listRaw = await sendCommand('evaluate', { tabId, args: { expression: listExpr } });
  let imgs = [];
  try { imgs = JSON.parse(listRaw || '[]'); } catch (_) { imgs = []; }
  const saved = [];
  for (let idx = 0; idx < imgs.length; idx += 1) {
    const { src, w, h } = imgs[idx];
    const dataExpr = `(async function(){try{var r=await fetch(${JSON.stringify(src)});`
      + `var b=await r.blob();var d=await new Promise(function(res){var fr=new FileReader();`
      + `fr.onload=function(){res(fr.result);};fr.readAsDataURL(b);});return d;}catch(e){return 'ERR:'+e.message;}})()`;
    // eslint-disable-next-line no-await-in-loop
    const dataUrl = await sendCommand('evaluate', { tabId, args: { expression: dataExpr } });
    if (!dataUrl || String(dataUrl).startsWith('ERR:')) {
      saved.push({ index: idx + 1, src, error: String(dataUrl || 'fetch 失败') });
      continue;
    }
    const m = String(dataUrl).match(/^data:image\/(\w+);base64,(.+)$/);
    if (!m) { saved.push({ index: idx + 1, src, error: '非图片数据' }); continue; }
    const file = path.join(outDir, `joyspace_img_${idx + 1}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
    fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
    saved.push({ index: idx + 1, src, width: w, height: h, path: file });
  }
  return saved;
}

// ===== 浏览器写正文（经 dom-pointer 扩展 CDP）=====
// JoySpace 协作文档正文走 WebSocket OT 协同 + Slate 受控编辑器，无纯 REST 写入接口。
// 但从客户端 Slate 实例（React Fiber memoizedProps.editor）下手，直接 apply insert_node
// 改数据模型，OT 会自动把改动同步到协同后端 —— 真机验证过（改动能从服务端 API 读回）。
//
// 关键健壮性技巧（真机验证踩坑得来）：
//   1) tabId 不稳定：文档页加载/后台刷新会让扩展记录的 tabId 失效 → 不缓存 tabId，
//      newtab 拿到后立即用；失效时靠 sendCommand 自身的重试兜底。
//   2) 编辑器渲染抖动：页面在“有编辑器/空窗”之间抖动 → 把等待轮询放进注入的 JS 里
//      （页面内 setTimeout 循环找 editor），而不是靠外层多次 evaluate。

// 在目标文档打开 tab、页面内轮询拿到 Slate 实例、把 slateNodes 插入到 position。
// position: 'end'（默认，末尾）/ 'start'（标题后）/ 数字（插入到该块索引前，>=1）。
// 返回 { tabId, before, after }。
async function openDocAndInsertNodes(docId, slateNodes, position) {
  const url = `https://joyspace.jd.com/pages/${encodeURIComponent(docId)}`;
  const tab = await sendCommand('newtab', { args: { url } });
  const tabId = tab && tab.id;
  if (typeof tabId !== 'number') {
    const e = new Error('打开文档失败：无法创建浏览器标签（dom-pointer 扩展是否已开启？）');
    e.errorType = 'network';
    throw e;
  }

  const nodesJson = JSON.stringify(slateNodes);
  const posJson = JSON.stringify(position == null ? 'end' : String(position));
  // 单次 evaluate：内部轮询等 editor 就绪（最多 ~20s），再遍历 fiber 拿 Slate 实例、
  // 按 position 计算插入点、逐个 apply insert_node。全程在页面内完成，规避 tabId 抖动。
  const expr = `(async () => {    function findEditor() {
      var sels = ['.sl-editor-container .slate-editor', '.slate-editor', '[data-slate-editor=true]'];
      for (var s = 0; s < sels.length; s++) {
        var nodes = document.querySelectorAll(sels[s]);
        for (var n = 0; n < nodes.length; n++) {
          var el = nodes[n];
          var fk = Object.keys(el).find(function(k){return k.indexOf('__reactFiber')===0||k.indexOf('__reactInternalInstance')===0;});
          if (!fk) continue;
          var fiber = el[fk];
          for (var i = 0; i < 60 && fiber; i++) {
            if (fiber.memoizedProps && fiber.memoizedProps.editor && fiber.memoizedProps.editor.children) return fiber.memoizedProps.editor;
            fiber = fiber.return;
          }
        }
      }
      return null;
    }
    if (/login|sso|authme/i.test(location.href)) return JSON.stringify({ ok:false, reason:'not-logged-in' });
    var ed = null;
    for (var t = 0; t < 40; t++) { ed = findEditor(); if (ed) break; await new Promise(function(r){setTimeout(r,500);}); }
    if (!ed) return JSON.stringify({ ok:false, reason:'editor-not-ready' });
    if (typeof ed.apply !== 'function') return JSON.stringify({ ok:false, reason:'no-apply' });
    var nodes = ${nodesJson};
    var pos = ${posJson};
    var total = ed.children.length;
    var insertAt;
    if (pos === 'start') insertAt = Math.min(1, total);
    else if (pos === 'end') insertAt = total;
    else { var p = parseInt(pos, 10); insertAt = isNaN(p) ? total : Math.max(1, Math.min(p, total)); }
    try {
      for (var k = 0; k < nodes.length; k++) ed.apply({ type:'insert_node', path:[insertAt + k], node: nodes[k] });
    } catch (e) { return JSON.stringify({ ok:false, reason:'apply-failed: ' + e.message }); }
    return JSON.stringify({ ok:true, before: total, after: ed.children.length });
  })()`;

  // 文档页初次加载会有 1-2 次导航（登录态刷新 / SPA 路由），会销毁 evaluate 的执行上下文
  // （报 "Execution context was destroyed"）。故：先等页面稳定，再对“上下文销毁/无返回”重试。
  // apply insert_node 非幂等，但重试仅发生在“上下文销毁 → 注入根本没执行成功”时，安全。
  async function runInject() {
    const raw = await sendCommand('evaluate', { tabId, args: { expression: expr } });
    try { return JSON.parse(raw); } catch (_) { return null; }
  }

  await sleep(2500);
  let result = null;
  let lastReason = '';
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      result = await runInject();
    } catch (e) {
      // 上下文销毁属可重试（注入未落地）；其它 evaluate 错误直接抛。
      if (/context was destroyed|context destroyed|no tab with given id/i.test(e.message || '')) {
        lastReason = e.message;
        await sleep(1500);
        continue;
      }
      e.tabId = tabId;
      throw e;
    }
    if (result && result.ok) return { tabId, before: result.before, after: result.after };
    // 页面还在刷新时可能返回 null 或 editor-not-ready，短等再试
    if (!result || result.reason === 'editor-not-ready') {
      lastReason = (result && result.reason) || '无返回';
      await sleep(1500);
      continue;
    }
    break; // not-logged-in / no-apply / apply-failed 等确定性失败，不重试
  }

  const reasonMap = {
    'not-logged-in': '浏览器未登录 JoySpace（请在扩展所在浏览器手动登录一次）',
    'editor-not-ready': '编辑器多次尝试仍未就绪（可能无权限编辑、非文档类型或加载失败）',
    'no-apply': '未拿到可写的 Slate 编辑器实例',
  };
  const reason = result ? result.reason : (lastReason || '注入无返回');
  const e = new Error(reasonMap[reason] || `注入失败：${reason}`);
  e.errorType = 'network';
  e.tabId = tabId;
  throw e;
}

// ===== 输出辅助 =====
function emitRows(asJson, { columns, rows }) {
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, count: rows.length, rows }) + '\n');
    return 0;
  }
  const cols = columns.map((name) => ({ name }));
  process.stdout.write(output.renderTable({ columns: cols, rows }, { style: 'horizontal' }));
  process.stdout.write('\n');
  return 0;
}

function fail(asJson, errorType, message, detail, code) {
  if (asJson) process.stdout.write(JSON.stringify({ ok: false, errorType, message, detail: detail || null }) + '\n');
  else process.stderr.write(`错误：${message}\n`);
  return code;
}

function failFromErr(asJson, e) {
  const type = e.errorType || 'network';
  const code = type === 'args' ? 2 : type === 'auth' ? 3 : type === 'sql' ? 4 : 5;
  return fail(asJson, type, e.message, e.detail || null, code);
}

module.exports = {
  fs,
  path,
  parseArgs,
  http,
  auth,
  output,
  config,
  JOYSPACE_DOMAIN,
  JOYSPACE_LOGIN_URL,
  REQUIRED_COOKIE,
  API_BASE,
  PAGE_TYPE_MAP,
  TYPE_CONFIG,
  VALID_TYPES,
  EXPORT_DIR,
  VIEW_IMG_DIR,
  resetViewImgDir,
  sleep,
  unwrap,
  getCookieOrThrow,
  reloginOrThrow,
  api,
  apiWithAuth,
  getFocusToken,
  exportSheetBuffer,
  guessMime,
  uploadFile,
  xlsx,
  prep,
  extractTeamId,
  safeFileName,
  extractId,
  SLATE_SELECTOR,
  cleanSlateText,
  openDocAndReadText,
  openDocAndInsertNodes,
  fetchDocImages,
  sendCommand,
  emitRows,
  fail,
  failFromErr,
};
