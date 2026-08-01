#!/usr/bin/env node

'use strict';

// npm postinstall 钩子：安装 @jd/iramcli 时自动把随包分发的 Chrome 扩展
// 铺到 ~/.iramcli/extension，供用户在 chrome://extensions 里 Load unpacked。
// 自包含、零依赖、失败不阻断安装（package.json 里以 `|| true` 兜底）。

const fs = require('fs');
const os = require('os');
const path = require('path');

function main() {
  const src = path.resolve(__dirname, '../vendor/dom-pointer/extension');
  if (!fs.existsSync(path.join(src, 'manifest.json'))) return;
  const target = path.join(os.homedir(), '.iramcli', 'extension');
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(src, target, { recursive: true });
  process.stdout.write(
    `\n👆 DOM Pointer 扩展已铺设到 ${target}\n`
    + '   1. 在 chrome://extensions 开启开发者模式，加载已解压的扩展程序\n'
    + '   2. 运行 iramcli pointed install 选择要配置 /pointed 的 AI 工具\n',
  );
}

try {
  main();
} catch (_) {
  // best-effort：铺设失败不影响 npm 安装本身，用户仍可跑 iramcli pointed install 重铺。
}
