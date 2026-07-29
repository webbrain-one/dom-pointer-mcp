---
name: iramcli-logbook
description: 用 iramcli 检索 Logbook（DongMonitor，dongmonitor.jd.com）线上日志——按关键词在指定应用的现场日志/历史日志里 grep，支持指定机器、路径、正则、排除词、时间范围；也可列出当前 erp 名下应用。触发词：查日志、线上日志、Logbook、DongMonitor、grep 日志、看报错日志、NullPointerException、超时日志、按关键词搜日志、历史日志、现场日志、某台机器的日志。
---

# iramcli logbook —— Logbook（DongMonitor）日志检索

通过 `iramcli logbook <action>` 直接检索 DongMonitor 线上日志（纯 API）。请求发到 `dongmonitor.jd.com/api`，靠 `x-proxy-opts` 头由前端网关转发到内网服务。

## 前置

- **独立登录态**：Logbook 走 `origin-gateway-new` OIDC，与行云 cookie **不通用**，需单独 `iramcli logbook login`。登录时会用 SSO cookie 打 OIDC 换 `ssa.origin-gateway` 会话 cookie，并顺带读页面里的 erp 缓存起来（`pin` 头需要）。
- cookie 失效时任意命令加 `--auto-login` 自动弹浏览器重登。
- 给 agent 消费时统一加 `--json`。

## 命令参考

| 命令 | 用途 |
|------|------|
| `login` | 打开浏览器登录 Logbook 并抓 cookie（独立 SSO，不与行云互通） |
| `auth-status` | 查看登录态 |
| `apps [--keyword <kw>] [--erp <erp>] [--platform jdos]` | 列出当前 erp 名下登记的应用（注意：≠ 可 grep 的全部应用） |
| `grep <关键词> --app <应用> [选项]` | 按关键词检索日志 |

### grep 选项

| 选项 | 说明 |
|------|------|
| `--mode live\|history` | live=现场日志（默认）；history=历史日志 |
| `--host <IP>` | 指定单台机器；不传查全部 host |
| `--exact-path <路径>` | 精确日志文件路径 |
| `--path-keyword <kw>` | 按路径关键词筛选日志文件 |
| `--limit <n>` | 最大匹配行数（默认 500） |
| `--range 1\|2\|3` | 现场扫描范围：1=100M 2=500M 3=1G（默认 3） |
| `--regex` | 正则匹配（`.*` 模糊 / `a.*b` 与 / `a\|b` 或；性能较差，非必要用完全匹配） |
| `--exclude <词[,词2]>` | 排除关键字（含这些词的行不返回，逗号分隔） |
| `--ignore-case` | 忽略大小写 |
| `--forward` | 现场日志正向查询（默认反向，先看最新） |
| `--start-time / --end-time` | 历史日志时间范围（ISO 日期或毫秒时间戳） |
| `--hours <n>` | 历史日志回溯小时数（默认 2；start-time 优先） |
| `--search-timeout <秒>` | 检索总预算（live 默认 30，history 默认 60） |
| `--erp <erp>` | 指定 pin（默认登录时自动抓取并缓存，一般无需手动传） |

## 典型任务流程（Agent 必读）

### "查某应用最新的报错日志"
```bash
iramcli logbook grep "NullPointerException" --app ccs-am-server --json
```

### "在某台机器上按订单号查"
```bash
iramcli logbook grep "orderId=123" --app ccs-am-server --host 6.48.84.106 --limit 200 --json
```

### "查一段时间内的历史日志"
```bash
iramcli logbook grep "timeout" --app ccs-am-server --mode history \
  --start-time 2026-07-25 --end-time 2026-07-26 --json
```

## Notes

- **应用名要准**：`--app` 是应用（appName）标识，不确定时先问用户或看行云部署里的应用名；`apps` 列的是当前 erp 名下应用，未必等于可 grep 的全部应用。
- **现场 vs 历史**：`live` 扫在线机器现有日志文件（快，看最新用它）；`history` 查归档，需给时间范围。
- **正则慎用**：`--regex` 性能较差，能用完全匹配就别开。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效（跑 `iramcli logbook login`）/ 4 业务错误 / 5 网络或平台错误。
