'use strict';

// iramcli shell 补全（零依赖）。数据源：域列表 + 各域 meta.actions。
// 补全脚本调用 `iramcli --get-completions <已输入的词...>`，由本模块算候选。

function flattenActions(actions) {
  if (!actions) return [];
  if (Array.isArray(actions)) return actions;
  // joyspace 等把 actions 分组成 { 组名: [...] }，扁平化取所有子命令
  return Object.values(actions).flat();
}

// 算候选。入参 words 形如 ['--cursor','2','browser',''] —— --cursor N 是光标所在
// 词的位置（1-based，相对 iramcli 之后的词），其余是已输入的词（含正在输入的空词）。
// 用 cursor 判层级：第 1 个词补域名；域已定后补该域子命令。不靠空串猜，避免错位。
function getCompletions(words, { domains, loadMeta }) {
  let cursor = null;
  const toks = [];
  for (let i = 0; i < words.length; i += 1) {
    if (words[i] === '--cursor') { cursor = parseInt(words[i + 1], 10); i += 1; } else toks.push(words[i]);
  }
  const args = toks.filter((w) => !String(w).startsWith('-'));
  const level = Number.isInteger(cursor) ? cursor : args.length;

  if (level <= 1) {
    const prefix = args[0] || '';
    return domains.filter((d) => d.startsWith(prefix));
  }
  const domain = args[0];
  if (!domains.includes(domain)) return [];
  const meta = loadMeta(domain);
  const actions = flattenActions(meta && meta.actions);
  const prefix = args[1] || '';
  return actions.filter((a) => a.startsWith(prefix));
}

function bashScript() {
  return `# iramcli bash 补全
_iramcli_completions() {
  local cur="\${COMP_WORDS[COMP_CWORD]}"
  local cands
  cands=$(iramcli --get-completions --cursor "$COMP_CWORD" "\${COMP_WORDS[@]:1}" 2>/dev/null)
  COMPREPLY=( $(compgen -W "$cands" -- "$cur") )
}
complete -F _iramcli_completions iramcli
`;
}

function zshFunctionBody() {
  return `_iramcli() {
  local -a cands
  local cword=$((CURRENT - 1))
  cands=(\${(f)"$(iramcli --get-completions --cursor "$cword" "\${words[@]:1}" 2>/dev/null)"})
  compadd -a cands
}`;
}

function zshScript() {
  return `# iramcli zsh 补全\n${zshFunctionBody()}\ncompdef _iramcli iramcli\n`;
}

function completionScript(shell) {
  if (shell === 'bash') return bashScript();
  if (shell === 'zsh') return zshScript();
  return '';
}

const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

const RC_MARKER = '# iramcli completion (auto)';

function ask(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) { resolve(false); return; }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(`${question} [y/N] `, (a) => {
      rl.close();
      resolve(/^y(es)?$/i.test(a.trim()));
    });
  });
}

// zsh 补全文件放 fpath 目录（#compdef 头，compinit 自动加载），不碰 rc 业务内容。
// 仅当目录不在 fpath 时，征得同意后往 ~/.zshrc 追加一行注册（带幂等标记）。
async function installZsh() {
  const home = os.homedir();
  const dir = path.join(home, '.zsh', 'completions');
  const file = path.join(dir, '_iramcli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, `#compdef iramcli\n${zshFunctionBody()}\n`);

  const rc = path.join(home, '.zshrc');
  const rcText = fs.existsSync(rc) ? fs.readFileSync(rc, 'utf8') : '';
  const inFpath = rcText.includes(dir) || rcText.includes('$HOME/.zsh/completions') || rcText.includes('~/.zsh/completions');
  if (inFpath || rcText.includes(RC_MARKER)) {
    return { file, wroteRc: false, dir };
  }
  const agreed = await ask(`补全目录 ${dir} 不在 fpath，是否向 ~/.zshrc 追加一行注册？`);
  if (!agreed) return { file, wroteRc: false, dir, needsManual: true };
  fs.appendFileSync(rc, `\n${RC_MARKER}\nfpath=(${dir} $fpath)\nautoload -Uz compinit && compinit\n`);
  return { file, wroteRc: true, dir };
}

async function installBash() {
  const home = os.homedir();
  const dir = path.join(home, '.bash_completion.d');
  const file = path.join(dir, 'iramcli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, bashScript());

  const rc = path.join(home, '.bashrc');
  const rcText = fs.existsSync(rc) ? fs.readFileSync(rc, 'utf8') : '';
  if (rcText.includes(dir) || rcText.includes(RC_MARKER)) {
    return { file, wroteRc: false, dir };
  }
  const agreed = await ask(`是否向 ~/.bashrc 追加加载 ${dir} 的一行？`);
  if (!agreed) return { file, wroteRc: false, dir, needsManual: true };
  fs.appendFileSync(rc, `\n${RC_MARKER}\nsource ${file}\n`);
  return { file, wroteRc: true, dir };
}

async function installCompletion(shell) {
  if (shell === 'zsh') return installZsh();
  if (shell === 'bash') return installBash();
  return null;
}

module.exports = {
  getCompletions, completionScript, installCompletion,
};
