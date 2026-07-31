'use strict';

const fs = require('fs');
const os = require('os');
const S = require('./shared');

// 把绝对路径里的 home 前缀显示成 ~，便于粘贴
function tildify(p) {
  const home = os.homedir();
  return p.startsWith(home) ? '~' + p.slice(home.length) : p;
}

function printInstructions(usagePath, asJson) {
  const shown = tildify(usagePath);
  if (asJson) {
    process.stdout.write(JSON.stringify({
      ok: true,
      usagePath,
      wrote: true,
      integrations: {
        opencode: {
          file: '~/.config/opencode/opencode.json',
          how: `在顶层加 "instructions": ["${usagePath}"]（已存在则把该路径追加进数组）`,
        },
        claude: {
          file: '~/.claude/CLAUDE.md',
          how: `追加一行：@${usagePath}`,
        },
        codex: {
          file: '~/.codex/AGENTS.md',
          how: `codex 无引用机制，请将 ${shown} 全文拷入该文件（可 cat ${shown} 查看）`,
        },
      },
    }) + '\n');
    return;
  }

  const lines = [
    '',
    `已生成使用指南：${shown}`,
    '',
    'iramcli 不会自动改你的 AI 工具配置。请按下面手动接入（只需一次）：',
    '',
    '  ── opencode ──────────────────────────────────',
    '  编辑 ~/.config/opencode/opencode.json，在顶层加（已有则把路径追加进数组）：',
    '',
    '      "instructions": [',
    `        "${usagePath}"`,
    '      ]',
    '',
    '  ── Claude Code ───────────────────────────────',
    '  在 ~/.claude/CLAUDE.md 末尾追加一行：',
    '',
    `      @${usagePath}`,
    '',
    '  ── codex ─────────────────────────────────────',
    '  codex 无引用机制，需内嵌全文。把本指南拷进 ~/.codex/AGENTS.md：',
    '',
    `      cat ${shown} >> ~/.codex/AGENTS.md`,
    '',
    '接入后新开会话即生效（当前会话不会热更新）。',
    '',
  ];
  process.stdout.write(lines.join('\n'));
}

async function runInit(argv) {
  const parsed = S.parseArgs(argv, { boolean: ['json'] });
  const asJson = !!parsed.json;

  S.config.ensureBaseDir();
  fs.writeFileSync(S.USAGE_PATH, S.USAGE_BODY, 'utf8');

  printInstructions(S.USAGE_PATH, asJson);
  return 0;
}

module.exports = { runInit };
