'use strict';

const { renderDomainHelp } = require('../../lib/help');
const { installCompletion } = require('../../lib/completion');
const {
  installSkills, deployExtension, resolveTargetIds,
} = require('../pointed/install');

function detectShell() {
  const sh = (process.env.SHELL || '').split('/').pop();
  return sh === 'zsh' || sh === 'bash' ? sh : 'bash';
}

function printHelp() {
  process.stderr.write(renderDomainHelp({
    title: 'iramcli init —— 一键完成 dom-pointer 全部配置',
    commands: [
      { usage: '(无参数)', desc: '铺 Chrome 扩展 + 交互选 AI 工具铺 /pointed skill + 安装 shell 补全' },
    ],
    notes: [
      '铺扩展到 ~/.iramcli/extension；交互多选要配置的 AI 工具；安装 tab 补全（补全目录优先，必要时问是否写 rc）。',
      '可用 --all 跳过交互全装、--agents a,b 指定、--no-completion 跳过补全。',
    ],
    examples: ['iramcli init', 'iramcli init --all', 'iramcli init --agents claude,cursor'],
  }));
}

async function run(argv) {
  if (argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return 0;
  }

  const parsed = {
    all: argv.includes('--all'),
    agents: (() => {
      const eq = argv.find((a) => a.startsWith('--agents='));
      if (eq) return eq.slice('--agents='.length);
      const i = argv.findIndex((a) => a === '--agents');
      return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
    })(),
  };

  const ext = deployExtension();
  if (ext.deployed) {
    process.stdout.write(`✓ Chrome 扩展已铺设到 ${ext.target}\n`);
  } else {
    process.stdout.write('! 未找到随包扩展，跳过扩展铺设\n');
  }

  let targetIds;
  try {
    targetIds = await resolveTargetIds(parsed, false);
  } catch (e) {
    process.stdout.write(`${e.message}\n`);
    return 0;
  }
  if (targetIds.length > 0) {
    const results = installSkills(targetIds);
    process.stdout.write('✓ 已为选中的 AI 工具铺 /pointed skill 并清理旧 MCP：\n');
    results.forEach((r) => {
      const msg = r.skill === 'manual' ? '需手动触发' : (r.skill === 'failed' ? `失败(${r.error})` : '已铺 skill');
      process.stdout.write(`    ${r.name}: ${msg}${r.mcpCleaned ? '，已清旧 MCP' : ''}\n`);
    });
  } else {
    process.stdout.write('! 未选择任何 AI 工具，跳过 skill 铺设\n');
  }

  if (!argv.includes('--no-completion')) {
    const shell = detectShell();
    try {
      const r = await installCompletion(shell);
      if (r && r.needsManual) {
        process.stdout.write(`✓ 补全已写入 ${r.file}\n    未修改 rc；手动启用：在 ~/.${shell}rc 加 fpath 或执行 eval "$(iramcli completion ${shell})"\n`);
      } else if (r) {
        process.stdout.write(`✓ shell 补全已安装（${shell}）${r.wroteRc ? '，已更新 rc' : ''}\n`);
      }
    } catch (e) {
      process.stdout.write(`! 补全安装跳过：${e.message}\n`);
    }
  }

  process.stdout.write('\n完成。请：1) 在 chrome://extensions 加载 ~/.iramcli/extension  2) 重启 AI 工具与终端\n');
  return 0;
}

const meta = {
  desc: '一键完成 dom-pointer 全部配置（扩展 + skill + 补全）',
  core: ['init'],
  actions: [],
};

module.exports = { run, meta };
