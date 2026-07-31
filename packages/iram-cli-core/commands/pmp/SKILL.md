---
name: iramcli-pmp
description: 用 iramcli 操作行云 PMP 项目管理（工时/任务/工作项/迭代）——查空间/项目/工作项/任务/迭代/成员、查个人日工时、查我负责的工作项进度、查按天可填的工作项、查个人计划负载、待审核工作项，以及填报/指派工时、按天填百分比工时、新建/编辑/删除工作项等写操作。触发词：行云 PMP、项目管理、填工时、报工时、工时填报、指派工时、待审核工时、工作项、卡片、迭代、sprint、新建任务、看我的项目、查项目成员、我负责的需求、需求进度、计划负载、工时饱和度、我的排期。
---

# iramcli pmp —— 行云项目管理（PMP）

通过 `iramcli pmp <action>` 操作行云 PMP（工时 / 任务 / 工作项 / 迭代）。

## 前置

- **复用行云 SSO**：cookie 存在 `xingyun.jd.com` 键下与行云共用一次登录。若已 `iramcli xingyun login`，pmp 通常**无需单独登录**；也可 `iramcli pmp login`。
- cookie 失效时任意命令加 `--auto-login` 自动弹浏览器重登。
- 给 agent 消费时统一加 `--json`。
- 内部涉及 4 个 host + `appId`（jacp / pmp / jacp-worktime），`appId` 头决定子服务网关鉴权，命令已按需处理，无需手动指定。其中工时按天填报（`percent-fill`）走 `jtime.jd.com` 的 percent 接口、须带 `appId: jacp-worktime`；计划负载（`load`）走 `jtask.jd.com` 的 hr/workload。

## 命令参考

| 命令 | 用途 |
|------|------|
| `login` | 打开浏览器登录并抓 cookie |
| `status` | 查看登录态 |
| `list <scope> [...]` | 列表查询，scope: `spaces` / `projects` / `cards` / `tasks` / `sprints` / `members` |
| `worktime [--date <毫秒时间戳>]` | 个人某日工时填报（默认今日） |
| `worktime-entities [--start YYYY-MM-DD]` | 本周可按天填报的工作项（取 entityId，看各天可填性、已用/计划人日） |
| `percent-fill --entity <id> --date YYYY-MM-DD [--percent 1] [--project <projId>] [--confirm]` | 对已有工作项按天填百分比（写，默认预览） |
| `load [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--weeks N]` | 个人计划负载（应排/已排人日、负载率、逐日明细，标注超载/空闲） |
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
list cards --space <id> [--keyword k] [--mine|--owner <erp>] [--all-stages]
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

### "查我负责的需求进度"
```bash
# --mine 用当前登录 erp 过滤；--owner <erp> 查他人。status 列即进度阶段，配合 sprint/deadline/expectRelease 判断。
iramcli pmp list cards --space <spaceId> --mine --json
# 默认只列进行中阶段（手头在做的）。查「我负责的所有需求」（含已上线/已关闭）加 --all-stages：
iramcli pmp list cards --space <spaceId> --mine --all-stages --json
```

### "我当前工时/负载正常吗"
```bash
iramcli pmp load --json                 # 计划负载：应排/已排人日、负载率、逐日明细（>100% 超载 / 0% 空闲）
iramcli pmp worktime-entities --json    # 本周按天可填的工作项（取 entityId 及各天可填性）
```

### "按天填工时到已有工作项"（写操作，先预览再确认）
```bash
# 1. 先查可填工作项拿 entityId 与可填日期
iramcli pmp worktime-entities --json
# 2. 不带 --confirm 先预览
iramcli pmp percent-fill --entity <entityId> --date 2026-07-29 --json
# 3. 用户确认后再执行（percent 默认 1=当天 100%；projId 自动匹配）
iramcli pmp percent-fill --entity <entityId> --date 2026-07-29 --confirm --json
```

## Notes

- **写操作走预览→确认**：`fill` / `assign` / `percent-fill` / `create` / `edit` / `delete` 带 `[--confirm]` 才执行，不带仅预览（`fill`/`assign` 也支持 `--dry-run`）。**agent 必须先预览给用户看，得到确认后才加 `--confirm`。**
- **失效识别**：行云/pmp 是 HTTP 200 但业务码 `500400` / `success:false` / message 含 login 视为登录失效。
- 破坏性命令会改真实项目数据，谨慎操作；测试残留记得清理。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效 / 4 业务错误 / 5 网络或平台错误。
