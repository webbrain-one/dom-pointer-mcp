# iramcli

京东科技多功能原子 CLI。功能域：

- `db`：在 MyDB 平台（`https://mydb.jdfmgt.com/`）执行 SQL 查询。
- `xingyun`：行云部署（`xingyun.jd.com`）应用管理——查状态、构建、部署、回滚、扩缩容、看日志。
- `auth`：MyDB 登录态管理。

设计原则：**原子功能**，业务/环境语义交给 skill 编排。零第三方依赖（Node v20+ 内置 `fetch` / `WebSocket` / `child_process`）。

## 安装

`iramcli` 与 `dom-pointer`（浏览器自动化 MCP）打包在同一个内网 npm 包 `@jd/iramcli` 里，一次安装两命令齐备：

```bash
npm install -g @jd/iramcli --registry=http://registry.m.jd.com
iramcli --help          # CLI
dom-pointer --help      # MCP server（供 AI agent 注册）
```

更新（同时更新 CLI 与 MCP）：

```bash
npm install -g @jd/iramcli@latest --registry=http://registry.m.jd.com
```

接入 AI agent + 铺设 Chrome 扩展：`dom-pointer config <tool>`（会把扩展铺到 `~/.iramcli/extension`，按提示在 chrome://extensions 加载）。

## 命令

### auth —— 登录态管理

```bash
iramcli auth login    # 打开浏览器（默认 Chrome）登录 MyDB，自动抓取 cookie 缓存到 ~/.iramcli/cookies.json
iramcli auth status   # 查看当前登录态
```

首次或 cookie 失效时会拉起一个**独立临时 profile** 的 Chrome 窗口，你登录一次即可（`rememberMe` 长期有效，之后很久不用重登）。不打扰你日常的 Chrome。

### db —— MyDB SQL 查询

```bash
# 按数据源名查询（自动解析 dbId）
iramcli db query --ds urge_cloud_flow_new --sql "SELECT * FROM mob_swechat_contact LIMIT 5"

# SQL 三种传入方式，优先级 --sql > --file > stdin
iramcli db query --ds ccs_mob_erp --file query.sql
echo "SELECT ..." | iramcli db query --ds ccs_mob_erp

# 给 skill 消费：结构化 JSON
iramcli db query --ds ccs_mob_erp --sql "SELECT 1" --json

# 列出所有可用数据源
iramcli db list-ds
iramcli db list-ds --query ccs --json
```

`db query` 选项：

| 选项 | 说明 |
|---|---|
| `--ds <名字>` | 数据源名（对 dbName 包含匹配；schema 精确匹配优先；多命中报错列候选） |
| `--db-id <id>` | 直传 dbId（兜底，跳过名字解析） |
| `--sql "..."` / `--file x.sql` / stdin | SQL 输入（优先级递减） |
| `--limit <n>` | 默认 200 |
| `--offset <n>` | 默认 0 |
| `--json` | 结构化输出（忽略展示配置，永远完整） |
| `--style auto\|horizontal\|vertical` | 表格样式，覆盖配置 |
| `--auto-login` | cookie 缺失/失效时自动弹浏览器登录（默认不弹，报 exit 3 提示手动 login） |

### xingyun —— 行云部署应用管理

行云 API 走 `jcd.jd.com`，鉴权用 `.jd.com` 的 SSO 登录态（与 MyDB 的 `rememberMe` **相互独立**，需单独登录）。

```bash
# 登录（独立临时 profile 的 Chrome，抓全量 .jd.com SSO cookie）
iramcli xingyun login
iramcli xingyun auth-status

# 查询
iramcli xingyun apps [keyword] [--limit 20]      # 我的应用列表
iramcli xingyun app-info <app>                   # 应用详情
iramcli xingyun status <app> [--group <g>]       # 应用全貌（分组/运行态/Pod/版本）
iramcli xingyun groups <app>                     # 分组列表
iramcli xingyun instances <app> --group <g>      # Pod 实例详情
iramcli xingyun builds <app> [--limit 10]        # 构建历史
iramcli xingyun branches <app>                   # 构建分支列表
iramcli xingyun deploy-status <app> --group <g>  # 当前部署状态
iramcli xingyun deploy-history <app> --group <g> # 部署历史
iramcli xingyun domains <app>                    # 域名列表
iramcli xingyun me [app]                         # 当前用户/角色

# 日志
iramcli xingyun log <app> --type startup                     # 容器启动日志（自动选预发分组）
iramcli xingyun log <app> --type runtime --keyword "ERROR"   # 运行日志搜错误
iramcli xingyun log <app> --type build                       # 最近一次构建日志
iramcli xingyun build-log <app> --index 1 --tail 50 --output build.log
iramcli xingyun instance-log <app> --group <g> --keyword "/Exception" --lines 200

# 写操作（默认预览，加 --confirm 执行）
iramcli xingyun build <app> --index 1 --confirm --wait
iramcli xingyun deploy <app> --group <g> [--image <img>] --confirm
iramcli xingyun rollback <app> --group <g> --confirm
iramcli xingyun scale <app> --group <g> --count 2 --confirm
```

- **写操作预览→确认**：不带 `--confirm` 仅预览将执行的操作；带 `--confirm` 才真正执行。
- `--group` 是分组名（从 `groups` 获取）；`--index` 对应 `builds` 输出的序号（第 1 行=1）。
- `deploy` 不指定 `--image` 时自动选最近一次成功构建的制品。
- `log`/`build-log`/`instance-log` 直接输出纯文本日志（`--json` 时包在 JSON 里）。
- 所有命令支持 `--json`（skill 消费）和 `--auto-login`（cookie 失效自动弹浏览器）。

## 输出

- **默认表格**（给人看）：窄表横排、宽表（>阈值列）自动竖排 `key: value`，末尾摘要行（行数/耗时/数据源+dbId）。
- **`--json`**（给 skill 消费）稳定 schema：
  ```json
  {
    "ok": true,
    "datasource": { "ds": "...", "dbId": 37037, "dbName": "..." },
    "duration": 8,
    "rowCount": 1,
    "columns": [ { "name": "id", "type": "BIGINT(20)" } ],
    "rows": [ { "id": "1", "...": "..." } ]
  }
  ```
  失败：`{ "ok": false, "errorType": "sql|auth|args|network", "message": "...", "detail": {...} }`
  - 值原样字符串，不做类型转换；rows 为对象数组。

## 退出码

| 码 | 含义 |
|---|---|
| 0 | 成功 |
| 2 | 参数错误（缺 SQL/数据源、`--ds` 多命中） |
| 3 | 认证失效，需运行 `iramcli auth login` |
| 4 | SQL 执行错误（平台返回 errMsg） |
| 5 | 网络/平台不可达 |

`--json` 模式下结果和错误都走 stdout（靠 `ok` 判断）；人读模式错误走 stderr（中文）。

## 配置

`~/.iramcli/config.json`（按需自动生成，可编辑）：

```json
{
  "browserPath": "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "db": {
    "tableStyle": "auto",
    "wideThreshold": 6,
    "defaultLimit": 200
  }
}
```

优先级：命令行参数 > config.json > 内置默认。`browserPath` 可指向任意 Chromium 系浏览器（Chrome/Edge/Brave/Chromium）；非 Chromium（Safari/Firefox）不支持。

cookie 存 `~/.iramcli/cookies.json`（权限 600，按域存储）。

## 扩展新功能域

1. 新增 `commands/<domain>.js`，导出 `async run(argv)`。
2. 在 `bin/iramcli.js` 的 `DOMAINS` 注册一行。
3. 复用 `lib/`（http/auth/output/args/config）。

## 目录结构

```
bin/iramcli.js          # 入口：解析 domain 并 dispatch
lib/
  args.js              # 零依赖参数解析
  config.js            # ~/.iramcli 路径、config 读写、浏览器探测
  http.js              # 带 cookie 请求 + 403 认证失效判定
  chrome-cdp.js        # 拉起浏览器独立 profile + CDP 抓 cookie
  auth.js              # cookie 按域存取 + login/status 编排
  output.js            # 表格（横/竖排）+ JSON 渲染
commands/
  db.js                # db 域：query / list-ds
  auth.js              # auth 域：login / status
  xingyun.js           # xingyun 域：行云部署应用管理（18 个子命令）
```
