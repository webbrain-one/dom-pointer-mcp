---
name: iramcli-browser
description: 用 iramcli 驱动本机 Chrome 做浏览器自动化——通过 dom-pointer 扩展的调试通道执行导航/点击/输入/截图/DOM 快照/等待元素/文件上传/网络抓包，复用用户已登录的真实 Chrome 会话。触发词：browser、浏览器自动化、点击页面、填表单、截图、抓包、network、DOM 快照、waitfor、attach、navigate、evaluate、控制标签页、切换 tab、模拟设备。
---

# iramcli browser —— 浏览器自动化（dom-pointer 通道）

通过 `iramcli browser <action>` 驱动用户当前的 Chrome，命令经 `:7007` WebSocket 转发给 dom-pointer 扩展，由扩展调用 `chrome.debugger` 执行。**复用用户已登录的真实会话**，登录态 / Cookie / 站内业务权限跟人工浏览完全一致。

## 前置

- **dom-pointer 扩展已安装并开启**：Chrome 扩展页确认 dom-pointer 已启用；扩展未连时任何命令都会失败（错误 `extension-not-connected` 或"无法连接 dom-pointer 服务"）。
- **本地 server 在跑**：dom-pointer 的 `:7007` WebSocket server 必须监听中（`iramcli` 与扩展都连它）。端口可通过 `~/.iramcli/config.json` 的 `websocketPort` 覆盖。
- **Chrome 处于登录态**：命令沿用当前浏览器的登录 cookie，若目标站点没登录先用人工登。
- 给 agent 消费统一加 `--json`。

## 会话说明（必读）

Chrome 的调试 API 有两种用法，iramcli 都支持：

- **一次性命令**：`navigate` / `click` / `screenshot` 等——扩展**用完即走**，Chrome 顶部的"调试黄条"一闪就消失。适合一次拿一个结果的场景。
- **常驻抓包会话**：要抓 `network` 请求必须先 `attach`——扩展会开一个持续附着的 debugger session，黄条**常驻**直到 `detach`（或关标签）。`network` / `network-get` 只能读**该 session 期间**发生的请求。

典型抓包流程：

```bash
iramcli browser attach --tab 123 --json                   # 1. 附着到目标 tab（黄条亮起）
# 让用户/脚本触发页面里的业务操作
iramcli browser network --tab 123 --filter api --limit 50 --json   # 2. 列请求
iramcli browser network-get <reqId> --json                         # 3. 取详情（含请求体）；加 --body 附响应体
iramcli browser detach --tab 123 --json                            # 4. 结束（黄条消失）
```

## 目标标签（--tab）

- 所有命令都接受 `--tab <id>`，缺省作用于**当前活动标签**。
- 不知道 id 时先 `iramcli browser tabs --json` 查所有 tab（返回 `id / url / title / active`）。
- 抓包时**必须显式传 --tab**，避免中途切窗口丢失 session 目标。

## 典型任务流程（Agent 必读）

### "打开页面，点个按钮，截图"

```bash
iramcli browser navigate "https://joyspace.jd.com" --json
iramcli browser waitfor "button.login" --timeout 10 --json
iramcli browser click "button.login" --json
iramcli browser screenshot --path /tmp/after-click.png --json
```

### "抓这个页面点击后触发的接口"

```bash
iramcli browser tabs --json                                # 拿到目标 tab id
iramcli browser attach --tab 123 --json                    # 开抓包会话
iramcli browser click "button.submit" --tab 123 --json     # 触发业务
iramcli browser network --tab 123 --filter /api/ --type xhr --limit 30 --json
iramcli browser network-get <reqId> --body --tab 123 --json
iramcli browser detach --tab 123 --json
```

### "在页面里跑一段 JS 拿结构化数据"

```bash
iramcli browser evaluate "JSON.stringify(Array.from(document.querySelectorAll('.item')).map(e=>e.innerText))" --json
```

### "拿一份 DOM 快照喂给 LLM"

```bash
iramcli browser snapshot --json          # 结构化 accessibility 快照（推荐给 agent）
iramcli browser content --html --json    # 原始 HTML 全文
```

## 命令参考

### 单发交互

| 命令 | 用途 | 示例 |
|------|------|------|
| `navigate <url>` | 打开 URL（当前或指定 tab） | `browser navigate https://... --json` |
| `evaluate <js>` | 在页面上下文执行 JS，返回结果 | `browser evaluate "document.title"` |
| `click <sel>` | 点击匹配的第一个元素 | `browser click "button.ok"` |
| `type <sel> <text>` | 聚焦到元素并输入文本 | `browser type "input#q" "hello"` |
| `press <key>` | 发送单个按键（如 `Enter` / `Escape`） | `browser press Enter` |
| `hover <sel>` | 鼠标悬停 | `browser hover ".menu"` |
| `scroll [--dy N] [--dx N]` | 滚动像素（正负均可） | `browser scroll --dy 800` |
| `screenshot [--path f]` | 视口截图；给 `--path` 就落盘，否则返回 base64 | `browser screenshot --path /tmp/a.png` |
| `snapshot` | 结构化 accessibility 快照（agent 友好） | `browser snapshot --json` |
| `content [--html]` | 抓取页面文本；加 `--html` 抓原始 HTML | `browser content --html --json` |
| `waitfor <sel> [--timeout s]` | 等元素出现，`--timeout` 单位秒 | `browser waitfor ".loaded" --timeout 15` |
| `upload <sel> <file>` | 给 `<input type=file>` 塞文件路径 | `browser upload "input[type=file]" /tmp/a.pdf` |
| `emulate [--w --h --mobile \| --reset]` | 模拟视口/移动端；`--reset` 复位 | `browser emulate --w 375 --h 812 --mobile` |

### 标签管理

| 命令 | 用途 | 示例 |
|------|------|------|
| `tabs` | 列出所有 tab（id / url / title / active） | `browser tabs --json` |
| `newtab <url>` | 新开标签打开 URL | `browser newtab https://...` |
| `closetab <id>` | 关闭指定 tab | `browser closetab 123` |
| `reload` | 刷新 | `browser reload --tab 123` |
| `back` / `forward` | 后退 / 前进 | `browser back` |
| `dialog [accept\|dismiss] [--text ...]` | 处理原生 `alert/confirm/prompt`（默认 accept） | `browser dialog dismiss` |

### 抓包会话

| 命令 | 用途 | 示例 |
|------|------|------|
| `attach [--tab N]` | 附着 debugger（黄条常驻） | `browser attach --tab 123` |
| `detach` | 结束 debugger 会话 | `browser detach --tab 123` |
| `network [--filter --type --limit]` | 列 session 内已抓到的请求；`--filter` 关键词、`--type` 如 `xhr/fetch/document/...`、`--limit` 条数 | `browser network --filter /api/ --type xhr --limit 50` |
| `network-get <reqId> [--body]` | 取某请求详情（含请求体），`--body` 再附响应体 | `browser network-get abc123` |
| `status` | 当前会话状态（attached tab、请求数等） | `browser status --json` |

### 通用选项

| 选项 | 说明 |
|------|------|
| `--tab <id>` | 指定目标 tab（缺省当前活动标签） |
| `--json` | 输出 JSON（agent 消费必开） |

## Notes

- **不要在开着 DevTools 的 tab 上 attach**：Chrome 同一 tab 的 debugger 具有独占性，DevTools 已占用时 `attach` 会失败，先关 DevTools 或换标签。
- **抓包只覆盖 attach 之后**：`network` 拿不到 attach 之前的历史请求；要抓完整流程，先 `attach`，再触发业务动作。
- **一次性命令自带 attach/detach**：单发命令会短暂借用 debugger 通道（黄条闪一下），无需手动 attach。
- **selector**：所有 `<sel>` 是标准 CSS 选择器；找不到元素通常表现为超时或"命令失败"。
- 退出码：`0` 成功 / `2` 参数错误（缺 action / 用法错误）/ `3` 扩展未就绪或命令失败（含 `extension-not-connected`、`no-active-tab`、attach 失败、超时等）。
- 常见错误：
  - `extension-not-connected`：dom-pointer 扩展未装或未开启，也可能 `:7007` server 没起。
  - `no-active-tab`：没指定 `--tab` 且当前无活动标签，显式传 `--tab <id>`。
  - `attach 失败`：目标 tab 上已经开了 DevTools 或已有其他 debugger，关掉再试。
- `--json` 模式结果与错误都走 stdout，靠 `ok` 字段判断；非 json 模式失败信息走 stderr。
