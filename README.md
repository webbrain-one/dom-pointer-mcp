

<img width="1774" height="887" alt="DOM Pointer banner" src="https://github.com/user-attachments/assets/e948b838-7ee5-4a24-90d7-a2b733d82f75" />

[![CI](https://github.com/ymxfl/dom-pointer-mcp/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ymxfl/dom-pointer-mcp/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/@dom-pointer-mcp/server?label=npm)](https://www.npmjs.com/package/@dom-pointer-mcp/server) [![License: MIT](https://img.shields.io/github/license/ymxfl/dom-pointer-mcp)](./LICENSE)

**语言：** **简体中文** · [English](./README.en.md)

# DOM Pointer

在浏览器中圈选元素，把页面上下文直接交给编码 Agent。DOM Pointer 由 Chrome 扩展、本地守护进程和 CLI 组成。

1. 在网页中按住 `Option`，Windows 使用 `Alt`，点击一个或多个元素。
2. 写下说明并发送。
3. 在 Agent 中调用 `/pointed`，Agent 读取选区并按说明工作。

## 安装

需要 Node.js 21+。从公共 npm registry 安装：

```bash
npm install -g @dom-pointer-mcp/server --registry https://registry.npmjs.org
dom-pointer init
```

显示名称和主命令是 `DOM Pointer`、`dom-pointer`。npm 包名 `@dom-pointer-mcp/server` 与兼容命令 `dom-pointer-mcp` 会继续保留，方便已有安装和链接正常工作。

`init` 会将旧目录 `~/.dom-pointer-mcp` 的数据迁移到 `~/.dom-pointer`，部署扩展到稳定路径 `~/.dom-pointer/extension`，写入本机使用说明，安装所选 Agent 的 `pointed` Skill 与 shell 补全，并启动守护进程。加 `--all` 可为所有支持的 Agent 安装 Skill：

```bash
dom-pointer init --all
dom-pointer --lang en init
```

扩展也可从 [GitHub Releases](https://github.com/ymxfl/dom-pointer-mcp/releases) 下载 zip 后，在 Chrome 的“扩展程序”页面开启开发者模式并“加载已解压的扩展程序”。CLI 部署的扩展和 Release zip 是同一类 unpacked 扩展，稳定 ID 为 `gkafbfllhjnheodjmlalkcdlgdghdkoa`。Chrome Web Store 扩展保留独立 ID `jfhgaembhafbffidedhpkmnaajdfeiok`。

服务端包和 Chrome 扩展独立版本发布，版本号不必一致。涉及通信兼容性时，以 Release Notes 为准。

## 日常使用

扩展会将选区发送给本机守护进程。选择后在编码 Agent 中使用 `/pointed`。`agents init` 会重新写入面向 Claude、Cursor、Windsurf、OpenCode、Codex 及通用 `~/.agents` 目录的集成指南：

```bash
dom-pointer agents init
dom-pointer pointed execute --json
dom-pointer pointed get --json
```

`execute` 读取最新选区，`get` 用于只读预览，`list` 列出历史，`use <selectionId>` 读取一条历史，`clear [selectionId]` 清理一条或全部历史。`dom-pointer pointed install` 单独安装 `pointed` Skill。所有 `--json` 输出都有稳定的英文 JSON 键，适合 Agent 和脚本。

浮动面板支持多选、说明、截图和参考图。方向键可调整最后选中的元素，`↑` 是父级，`↓` 是子级，`←` 与 `→` 在同级间移动。React 18 及以下、Vue 2 和 Vue 3 的组件信息提取为实验性功能。

## 守护进程与浏览器 CLI

守护进程默认监听本机 `17007`。正常情况下无需手动启动。`init` 和浏览器 CLI 可启动或升级不可用的守护进程，扩展只会重连本机守护进程，并在无法连接时提示你运行守护进程命令。可用下列命令查看或控制生命周期：

```bash
dom-pointer daemon status
dom-pointer daemon restart
dom-pointer daemon logs --lines 100
dom-pointer daemon stop
```

`browser` 通过已连接的扩展执行浏览器动作。完整动作包括：`attach`、`detach`、`status`、`navigate`、`reload`、`back`、`forward`、`content`、`snapshot`、`screenshot`、`evaluate`、`run`、`play`、`record-start`、`record-stop`、`click`、`hover`、`type`、`insert`、`paste`、`press`、`scroll`、`waitfor`、`upload`、`emulate`、`tabs`、`newtab`、`closetab`、`dialog`、`network`、`network-get`。

```bash
dom-pointer browser status
dom-pointer browser navigate https://example.com
dom-pointer completion zsh
```

运行 `dom-pointer --help` 或 `dom-pointer browser --help` 查看当前安装版本的用法，后者提供每个浏览器动作的详细语法。`--lang zh|en` 控制人类可读输出语言。

## 迁移与排错

旧安装首次运行 `init` 时会从 `~/.dom-pointer-mcp` 迁入 `~/.dom-pointer`。旧端口 `7007` 只用于迁移探测，当前默认端口是 `17007`。如果检测到多个旧端口设置，`init` 会按优先级选择并报告结果。

扩展显示未连接时，先运行 `dom-pointer daemon status`，再运行 `dom-pointer daemon restart`。确认扩展已从 `~/.dom-pointer/extension` 或 Release zip 加载，然后刷新网页。不能在 `chrome://` 等禁止内容脚本的页面上圈选。

## 开发

仓库有三个 workspace：`@dom-pointer-mcp/server`、`@dom-pointer-mcp/chrome-extension`、`@dom-pointer-mcp/shared`。

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

开发扩展时运行 `pnpm -C packages/chrome-extension dev` 并加载其 `dev/` 目录。构建后可用 `node packages/server/dist/cli.cjs init` 和 `node packages/server/dist/cli.cjs daemon status` 验证本地 CLI。

更多细节见 [CONTRIBUTING.zh-CN.md](./CONTRIBUTING.zh-CN.md)、[RELEASING.md](./RELEASING.md)、[PRIVACY_POLICY.md](./PRIVACY_POLICY.md) 和 [USAGE.md](./USAGE.md)。

## 致谢

DOM Pointer 源自 [MCP Pointer](https://github.com/etsd-tech/mcp-pointer)，感谢作者 [Elie](https://github.com/Eliethesaiyan) 的开创性工作。灵感也来自 [Click-to-Component](https://github.com/ericclemmons/click-to-component)。

MIT License，详见 [LICENSE](./LICENSE)。
