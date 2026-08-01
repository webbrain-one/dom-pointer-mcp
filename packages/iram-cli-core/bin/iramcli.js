#!/usr/bin/env node
'use strict';

const path = require('path');
const { renderTopHelp } = require('../lib/help');

const DOMAINS = {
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
