---
name: iramcli-ducc
description: 用 iramcli 只读查询 JD DUCC 配置中心（taishan.jd.com → console.ducc.jd.com）——按命名空间/配置/profile 定位并读取配置项 value，或列出某配置树下全部 key。触发词：DUCC、配置中心、查配置、看配置项、读配置、某个 key 的值、namespace/configuration/profile、配置 value、列配置 key、ducc config。
---

# iramcli ducc —— DUCC 配置中心（只读）

通过 `iramcli ducc <action>` 直接读 DUCC 内部 API（纯 API，只读）。请求发到 `taishan.jd.com`，靠 `x-proxy-opts` 头由 taishan 网关代理到 `console.ducc.jd.com`。

## 前置

- **认证与行云互通**：DUCC 登录域 `taishan.jd.com` 与行云同为 `.jd.com` SSO，登录态相互复用。若已 `iramcli xingyun login` 登录过行云，ducc **无需单独登录**（`getCookieOrThrow` 自动回退到行云 cookie）。
- 也可单独登录：`iramcli ducc login`（弹独立 Chrome 抓 `.jd.com` SSO cookie）。
- cookie 失效时任意命令加 `--auto-login` 自动弹浏览器重登。
- 给 agent 消费时统一加 `--json`。

## 能力边界（必读）

- **只读**：不支持新增 / 修改 / 删除 / 发布配置。要改配置去 DUCC 控制台网页操作。
- **必须给全三级定位参数**：`--namespace` / `--configuration` / `--ducc-profile` 三者要对应**同一棵配置树**，定位错会查不到。

## 定位参数（config / list 必填）

三个参数都支持三种写法，仅名称时会自动调 search 接口解析 id：

| 写法 | 示例 | 说明 |
|------|------|------|
| 纯 id | `20644` | 最快，跳过名称解析 |
| 纯 name/code | `ccs-mob-erp` | 自动解析 id；跨租户重名会报错让你消歧 |
| name:id 或 id:name | `ccs-mob-erp:20644` | 明确指定，重名时用它消歧 |

**id 从哪来**：从 DUCC nswork 页面 URL 的 query 参数取——`nsId`=namespace、`cId`=configuration、`envId`=ducc-profile。
例 `...nswork?nsId=20644&cId=2529158&envId=3112424...` → `--namespace 20644 --configuration 2529158 --ducc-profile 3112424`。

## 典型任务流程（Agent 必读）

### "先看这个配置树下有哪些 key"

```bash
# 拿到 URL 里的 id 直连（最快），或用名称
iramcli ducc list --namespace ccs-mob-erp --configuration pre.business \
  --ducc-profile DUCC_DEFAULT_PROFILE --json
# 可加关键词过滤：
iramcli ducc list version --namespace 20644 --configuration 2529158 --ducc-profile 3112424
```

### "读某个 key 的值"

```bash
# 默认只输出纯 value（脚本友好）
iramcli ducc config last.app.version --namespace ccs-mob-erp \
  --configuration pre.business --ducc-profile DUCC_DEFAULT_PROFILE
# → 1.4.2

# 要 value + 定位信息用 --details；给 agent 用 --json
iramcli ducc config last.app.version --namespace 20644 --configuration 2529158 \
  --ducc-profile 3112424 --json
```

## 命令参考

### 认证

| 命令 | 用途 |
|------|------|
| `login` | 打开浏览器登录 DUCC 并抓 cookie（一般无需——可复用行云登录态） |
| `auth-status` | 查看登录态（会提示能否复用行云 SSO） |

### 查询命令

| 命令 | 用途 |
|------|------|
| `config <key> [选项]`（别名 `get`） | 读单个配置项的 value |
| `list [keyword] [选项]` | 列出配置树下全部 key（可按关键词过滤 key） |

### 选项

| 选项 | 说明 |
|------|------|
| `--namespace <ns>` | 命名空间 id / name / name:id（必填） |
| `--configuration <cfg>` | 配置 id / name / name:id（必填） |
| `--ducc-profile <profile>` | 环境 profile id / name / name:id（必填） |
| `--config-env online\|pre` | 业务环境：idc/生产=online（默认），预发=pre（对应 fromRelease） |
| `--env prod\|test` | DUCC 环境，prod→console.ducc.jd.com（默认），test→test2.ducc.jd.com |
| `--page-size <n>` | items/search 单页条数（1-200） |
| `--max-pages <n>` | 最大翻页数（1-100） |
| `--details` | config 输出 value + 定位详情（默认只输出纯 value） |

## Notes

- **id 直连比名称快**：名称解析要多打 1-3 次 search 接口；已知 id（从 nswork URL 拿）时直接传 id 省往返。
- `config` 未找到 key 返回退出码 4；缺参数返回 2。请先确认三级定位参数对应同一配置树、`config-env` 正确。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效 / 4 业务错误（未找到 key 等）/ 5 网络或平台错误。
- `--json` 模式结果与错误都走 stdout，靠 `ok` 字段判断；`config` 非 json 默认只打印裸 value（无多余文本，便于脚本 `$(...)` 取值）。
