---
name: iramcli-joyspace
description: 用 iramcli 操作 JoySpace 云文档（joyspace.jd.com）——搜索/浏览团队空间与文件夹、查文档元数据、用类型或模板建文档、复制/移动/收藏/删除文档、导出表格为 xlsx。触发词：JoySpace、云文档、读文档、搜文档、找文档、看需求/设计文档、列文档、团队空间、文件夹、创建文档、建文档、用模板、复制文档、移动文档、整理文档、收藏、删除文档、导出表格、导出 xlsx。
---

# iramcli joyspace —— JoySpace 云文档管理

通过 `iramcli joyspace <action>` 直接操作 JoySpace 内部 API（纯 API 命令集，DOM 操作型命令未迁移）。

## 前置

- **认证与行云互通**：JoySpace 与行云同为 `.jd.com` SSO，登录态相互复用。若已 `iramcli xingyun login` 登录过行云，joyspace **无需单独登录**即可直接用（`getCookieOrThrow` 会自动回退到行云 cookie）。
- 也可单独登录 JoySpace：`iramcli joyspace login`（弹独立 Chrome 抓 `.jd.com` SSO cookie）。
- cookie 失效时任意命令加 `--auto-login` 会自动弹浏览器重登。
- **doc-id / URL 通用**：所有接受文档参数的命令都能吃完整 URL（`https://joyspace.jd.com/pages/xxx`、`/sheets/xxx`、`/folder/xxx`）或纯 ID，内部会自动解析。
- **team-id / folder-id 从哪来**：先 `list spaces` 拿团队空间 ID（url 里 `/teams/<teamId>`），再 `list space --space-id <teamId>` 逐层拿 folder-id（url 里 `/teams/<teamId>/<folderId>`）。
- 给 agent 消费时统一加 `--json`。

## 能力边界（必读）

- **协作文档正文读取**：正文走 WebSocket OT 协同协议，纯 API 拿不到。`view` 对协作文档会经 **dom-pointer 浏览器扩展**抓渲染后的 Slate 正文（需扩展开启且浏览器已登录 JoySpace）；`--meta-only` 只读元数据。表格类文档 `view` 走 export 解析为行列。
- **协作文档正文写入**：用 `write`（见写操作命令表）。同样经浏览器扩展——打开文档 → 拿 Slate 编辑器实例 → markdown 转 Slate 节点后 `apply insert_node`，OT 自动同步服务端。**无纯 REST 写正文接口**，故 `write` 依赖浏览器扩展 + 该浏览器已登录 JoySpace。
- **表格可导出**：表格类文档用 `export` 导出 xlsx（协作文档正文不能这样导）。
- **未迁移的 DOM 型命令**：rename / share / comment / mention / history / rollback 依赖浏览器渲染或 UI 操作，iramcli **不提供**，需要时用 joytest MCP 或浏览器。
- **`list recent` / `list created` 不支持**：依赖浏览器渲染，会报错。改用 `list spaces / space / folder / personal`，或 joytest MCP。

## 典型任务流程（Agent 必读）

### "帮我找 X 文档并看看内容"

```bash
iramcli joyspace search "X关键词" --json           # 1. 搜到文档，拿 url / page_id
iramcli joyspace view <doc-url> --json             # 2. 读正文（协作文档经浏览器抓 Slate 正文；表格类导出解析为行列）
```

### "用周报模板建一篇文档"

```bash
iramcli joyspace template --json                        # 1. 列模板分类（可选浏览）
iramcli joyspace template "周报" --json                 # 2. 浏览某分类下模板
iramcli joyspace template use "周报模板" --title "本周周报" --json   # 3. 用模板创建，返回新文档 url
```

### "新建一篇文档并写入 markdown 正文"（需浏览器扩展 + 已登录 JoySpace）

```bash
iramcli joyspace create doc --title "本周总结" --json           # 1. 建空文档，拿 id/url
iramcli joyspace write <doc-id> --file summary.md --json        # 2. 灌入 markdown 正文（末尾追加）
# 或直接给内容（命令行里字面 \n 会还原为换行）：
iramcli joyspace write <doc-id> --content "# 标题\n正文 **加粗**\n\n- 列表项" --json
```

> `write` 支持标题/段落/列表(含任务/嵌套)/引用/代码块/表格/分割线/行内(粗斜删码链接)。`--position` 控制插入点：`end`(默认末尾) / `start`(标题后) / 数字(插到该块索引前)。经 dom-pointer 扩展驱动浏览器写入，**该浏览器需已登录 JoySpace**。

### "把这几篇文档整理到某个文件夹"

```bash
iramcli joyspace list spaces --json                                  # 1. 拿团队空间 ID
iramcli joyspace list space --space-id <teamId> --json               # 2. 找目标文件夹 folder-id
iramcli joyspace move <src1,src2> --target <folderId> --json         # 3. 移动（自动识别文档/文件夹，自动取 teamId）
```

### "导出某张表格"

```bash
iramcli joyspace export <sheet-url> --json                    # 默认存 ~/Downloads/<标题>.xlsx
iramcli joyspace export <sheet-url> --output ./data.xlsx --json
```

### "删掉这篇文档"（写操作，先预览）

```bash
iramcli joyspace delete <doc-url> --json            # 1. dry-run 预览（展示给用户确认）
# 用户确认后：
iramcli joyspace delete <doc-url> --execute --json  # 2. 执行（移入回收站）
```

## 命令参考

### 认证

| 命令 | 用途 |
|------|------|
| `login` | 打开浏览器登录 JoySpace 并抓 cookie（一般无需——可复用行云登录态） |
| `status` | 查看登录态（会提示能否复用行云 SSO） |

### 查询命令

| 命令 | 用途 |
|------|------|
| `list spaces [--limit <n>]` | 列出我加入的团队空间（默认 50，上限 500） |
| `list space --space-id <teamId\|url> [--folder-id <id>] [--limit <n>]` | 列团队空间/文件夹内容 |
| `list folder --folder-id <id\|url> [--limit <n>]` | 列指定文件夹内容 |
| `list personal [--limit <n>]` | 列个人空间文档 |
| `view <doc-id> [--images] [--meta-only]` | 读文档：协作文档经浏览器抓 Slate 正文，表格类导出解析为行列；`--meta-only` 只读元数据 |
| `search <query> [--scope auto\|related\|all\|team] [--team <name\|id>] [--type <t>] [--time <r>] [--filter <f>] [--limit <n>]` | 全局搜索文档 |
| `template [<分类\|分类/子类\|recent\|recommend>] [--limit <n>]` | 浏览模板分类/子类/最近/推荐 |
| `template use <模板名\|ID> [--title <标题>]` | 用模板创建文档 |

> `search` 参数：`--type` 可选 doc/文档、sheet/表格、slide/幻灯片、mind/思维导图、multitable/多维表格、whiteboard/白板、folder/文件夹、weekly/周报；`--time` 可选 day/1d、week/1w、month/1m、quarter/3m；`--filter` 可选 createdByMe / receivedByMe / sentByMe / recentlyOpened。`--scope auto` 已合并相关+团队+全部来源，未命中优先**缩短关键词**而非换 scope。

### 写操作命令

| 命令 | 用途 |
|------|------|
| `create <type> [--title <t>] [--space <teamId\|url>] [--folder-id <id>]` | 新建内容（不传 space 落个人空间） |
| `write <doc-id> (--content <md>\|--file <path>) [--position end\|start\|<index>]` | 把 markdown 正文写入协作文档（经浏览器扩展，需浏览器已登录 JoySpace） |
| `copy <doc-id>` | 复制文档副本，返回 copy_url |
| `move <src[,src2]> --target <folderId> [--type auto\|page\|folder] [--team-id <id>]` | 移动到目标文件夹（默认自动检测类型与 teamId） |
| `star <doc-id> [--action toggle\|add\|remove]` | 收藏/取消收藏（默认 toggle） |
| `delete <doc-id> [--execute]` | 删除（默认 dry-run，`--execute` 才移入回收站） |
| `export <sheet-id> [--output <path>] [--title <t>]` | 导出表格为 xlsx（默认存 ~/Downloads/） |

> `create <type>` 可选类型：doc / classic-doc / whiteboard / mindmap / slide / sheet / table / old-table / folder / meeting / weekly / product-doc。

## 写操作安全

- `delete` 遵循 **预览 → 确认** 模式：不带 `--execute` 仅 dry-run 展示待删文档，带 `--execute` 才真删（移入回收站）。**Agent 必须先预览、展示给用户确认后，才执行 `--execute`。**
- `create` / `copy` / `move` / `star` 命令本身返回明确成功状态，状态为 ✅ 即可信任，无需额外 view 验证。

## Notes

- **链式操作**：上游命令输出的 url / copy_url / page_id 可直接喂给下游命令（如 `copy` → 取 copy_url → `move`；`template use` → 取 url → `move`），不要再 search/list 重新查刚操作过的资源。
- `move` 支持多个 source（逗号分隔），会自动逐个判定是文档还是文件夹并异步移动 + 轮询进度；无法自动取 teamId 时用 `--team-id` 指定。
- `export` 仅对表格类文档有效；协作文档正文导出请用 joytest MCP。触发导出后轮询上限 180s。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效 / 4 业务错误 / 5 网络或平台错误。
- `--json` 模式结果与错误都走 stdout，靠 `ok` 字段判断。
