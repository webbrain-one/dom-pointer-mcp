'use strict';

const S = require('./shared');

// ===== 子命令：template =====
async function tplGet(cookieRef, autoLogin, p) { return S.apiWithAuth(cookieRef, autoLogin, p); }
async function tplPost(cookieRef, autoLogin, p, body) { return S.apiWithAuth(cookieRef, autoLogin, p, { method: 'POST', body }); }
async function tplSubcats(cookieRef, autoLogin, parentId) {
  const r = await tplGet(cookieRef, autoLogin, `/v3/templates/listCategories?parentId=${parentId}`);
  return (r && r.data && r.data.categories) || [];
}
async function tplAllTemplates(cookieRef, autoLogin, categoryId, limit) {
  let all = [], start = 0, hasNext = true;
  while (hasNext && all.length < limit) {
    const r = await tplPost(cookieRef, autoLogin, `/v3/templates/listTemplate`, { categoryId, start, length: 50 });
    const batch = (r && r.data && r.data.templates) || [];
    all = all.concat(batch);
    hasNext = r && r.data && r.data.hasNext === true;
    start += 50;
  }
  return all.slice(0, limit);
}
function tplRow(t, i, sub) {
  return { rank: i + 1, name: t.title || '-', subcategory: sub || (t.categories || []).map((c) => c.categoryName).join(' > ') || '-', contributor: (t.contributorInfo && t.contributorInfo.name) || '-', usage: t.useAmount != null ? String(t.useAmount) : '-', url: t.pageLink || '-' };
}
const TPL_COLS = ['rank', 'name', 'subcategory', 'contributor', 'usage', 'url'];

async function cmdTemplate(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv, { string: ['title', 'limit'], boolean: ['json', 'auto-login'] });
  const input = String(parsed._[0] || '').trim();
  const limit = Math.min(Math.max(parseInt(parsed.limit, 10) || 50, 1), 200);

  if (input.toLowerCase() === 'use') {
    const nameOrId = String(parsed._[1] || '').trim();
    if (!nameOrId) return S.fail(asJson, 'args', 'use 需要模板名或ID：iramcli joyspace template use <模板名> [--title 标题]', null, 2);
    let templateId = null, templateTitle = parsed.title || null;
    if (/^[a-zA-Z0-9]{16,}$/.test(nameOrId)) templateId = nameOrId;
    else {
      const sn = nameOrId.toLowerCase();
      let found = null;
      const rec = await tplPost(cookieRef, autoLogin, `/v3/templates/recommendTemplate`, { start: 0, length: 100 });
      const recT = (rec && rec.data && rec.data.templates) || [];
      found = recT.find((t) => (t.title || '').toLowerCase() === sn) || recT.find((t) => (t.title || '').toLowerCase().includes(sn));
      if (!found) {
        const rc = await tplPost(cookieRef, autoLogin, `/v3/templates/recentUseTemplate`, { start: 0, length: 100 });
        const rcT = (rc && rc.data && rc.data.templates) || [];
        found = rcT.find((t) => (t.title || '').toLowerCase() === sn) || rcT.find((t) => (t.title || '').toLowerCase().includes(sn));
      }
      if (!found) {
        const cr = await tplGet(cookieRef, autoLogin, `/v3/templates/listCategories?`);
        const cats = (cr && cr.data && cr.data.categories) || [];
        for (const cat of cats) {
          if (found) break;
          for (const sub of await tplSubcats(cookieRef, autoLogin, cat.categoryId)) {
            if (found) break;
            const ts = await tplAllTemplates(cookieRef, autoLogin, sub.categoryId, 200);
            found = ts.find((t) => (t.title || '').toLowerCase() === sn) || ts.find((t) => (t.title || '').toLowerCase().includes(sn));
          }
        }
      }
      if (!found) return S.fail(asJson, 'network', `未找到模板 "${nameOrId}"`, null, 5);
      templateId = found.id;
      if (!templateTitle) templateTitle = found.title;
    }
    const docTitle = templateTitle || '未命名文档';
    const cr = await tplPost(cookieRef, autoLogin, `/v1/pages`, { title: docTitle, type: 'doc', templateId });
    const newId = (cr && cr.data && cr.data.id) || (cr && cr.id);
    if (!newId || cr.status === 'failed') return S.fail(asJson, 'network', '用模板创建失败：' + ((cr && cr.errMsg) || ''), null, 5);
    return S.emitRows(asJson, { columns: ['field', 'value'], rows: [{ field: 'status', value: '✅ 已用模板创建' }, { field: 'title', value: docTitle }, { field: 'url', value: `https://joyspace.jd.com/pages/${newId}` }] });
  }

  if (input.toLowerCase() === 'recent' || input.toLowerCase() === 'recommend') {
    const ep = input.toLowerCase() === 'recent' ? 'recentUseTemplate' : 'recommendTemplate';
    const r = await tplPost(cookieRef, autoLogin, `/v3/templates/${ep}`, { start: 0, length: limit });
    const ts = (r && r.data && r.data.templates) || [];
    if (!ts.length) return S.fail(asJson, 'network', input.toLowerCase() === 'recent' ? '没有最近使用的模板' : '没有推荐模板', null, 5);
    return S.emitRows(asJson, { columns: TPL_COLS, rows: ts.slice(0, limit).map((t, i) => tplRow(t, i)) });
  }

  const catR = await tplGet(cookieRef, autoLogin, `/v3/templates/listCategories?`);
  const categories = (catR && catR.data && catR.data.categories) || [];

  if (!input) {
    if (!categories.length) return S.fail(asJson, 'network', '未找到模板分类', null, 5);
    const rows = [];
    for (let i = 0; i < categories.length; i++) {
      const subs = await tplSubcats(cookieRef, autoLogin, categories[i].categoryId);
      rows.push({ rank: i + 1, name: categories[i].categoryName, subcategory: subs.map((s) => s.categoryName).join(', ') || '-', contributor: '-', usage: `${subs.length} 个子类`, url: `iramcli joyspace template ${categories[i].categoryName}` });
    }
    return S.emitRows(asJson, { columns: TPL_COLS, rows });
  }

  const parts = input.split('/');
  const mainInput = parts[0].trim().toLowerCase();
  const subInput = parts.length > 1 ? parts[1].trim().toLowerCase() : '';
  const matchedCat = categories.find((c) => (c.categoryName || '').toLowerCase() === mainInput) || categories.find((c) => (c.categoryName || '').toLowerCase().includes(mainInput));

  if (matchedCat) {
    const subs = await tplSubcats(cookieRef, autoLogin, matchedCat.categoryId);
    if (subInput) {
      const ms = subs.find((s) => (s.categoryName || '').toLowerCase() === subInput) || subs.find((s) => (s.categoryName || '').toLowerCase().includes(subInput));
      if (!ms) return S.fail(asJson, 'network', `"${matchedCat.categoryName}" 下无子类 "${subInput}"`, null, 5);
      const ts = await tplAllTemplates(cookieRef, autoLogin, ms.categoryId, limit);
      if (!ts.length) return S.fail(asJson, 'network', `"${ms.categoryName}" 下没有模板`, null, 5);
      return S.emitRows(asJson, { columns: TPL_COLS, rows: ts.map((t, i) => tplRow(t, i, ms.categoryName)) });
    }
    if (!subs.length) return S.fail(asJson, 'network', `分类 "${matchedCat.categoryName}" 下没有子类`, null, 5);
    const rows = [];
    for (let i = 0; i < subs.length; i++) {
      const ts = await tplAllTemplates(cookieRef, autoLogin, subs[i].categoryId, 100);
      rows.push({ rank: i + 1, name: subs[i].categoryName, subcategory: matchedCat.categoryName, contributor: '-', usage: `${ts.length} 个模板`, url: `iramcli joyspace template ${matchedCat.categoryName}/${subs[i].categoryName}` });
    }
    return S.emitRows(asJson, { columns: TPL_COLS, rows });
  }

  // 匹配子类
  for (const cat of categories) {
    const subs = await tplSubcats(cookieRef, autoLogin, cat.categoryId);
    const ms = subs.find((s) => (s.categoryName || '').toLowerCase() === mainInput) || subs.find((s) => (s.categoryName || '').toLowerCase().includes(mainInput));
    if (ms) {
      const ts = await tplAllTemplates(cookieRef, autoLogin, ms.categoryId, limit);
      if (!ts.length) return S.fail(asJson, 'network', `"${ms.categoryName}" 下没有模板`, null, 5);
      return S.emitRows(asJson, { columns: TPL_COLS, rows: ts.map((t, i) => tplRow(t, i, ms.categoryName)) });
    }
  }
  return S.fail(asJson, 'network', `未找到匹配 "${input}" 的分类或子类`, null, 5);
}

module.exports = { run: cmdTemplate };
