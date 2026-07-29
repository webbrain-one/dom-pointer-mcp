'use strict';

// help 渲染器：统一各域与顶层帮助文本风格。
//
// 域帮助 spec 结构（声明式，各域 index.js 提供）：
// {
//   title:    'iramcli <domain> —— 一句话描述',   // 标题行
//   commands: [                                    // 扁平命令列表，按时序排列
//     { usage: 'login', desc: '打开浏览器登录并抓取 cookie',
//       sub: ['--foo <x>  子选项说明', ...] },     // sub 可选：命令专属子选项/参数细节
//     ...
//   ],
//   notes:    ['跨命令约束/发现流程说明', ...],     // 可选：说明块
//   common:   '--json 结构化输出；--auto-login ...', // 可选：通用块（默认见 DEFAULT_COMMON）
//   examples: ['iramcli xxx ...', ...],              // 可选：示例块
// }
//
// 约定（grilling 设计结论）：
// - 命令彻底扁平，一命令一行，按时序排（login → 发现 → 查询 → 写）。
// - usage 展开全部参数占位；usage 与 desc 同行，中间至少 2 空格，不强制纵向对齐。
// - 写操作不加行内标记，靠 usage 里的 [--confirm] 自解释 + 通用块统一说明。

const DEFAULT_COMMON = '--json 结构化输出；--auto-login cookie 失效时自动弹浏览器登录';
const GAP = '  '; // 命令与描述之间的最小间隔

// 渲染单个命令：usage（含全部参数）与 desc 同行；sub 缩进在下方。
function renderCommand(cmd) {
  const lines = [];
  const usage = '  ' + cmd.usage;
  lines.push(cmd.desc ? usage + GAP + cmd.desc : usage);
  if (cmd.sub && cmd.sub.length) {
    for (const s of cmd.sub) lines.push('      ' + s);
  }
  return lines;
}

function renderDomainHelp(spec) {
  const out = [spec.title, ''];

  for (const cmd of spec.commands || []) {
    out.push(...renderCommand(cmd));
  }

  if (spec.notes && spec.notes.length) {
    out.push('', '说明：');
    for (const n of spec.notes) out.push('  ' + n);
  }

  out.push('', '通用：' + (spec.common || DEFAULT_COMMON));

  if (spec.examples && spec.examples.length) {
    out.push('', '示例：');
    for (const e of spec.examples) out.push('  ' + e);
  }

  out.push('');
  return out.join('\n');
}

// 顶层帮助：域名 + 描述 + 核心命令。
function renderTopHelp({ domains, loadMeta }) {
  const nameWidth = domains.reduce((w, n) => Math.max(w, n.length), 0);
  const out = [
    'iramcli —— 京东科技多功能原子 CLI',
    '',
    '用法：iramcli <domain> <action> [options]',
    '',
    '功能域：',
  ];

  for (const name of domains) {
    const meta = loadMeta(name);
    const desc = meta && meta.desc ? meta.desc : '';
    const core = meta && meta.core && meta.core.length ? `（${meta.core.join(' / ')}）` : '';
    out.push(`  ${name.padEnd(nameWidth)}  ${desc}${core}`);
  }

  out.push(
    '',
    '全局登录：iramcli login —— 一条命令检查并补齐所有域的登录态（缺失域经 dom-pointer 扩展打开登录页自动同步，或打印登录 URL 供手动登录）',
    '每个域也支持 iramcli <domain> login / status（首次使用先 login）',
    '完整命令见：iramcli <domain>（不带 action 时打印该域帮助）',
    '版本信息：iramcli version',
    '',
    '示例：',
    '  iramcli login',
    '  iramcli db query --ds urge_cloud_flow_new --sql "SELECT 1"',
    '  iramcli db status',
    '  iramcli xingyun apps',
    '  iramcli joyspace search "关键词"',
    '  iramcli ducc list --namespace ccs-mob-erp --configuration pre.business --ducc-profile DUCC_DEFAULT_PROFILE',
    '  iramcli jes query --cluster-id 1793 --index index_swechat_record_pre_202607 --query \'{"size":1}\'',
    '  iramcli pmp list projects',
    '  iramcli logbook grep "个微" --app ccs-mob-console',
    '  iramcli browser navigate https://www.jd.com',
    '  iramcli easyjob apps',
    ''
  );
  return out.join('\n');
}

module.exports = { renderDomainHelp, renderTopHelp, DEFAULT_COMMON };
