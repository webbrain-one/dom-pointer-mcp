# 发布流程

本项目内网使用，只发布**一个自包含单包** `@jd/iramcli`（`packages/cli`）到内网 registry `http://registry.m.jd.com`。

## 打包结构

`@jd/iramcli` 通过 `packages/cli/scripts/bundle.sh` 把三样东西打平进 `vendor/`，成为无 workspace 依赖的自包含单包：

| 内容 | 来源 | vendor 路径 |
|------|------|-------------|
| iramcli 核心（零依赖 CJS） | `packages/iram-cli-core`（bin/lib/commands） | `vendor/cli-core/` |
| dom-pointer MCP server | `packages/server/dist` | `vendor/dom-pointer/dist` |
| Chrome 扩展 | `packages/server/extension` | `vendor/dom-pointer/extension` |

装完后暴露两个命令：`iramcli`（原子 CLI）与 `dom-pointer`（MCP server）。

其余包（`@jd/iram-dom-pointer-server` / `-extension` / `-shared`、`@jd/iram-cli-core`）均为 `private`，不单独发布。

## 发布步骤

### 1. bump 版本

手动修改 `packages/cli/package.json` 的 `version`（patch / minor / major，视改动而定）。这是版本号的**唯一真源**。

> `iramcli version` 显示的 `build-info`（version/commit/buildTime）由 `bundle.sh` 在 `prepack` 时**自动生成到 `vendor/`**，读取 `packages/cli/package.json` 的 `version` + 当前 git 短哈希 + 构建时间，无需手动同步。仓库里的 `packages/iram-cli-core/build-info.json` 仅作未打包直跑源码时的静态兜底。

### 2. 全量构建

在仓库根执行：

```bash
pnpm build
```

依次构建 shared → extension → server，产出 `packages/server/dist` 与 `packages/server/extension`，供 bundle 打平。

> ⚠️ publish 前务必先完成本步。`prepack` 钩子会重跑 `bundle.sh` 从 `packages/server` 拷贝 dist/extension，若未先 build 会打进旧产物。

### 3. 发布

在 `packages/cli` 下：

```bash
npm publish --registry http://registry.m.jd.com
```

`prepack` 钩子会自动执行 `bundle.sh` 重新生成 `vendor/`。

> 本机默认 registry 是内网 `registry.m.jd.com`，publish 时显式带 `--registry http://registry.m.jd.com` 以防被临时切到公网。

### 4. 提交版本变更

```bash
git add packages/cli/package.json
git commit -m "chore: 发布 @jd/iramcli x.y.z（说明本次发布内容）"
git push
```

## 注意事项

- 提交前跑本地检查：`pnpm lint` → `pnpm typecheck` → `pnpm build` → `pnpm test`。
- commit message、发版说明统一使用**中文**。
- `@jd/iramcli` 的 `package.json` 的 `files` 只含 `bin` 与 `vendor`，发布时不能残留 `@jd/iram-*` workspace 依赖。
- 发版前对照本次改动检查 `README.md`（dom-pointer 说明）与 `packages/iram-cli-core/README.md`（iramcli 说明）是否需同步。
