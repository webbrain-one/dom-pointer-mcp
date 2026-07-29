---
name: iramcli-easyjob
description: 用 iramcli 只读查询泰山 EasyJob 分布式定时任务（schedule.jd.com）——列应用、列某应用的定时任务、看任务详情，重点是查任务的历史执行记录（哪次跑成功/失败、在哪台机器、结果消息）及单次执行详情。触发词：EasyJob、泰山定时任务、定时任务、schedule.jd.com、任务历史、执行记录、调度记录、这个任务跑了几次、任务执行日志、taskLog、normalJob、看任务详情、easyjob。
---

# iramcli easyjob —— 泰山 EasyJob 定时任务（只读查询）

通过 `iramcli easyjob <action>` 直接读 EasyJob 平台（`schedule.jd.com`）内部 API（纯 API，只读）。核心用途是**查历史执行记录**。

## 前置

- **独立登录，不复用行云/DUCC**：`schedule.jd.com` 有自己的会话 cookie（`schedule-session-id`），走京东 SSO（`ssa.jd.com` + `libra.jd.com`）。与行云/DUCC 的 `.jd.com` SSO **不通用**，必须单独登录。
- 首次用：`iramcli easyjob login`（弹独立 Chrome，登录后自动抓 cookie）。
- cookie 失效时任意命令加 `--auto-login` 自动弹浏览器重登。
- 给 agent 消费时统一加 `--json`。

## 能力边界（必读）

- **只读**：不支持触发/执行任务。手动触发一次是写操作，需平台审批流程，本 CLI **不提供**（要触发去 schedule.jd.com 网页操作）。
- 覆盖能力：应用列表、任务列表、任务详情、**历史执行记录**、单次执行详情、执行分组。

## 核心概念

- **appId**：应用标识，如 `ccs_quality`、`ccs-file`。用 `apps` 命令拿全量。
- **jobName**：任务的唯一标识，是一串长数字（如 `4082086742720971807`），**不是**描述。`jobs` 命令的 `name` 列即是。
- **taskId**：单次执行记录的 id（如 `1380965138241456913`），从 `history` 命令拿，喂给 `log` 命令看详情。
- 层级关系：`应用(appId)` → `任务(jobName)` → `历史执行(taskId)`。

## 典型任务流程（Agent 必读）

### "查某任务最近跑了哪些次、成功还是失败"（最高频）

```bash
# 1) 先列应用，确认 appId
iramcli easyjob apps
# 2) 列该应用的定时任务，按描述关键词找到目标任务
iramcli easyjob jobs --app ccs_quality 个微
# 3) 看历史执行记录（--job 可传描述/类名/精确 jobName）
iramcli easyjob history --app ccs_quality --job 4082086742720971807 --limit 20 --json
```

> `--job` 传描述（如“个微消息离线质检”）时若匹配到多个任务（预发+生产重名），会报错并让你用精确 `jobName` 消歧。拿不准就先跑 `jobs` 看 `name` 列。

### "看某次执行的完整详情"

```bash
# taskId 从 history 输出的 taskId 列拿
iramcli easyjob log --app ccs_quality --task-log 1380965138241456913 --json
```

### "看某任务的定义（cron/执行类/状态）"

```bash
iramcli easyjob job --app ccs_quality --job 4082086742720971807
```

## 命令参考

### 认证

| 命令 | 用途 |
|------|------|
| `login` | 打开浏览器登录 schedule.jd.com 并抓 cookie（独立会话，不复用行云） |
| `auth-status` | 查看登录态 |

### 查询命令

| 命令 | 用途 | 关键返回 |
|------|------|---------|
| `apps [keyword]` | 我有权限的应用列表（可按 appId 关键词过滤） | appId / online / clientNum / successNum / failedNum |
| `jobs --app <appId> [keyword]` | 某应用的定时任务列表（keyword 匹配名/描述/类名） | name(=jobName) / description / cron / jobClass / state |
| `job --app <appId> --job <j>` | 任务详情 | cron / jobClass / state / rawParameter |
| `history --app <appId> --job <j> [--limit N]` | **★任务历史执行记录** | taskId / status / acceptor(执行IP) / progress / msg |
| `log --app <appId> --task-log <taskId>` | **★单次执行详情** | fireId / status / acceptor / params / msg |

### 选项

| 选项 | 说明 |
|------|------|
| `--app <appId>` | 应用 appId（jobs/job/history/log 必填），如 `ccs_quality` |
| `--job <j>` | 任务定位（job/history 必填）：精确 jobName（长数字）/ 描述 / jobClass 短名 |
| `--task-log <taskId>` | 执行记录 id（log 必填），从 history 输出拿 |
| `--limit <n>` | history 限制返回条数 |
| `--json` | 结构化输出（给 agent 消费） |
| `--auto-login` | cookie 失效时自动弹浏览器登录 |

## status 状态码

`history` / `log` 的 `status` 字段映射（未知码原样透传数字）：

| 码 | 含义 |
|----|------|
| 1 | 待执行 |
| 2 | 执行中 |
| 8 | 失败 |
| 16 | 成功 |
| 32 | 取消 |

## Notes

- **认证机制**：查询接口靠 cookie 鉴权即可；CLI 内部还会用 `/framework/principal` 的 `fp` 本地签一个 `Auth-Fp`（HS256 JWT，6 分钟有效）头一并带上（无成本，兜底）。
- **jobName ≠ 描述**：接口按 jobName（长数字）定位，`--job` 支持传描述做模糊匹配，但重名会要求消歧——脚本化场景建议直接传精确 jobName。
- `history` 的 `taskLogs` 接口一次性返回全部执行记录（无服务端分页），用 `--limit` 在客户端截断。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效 / 4 业务错误 / 5 网络或平台错误。
- `--json` 模式结果与错误都走 stdout，靠 `ok` 字段判断。
