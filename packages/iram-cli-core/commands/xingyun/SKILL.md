---
name: iramcli-xingyun
description: 用 iramcli 操作行云部署（xingyun.jd.com）——查应用状态/实例/构建/部署历史，触发构建、部署、回滚、扩缩容，看启动/运行/构建日志。触发词：部署、上线、发版、预发、行云、xingyun、构建、编译、打包、回滚、回退、扩容、缩容、Pod、应用状态、实例、看日志。
---

# iramcli xingyun —— 行云部署应用管理

通过 `iramcli xingyun <action>` 直接操作行云内部 API，覆盖 DevOps 全流程。

## 前置

- 需先登录一次行云：`iramcli xingyun login`（弹独立 Chrome 抓 `.jd.com` SSO cookie）。
- cookie 失效时任意命令加 `--auto-login` 会自动弹浏览器重登。
- 行云登录态与 MyDB（`db` 域）**相互独立**，各登各的。
- `<app>` 是应用代码（appCode），不是中文名；用 `apps` 搜索获取。
- `--group` 是分组名，从 `groups` 输出的 group 字段取。
- 给 agent 消费时统一加 `--json`。

## 典型任务流程（Agent 必读）

### "帮我部署 X 应用到预发"

```bash
iramcli xingyun groups <app> --json          # 1. 找 env=pre 的分组名
iramcli xingyun builds <app> --json          # 2. 确认有成功构建制品
iramcli xingyun deploy <app> --group <group> --json   # 3. 预览（展示给用户确认）
# 用户确认后：
iramcli xingyun deploy <app> --group <group> --confirm --json  # 4. 执行
```

### "帮我构建 X 应用"

```bash
iramcli xingyun builds <app> --json          # 1. 看构建任务列表（拿序号）
iramcli xingyun build <app> --index 1 --json # 2. 预览（展示给用户）
# 用户确认后：
iramcli xingyun build <app> --index 1 --confirm --wait --json  # 3. 执行并等待完成
iramcli xingyun builds <app> --json          # 4. 确认构建状态
```

### "帮我回滚 X 应用"

```bash
iramcli xingyun groups <app> --json                       # 1. 找目标分组
iramcli xingyun rollback <app> --group <group> --json     # 2. 预览回滚信息
# 用户确认后：
iramcli xingyun rollback <app> --group <group> --confirm --json
```

### "X 应用现在什么状态？"

```bash
iramcli xingyun app-status <app> --json                    # 一键全貌（推荐）
iramcli xingyun app-status <app> --group <group> --json    # 指定分组
# 或分步：
iramcli xingyun instances <app> --group <group> --json      # Pod 详情
iramcli xingyun deploy-status <app> --group <group> --json  # 部署状态
```

### "帮我看 X 应用的日志"

```bash
iramcli xingyun log <app> --type startup                    # 容器启动日志
iramcli xingyun log <app> --type runtime --keyword "ERROR"  # 运行日志搜错误
iramcli xingyun log <app> --type build                      # 最近一次构建日志
iramcli xingyun build-log <app> --index 1 --tail 50 --output build.log
iramcli xingyun instance-log <app> --group <group> --keyword "/Exception" --lines 200
```

> `log` 是统一入口，`--type startup` 不需 `--group`（仅一个预发分组时自动选）。
> `instance-log`/`log --type runtime` 的 `--keyword` 以 `/` 开头启用正则匹配。

## 命令参考

### 查询命令

| 命令 | 用途 |
|------|------|
| `status <app> [--group <g>]` | 应用全貌（分组/运行态/Pod健康/部署版本） |
| `apps [keyword] [--limit <n>]` | 我的应用列表（默认 20 条） |
| `app-info <app>` | 应用详情 |
| `groups <app>` | 分组列表（含镜像/Pod数/规格/机房） |
| `instances <app> --group <g>` | Pod 实例详情 |
| `builds <app> [--limit <n>]` | 构建历史（默认 10 条，含序号/制品） |
| `branches <app>` | 构建分支列表 |
| `deploy-status <app> --group <g>` | 当前部署状态 |
| `deploy-history <app> --group <g> [--limit <n>]` | 部署历史 |
| `domains <app>` | 域名列表 |
| `me [app]` | 当前用户/角色 |

### 日志命令

| 命令 | 用途 |
|------|------|
| `log <app> [--type startup\|runtime\|build] [--group <g>] [--keyword <k>] [--lines <n>] [--index N] [--tail N]` | 统一日志入口 |
| `build-log <app> [--index N] [--tail N] [--output <path>]` | 构建日志 |
| `instance-log <app> --group <g> [--keyword <k>] [--lines <n>] [--file <path>] [--ip <addr>] [--no-reverse] [--ignore-case]` | 实例运行日志 |

### 写操作命令（默认预览，`--confirm` 执行）

| 命令 | 用途 |
|------|------|
| `build <app> [--index N] [--confirm] [--wait]` | 触发构建（`--wait` 轮询等完成） |
| `deploy <app> --group <g> [--image <img>] [--confirm]` | 滚动部署 |
| `rollback <app> --group <g> [--confirm]` | 回滚上一版本 |
| `scale <app> --group <g> --count <n> [--confirm]` | 扩缩容 |

## 写操作安全

所有写操作遵循 **预览 → 确认** 模式：不带 `--confirm` 仅预览影响；带 `--confirm` 才执行。
**Agent 必须先预览、展示给用户确认后，才执行 `--confirm`。**

## Notes

- `deploy` 不指定 `--image` 时自动选最近一次成功构建的制品。
- 构建通常 60-120 秒，部署通常 30-60 秒。
- 预发分组通常 env=pre，名称含 prepub/pre/test 等关键词。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效 / 5 网络或平台错误。
- `--json` 模式结果与错误都走 stdout，靠 `ok` 字段判断。
