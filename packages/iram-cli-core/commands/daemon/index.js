'use strict';

const fs = require('fs');
const D = require('../../lib/daemon');
const { renderDomainHelp } = require('../../lib/help');
const { parseArgs } = require('../../lib/args');

function emit(asJson, human, obj) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  } else {
    process.stdout.write(`${human}\n`);
  }
}

async function cmdStatus(asJson) {
  const status = await D.fetchStatus();
  if (!status) {
    emit(asJson, `daemon 未运行（端口 ${D.daemonPort()}）。用 iramcli daemon start 启动。`, {
      ok: true, running: false, port: D.daemonPort(),
    });
    return 0;
  }
  const mine = D.selfVersion();
  const stale = mine && status.version && status.version !== mine;
  const human = [
    `daemon 运行中（pid ${status.pid}，端口 ${D.daemonPort()}）`,
    `版本：${status.version}${stale ? ` ⚠️ 与当前 iramcli(${mine}) 不一致，建议 iramcli daemon restart` : ''}`,
    `扩展连接：${status.extensionConnected ? '已连接' : '未连接'}`,
    `运行时长：${Math.round(status.uptime)}s`,
    `日志：${D.LOG_PATH}`,
  ].join('\n');
  emit(asJson, human, {
    ok: true, running: true, stale: !!stale, ...status, iramcliVersion: mine, logPath: D.LOG_PATH,
  });
  return 0;
}

async function cmdStart(asJson) {
  const status = await D.ensureDaemon();
  emit(asJson, `daemon 已就绪（pid ${status.pid}，端口 ${D.daemonPort()}）`, {
    ok: true, running: true, ...status,
  });
  return 0;
}

async function cmdStop(asJson) {
  const before = await D.fetchStatus();
  if (!before) {
    emit(asJson, 'daemon 未运行。', { ok: true, running: false });
    return 0;
  }
  await D.requestShutdown();
  emit(asJson, 'daemon 已停止。', { ok: true, stopped: true });
  return 0;
}

async function cmdRestart(asJson) {
  const status = await D.restartDaemon();
  if (!status) {
    emit(asJson, `daemon 重启超时。查看日志：${D.LOG_PATH}`, { ok: false, error: 'restart-timeout' });
    return 5;
  }
  emit(asJson, `daemon 已重启（pid ${status.pid}）`, { ok: true, running: true, ...status });
  return 0;
}

function cmdLogs(argv, asJson) {
  const parsed = parseArgs(argv, { string: ['lines'] });
  const lines = Number(parsed.lines) > 0 ? Number(parsed.lines) : 100;
  let content = '';
  try {
    content = fs.readFileSync(D.LOG_PATH, 'utf8');
  } catch (_) {
    emit(asJson, `暂无日志（${D.LOG_PATH} 不存在）。`, { ok: true, logPath: D.LOG_PATH, lines: [] });
    return 0;
  }
  const tail = content.split('\n').filter(Boolean).slice(-lines);
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: true, logPath: D.LOG_PATH, lines: tail })}\n`);
  } else {
    process.stdout.write(`${tail.join('\n')}\n`);
  }
  return 0;
}

function printHelp() {
  process.stderr.write(renderDomainHelp({
    title: 'iramcli daemon —— dom-pointer 常驻服务（pointed 与 browser 共用）',
    commands: [
      { usage: 'status', desc: '查看 daemon 运行状态、版本、扩展连接' },
      { usage: 'start', desc: '启动 daemon（已在跑则复用；版本不符自动重启）' },
      { usage: 'stop', desc: '停止 daemon' },
      { usage: 'restart', desc: '重启 daemon' },
      { usage: 'logs [--lines N]', desc: '查看 daemon 日志尾部（默认 100 行）' },
    ],
    notes: [
      `端口读 ~/.iramcli/config.json 的 websocketPort（默认 ${D.DEFAULT_PORT}）。`,
      '扩展在浏览器点选元素时会把选区推给 daemon，故 daemon 需常驻。',
    ],
    examples: ['iramcli daemon status', 'iramcli daemon start', 'iramcli daemon logs --lines 50'],
  }));
}

async function run(argv) {
  const asJson = argv.includes('--json');
  const action = argv.find((a) => !a.startsWith('-'));
  const rest = argv.filter((a) => a !== action);
  switch (action) {
    case 'status': return cmdStatus(asJson);
    case 'start': return cmdStart(asJson);
    case 'stop': return cmdStop(asJson);
    case 'restart': return cmdRestart(asJson);
    case 'logs': return cmdLogs(rest, asJson);
    default:
      printHelp();
      return action ? 2 : 0;
  }
}

const meta = {
  desc: 'dom-pointer 常驻服务（pointed 与 browser 共用）',
  core: ['status', 'start', 'restart'],
  actions: ['status', 'start', 'stop', 'restart', 'logs'],
};

module.exports = { run, meta };
