#!/usr/bin/env node
'use strict';

const path = require('path');
const { renderTopHelp } = require('../lib/help');
const { getCompletions, completionScript } = require('../lib/completion');

const DOMAINS = {
  init: () => require('../commands/init'),
  login: () => require('../commands/login'),
  db: () => require('../commands/db'),
  xingyun: () => require('../commands/xingyun'),
  joyspace: () => require('../commands/joyspace'),
  ducc: () => require('../commands/ducc'),
  pmp: () => require('../commands/pmp'),
  jes: () => require('../commands/jes'),
  logbook: () => require('../commands/logbook'),
  browser: () => require('../commands/browser'),
  easyjob: () => require('../commands/easyjob'),
  agents: () => require('../commands/agents'),
  daemon: () => require('../commands/daemon'),
  pointed: () => require('../commands/pointed'),
};

// 顶层功能域展示顺序（与 DOMAINS 键一致）
const DOMAIN_ORDER = [
  'init',
  'db', 'xingyun', 'joyspace', 'ducc',
  'jes', 'pmp', 'logbook', 'browser', 'easyjob', 'agents',
  'daemon', 'pointed',
];

// 读取各域导出的 meta，容错缺失
function loadMeta(name) {
  try {
    const mod = DOMAINS[name]();
    return mod && mod.meta ? mod.meta : null;
  } catch (_) {
    return null;
  }
}

function printHelp() {
  process.stdout.write(renderTopHelp({ domains: DOMAIN_ORDER, loadMeta }));
}

function printVersion() {
  const pkg = require('../package.json');
  let build = null;
  try {
    build = require('../build-info.json');
  } catch (_) {}
  const version = (build && build.version) || pkg.version;
  const buildTime = (build && build.buildTime) || '未知（未经 npm run reinstall 打包）';
  const commit = build && build.commit ? ` (${build.commit})` : '';
  process.stdout.write(`iramcli v${version}${commit}\n构建时间：${buildTime}\n`);
}

async function main() {
  const argv = process.argv.slice(2);
  const domain = argv[0];

  if (!domain || domain === '-h' || domain === '--help' || domain === 'help') {
    printHelp();
    process.exit(0);
  }
  if (domain === '-v' || domain === '--version' || domain === 'version') {
    printVersion();
    process.exit(0);
  }

  // shell 补全：--get-completions 由补全脚本调用，打印候选（换行分隔）；
  // completion [shell] 打印可 eval / 写入 rc 的补全脚本。
  if (domain === '--get-completions') {
    const cands = getCompletions(argv.slice(1), { domains: DOMAIN_ORDER, loadMeta });
    process.stdout.write(cands.join('\n') + (cands.length ? '\n' : ''));
    process.exit(0);
  }
  if (domain === 'completion') {
    const shell = argv[1] || process.env.SHELL && process.env.SHELL.split('/').pop() || 'bash';
    const script = completionScript(shell);
    if (!script) {
      process.stderr.write(`不支持的 shell：${shell}（支持 bash / zsh）\n`);
      process.exit(2);
    }
    process.stdout.write(script);
    process.exit(0);
  }

  const loader = DOMAINS[domain];
  if (!loader) {
    process.stderr.write(`未知功能域：${domain}\n`);
    printHelp();
    process.exit(2);
  }

  try {
    const mod = loader();
    const code = await mod.run(argv.slice(1));
    process.exit(typeof code === 'number' ? code : 0);
  } catch (e) {
    process.stderr.write('内部错误：' + (e && e.stack ? e.stack : e) + '\n');
    process.exit(1);
  }
}

main();
