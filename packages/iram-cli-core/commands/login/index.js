'use strict';

// iramcli login —— 全局登录：一条命令检查/补齐所有域的登录态。
//
// 流程：
//   1) 遍历认证域注册表，判断每个域是否已具备可用登录态（含复用 SSO）。
//   2) 对缺失的域，尝试用 dom-pointer 扩展（browser navigate）在用户当前浏览器打开登录页，
//      由扩展的 cookie-sync 自动把登录态同步落盘到 ~/.iramcli/cookies.json；轮询直到出现或超时。
//   3) 若扩展/服务不可用（browser 调不通），则打印所有未认证域的登录 URL，提示手动复制到浏览器登录。
//   4) 最终展示所有域登录结果表。

const config = require('../../lib/config');
const auth = require('../../lib/auth');
const output = require('../../lib/output');
const { parseArgs } = require('../../lib/args');
const { renderDomainHelp } = require('../../lib/help');
const { AUTH_DOMAINS, isAuthed } = require('../../lib/domains');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

const getCH = (d) => auth.getCookieHeader(d);

// 计算各域当前认证情况
function evaluate() {
  const authed = [];
  const missing = [];
  for (const d of AUTH_DOMAINS) {
    const r = isAuthed(d, getCH);
    (r.authed ? authed : missing).push({ domain: d, via: r.via });
  }
  return { authed, missing };
}

// 尝试在用户浏览器打开登录页（经 dom-pointer 扩展）。返回 true=扩展可用并已发起打开。
async function openViaExtension(urls) {
  const { sendCommand } = require('../../lib/browser-bridge');
  // 每个登录页都用 newtab 新开标签：不覆盖用户当前页，不依赖 attach 会话，最可靠。
  const opened = [];
  for (const url of urls) {
    const r = await sendCommand('newtab', { args: { url } });
    opened.push({ url, tabId: r && r.id });
  }
  return opened;
}

function printManual(missing) {
  process.stderr.write('\n以下域尚未登录，请在浏览器中打开对应链接并登录（登录后 dom-pointer 扩展会自动同步 cookie；或用各域的 login 命令）：\n\n');
  const seen = new Set();
  for (const m of missing) {
    const d = m.domain;
    if (seen.has(d.loginUrl)) continue;
    seen.add(d.loginUrl);
    process.stderr.write(`  · ${d.name}\n    ${d.loginUrl}\n    单独登录：${d.loginCmd}\n\n`);
  }
}

function resultRows() {
  return AUTH_DOMAINS.map((d) => {
    const r = isAuthed(d, getCH);
    const st = auth.getStatus(d.storeDomain);
    return {
      域: d.name,
      登录态: r.authed ? (r.via === 'self' ? '已登录' : `复用(${r.via})`) : '未登录',
      cookie域: d.storeDomain,
      抓取时间: st.capturedAtText || '-',
    };
  });
}

function printResultTable(asJson) {
  if (asJson) {
    const rows = AUTH_DOMAINS.map((d) => {
      const r = isAuthed(d, getCH);
      const st = auth.getStatus(d.storeDomain);
      return { key: d.key, name: d.name, authed: r.authed, via: r.via, storeDomain: d.storeDomain, capturedAt: st.capturedAt || null };
    });
    const allAuthed = rows.every((r) => r.authed);
    process.stdout.write(JSON.stringify({ ok: allAuthed, count: rows.length, authedCount: rows.filter((r) => r.authed).length, rows }) + '\n');
    return allAuthed;
  }
  const rows = resultRows();
  const columns = ['域', '登录态', 'cookie域', '抓取时间'].map((name) => ({ name }));
  process.stdout.write('\n登录结果：\n' + output.renderTable({ columns, rows }, { style: 'horizontal' }) + '\n');
  const done = rows.filter((r) => r.登录态 !== '未登录').length;
  process.stdout.write(`\n共 ${rows.length} 个域，已登录 ${done} 个，未登录 ${rows.length - done} 个。\n`);
  return done === rows.length;
}

async function run(argv) {
  const parsed = parseArgs(argv, { string: ['timeout'], boolean: ['json'] });
  const asJson = !!parsed.json;

  if (parsed._[0] === 'help' || parsed.help) {
    process.stderr.write(renderDomainHelp({
      title: 'iramcli login —— 全局登录：检查并补齐所有域登录态',
      commands: [
        { usage: 'login [--timeout <秒>] [--json]', desc: '检查所有域登录态；缺失的域经 dom-pointer 扩展在浏览器打开登录页并轮询同步，扩展不可用则打印登录 URL' },
      ],
      notes: [
        '优先靠 dom-pointer 扩展的 cookie-sync 自动同步登录态（需在扩展 popup 开启 cookie 同步）；',
        '扩展/服务不可用时，会打印各未认证域的登录 URL，复制到浏览器登录即可，或用各域 login 命令。',
        '--timeout 轮询等待秒数（默认 120）。',
      ],
    }));
    return 0;
  }

  config.loadConfig();
  const timeoutSec = parsed.timeout ? Number(parsed.timeout) : 120;

  const { missing } = evaluate();
  if (missing.length === 0) {
    if (!asJson) process.stderr.write('所有域均已登录。\n');
    return printResultTable(asJson) ? 0 : 0;
  }

  // 去重待打开的登录页（多个域可能共享 loginUrl / storeDomain）
  const openList = [];
  const seenUrl = new Set();
  for (const m of missing) {
    if (seenUrl.has(m.domain.loginUrl)) continue;
    seenUrl.add(m.domain.loginUrl);
    openList.push(m.domain);
  }

  if (!asJson) {
    process.stderr.write(`检测到 ${missing.length} 个域未登录：${missing.map((m) => m.domain.name).join('、')}\n`);
    process.stderr.write('尝试通过 dom-pointer 扩展在你的浏览器打开登录页…\n');
  }

  let extOk = false;
  try {
    await openViaExtension(openList.map((d) => d.loginUrl));
    extOk = true;
  } catch (e) {
    extOk = false;
    if (!asJson) process.stderr.write(`扩展不可用（${e.message}）。\n`);
  }

  if (!extOk) {
    if (asJson) {
      const rows = missing.map((m) => ({ key: m.domain.key, name: m.domain.name, loginUrl: m.domain.loginUrl, loginCmd: m.domain.loginCmd }));
      process.stdout.write(JSON.stringify({ ok: false, errorType: 'extension-unavailable', message: '扩展/服务不可用，请手动登录以下域', missing: rows }) + '\n');
      return 3;
    }
    printManual(missing);
    printResultTable(false);
    return 3;
  }

  // 扩展已打开登录页，轮询等待 cookie-sync 落盘
  if (!asJson) {
    process.stderr.write(`已在浏览器新开 ${openList.length} 个登录页，请在浏览器完成登录（最多等待 ${timeoutSec}s）…\n`);
    process.stderr.write('（若登录后迟迟未同步：请确认已在 dom-pointer 扩展 popup 里开启「Cookie 同步」）\n');
  }
  const deadline = Date.now() + timeoutSec * 1000;
  let remaining = missing.slice();
  while (Date.now() < deadline) {
    remaining = remaining.filter((m) => !isAuthed(m.domain, getCH).authed);
    if (remaining.length === 0) break;
    await sleep(2000);
  }

  const allDone = printResultTable(asJson);
  if (!allDone && !asJson) {
    const still = evaluate().missing;
    if (still.length) {
      process.stderr.write('\n仍未完成登录的域（可稍后重试 iramcli login，或用各域 login 命令）：\n');
      printManual(still);
    }
  }
  return allDone ? 0 : 3;
}

const meta = {
  desc: '全局登录（检查/补齐所有域）',
  core: ['login'],
  actions: ['login'],
};

module.exports = { run, meta };
