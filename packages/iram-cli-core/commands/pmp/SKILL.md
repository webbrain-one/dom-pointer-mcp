---
name: iramcli-pmp
description: 用 iramcli 操作行云 PMP 项目管理（工时/任务/工作项/迭代）——查空间/项目/工作项/任务/迭代/成员、查个人日工时、待审核工作项，以及填报/指派工时、新建/编辑/删除工作项等写操作。触发词：行云 PMP、项目管理、填工时、报工时、工时填报、指派工时、待审核工时、工作项、卡片、迭代、sprint、新建任务、看我的项目、查项目成员。
---

# iramcli pmp —— 行云项目管理（PMP）

通过 `iramcli pmp <action>` 操作行云 PMP（工时 / 任务 / 工作项 / 迭代）。

## 前置

- **复用行云 SSO**：cookie 存在 `xingyun.jd.com` 键下与行云共用一次登录。若已 `iramcli xingyun login`，pmp 通常**无需单独登录**；也可 `iramcli pmp login`。
- cookie 失效时任意命令加 `--auto-login` 自动弹浏览器重登。
- 给 agent 消费时统一加 `--json`。
- 内部涉及 3 个 host + 3 个 `appId`（jacp / pmp / jacp-worktime），`appId` 头决定子服务网关鉴权，命令已按需处理，无需手动指定。

## 命令参考

| 命令 | 用途 |
|------|------|
| `login` | 打开浏览器登录并抓 cookie |
| `auth-status` | 查看登录态 |
| `list <scope> [...]` | 列表查询，scope: `spaces` / `projects` / `cards` / `tasks` / `sprints` / `members` |
| `worktime [--date <毫秒时间戳>]` | 个人某日工时填报（默认今日） |
| `audit [--project <id>]` | 待审核工作项（需关联项目参数） |
| `fill --card <id> --content <名> --days <n> --project <id> [--start YYYY-MM-DD] [--confirm]` | 填报工时（写） |
| `assign --card <id> --content <名> --erp <erp> --days <n> --project <id> [--start] [--confirm]` | 为他人指派工时（写） |
| `create --type card\|task\|sprint [--name/--content --space/--card ...] [--confirm]` | 新建工作项/任务/迭代（写） |
| `edit --space <id> --card <id> --props '{"cardStatusId":13}' [--confirm]` | 编辑工作项（写） |
| `delete --task <id> [--confirm]` 或 `delete --card <id> --space <id> [--confirm]` | 删除任务/工作项（写） |

### list 子用法

```
list spaces
list projects [--keyword k] [--status 立项中/进行中/结项中/暂停]
list cards --space <id> [--keyword k]
list tasks --card <id> --space <id>
list sprints --space <id>
list members
```

## 典型任务流程（Agent 必读）

### 发现 id（写操作前的必经步骤）
```bash
iramcli pmp list spaces --json                       # 拿 spaceId
iramcli pmp list cards --space <spaceId> --json      # 拿 cardId
iramcli pmp list projects --json                     # 拿 projectId
```

### "帮我填工时"（写操作，先预览再确认）
```bash
# 1. 不带 --confirm 先预览，把内容给用户看
iramcli pmp fill --card <cardId> --content "开发联调" --days 1 --project <projectId> --json
# 2. 用户确认后再执行
iramcli pmp fill --card <cardId> --content "开发联调" --days 1 --project <projectId> --confirm --json
```

## Notes

- **写操作走预览→确认**：`fill` / `assign` / `create` / `edit` / `delete` 带 `[--confirm]` 才执行，不带仅预览（`fill`/`assign` 也支持 `--dry-run`）。**agent 必须先预览给用户看，得到确认后才加 `--confirm`。**
- **失效识别**：行云/pmp 是 HTTP 200 但业务码 `500400` / `success:false` / message 含 login 视为登录失效。
- 破坏性命令会改真实项目数据，谨慎操作；测试残留记得清理。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效 / 4 业务错误 / 5 网络或平台错误。
