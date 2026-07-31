'use strict';

// iramcli agents —— 为 AI 编程工具（opencode / Claude Code / codex）生成
// iramcli 使用指南 USAGE.md，并打印手动接入片段。零侵入，不改用户规则文件。

const { renderDomainHelp } = require('../../lib/help');
const { runInit } = require('./init');

function printHelp() {
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli agents —— 为 AI 编程工具生成 iramcli 使用指南',
      commands: [
        {
          usage: 'init',
          desc: '生成 ~/.iramcli/USAGE.md，并打印 opencode / Claude Code / codex 的手动接入方法',
        },
      ],
      notes: [
        '零侵入：只生成 USAGE.md，不会自动修改你的任何 AI 工具配置文件。',
        '接入方式（init 会打印可直接粘贴的片段）：',
        '  opencode     opencode.json 的 "instructions" 数组加 USAGE.md 路径',
        '  Claude Code  ~/.claude/CLAUDE.md 追加 @USAGE.md 路径',
        '  codex        无引用机制，需把 USAGE.md 全文拷入 ~/.codex/AGENTS.md',
      ],
      examples: [
        'iramcli agents init',
        'iramcli agents init --json',
      ],
    })
  );
}

async function run(argv) {
  const action = argv[0];
  if (action === 'init') return runInit(argv.slice(1));
  printHelp();
  return action ? 2 : 0;
}

const meta = {
  desc: '为 AI 编程工具生成 iramcli 使用指南',
  core: ['init'],
  actions: ['init'],
};

module.exports = { run, meta };
