---
name: iramcli-db
description: 用 iramcli 在 MyDB 平台（mydb.jdfmgt.com）执行 SQL 查询——弹浏览器登录、按数据源名跑 SQL、列出可用数据源。触发词：查数据库、查数据、跑 SQL、执行 SQL、MyDB、数据源、查表、SELECT、看数据库、DB 查询、MyDB 登录、数据库登录、查生产库数据（预发）。
---

# iramcli db —— MyDB SQL 查询

通过 `iramcli db <action>` 在 MyDB 平台（`mydb.jdfmgt.com`）执行 SQL。

## 前置

- 需先登录一次 MyDB：`iramcli db login`（弹独立 Chrome，登录后抓 `rememberMe` cookie）。查登录态用 `iramcli db status`。
- **MyDB 登录态独立**：用自己的 `rememberMe`，与行云/JoySpace 的 `.jd.com` SSO **互不通用**，各登各的。`rememberMe` 长期有效，登一次能用很久。
- cookie 失效时任意命令加 `--auto-login` 会自动弹浏览器重登（默认不弹，报 exit 3 提示手动 login）。
- 给 agent 消费时统一加 `--json`。

## 命令参考

| 命令 | 用途 |
|------|------|
| `login` | 打开浏览器登录 MyDB 并抓取 `rememberMe` cookie |
| `status` | 查看当前登录态 |
| `list-ds [--query <关键字>]` | 列出所有可用数据源（schema / dbId / dbType / dbName） |
| `query --ds <名字> --sql "..."` | 按数据源名执行 SQL |
| `query --db-id <id> --sql "..."` | 直传 dbId 执行（跳过名字解析） |

### query 选项
| 选项 | 说明 |
|------|------|
| `--ds <名字>` | 数据源名（对 dbName 包含匹配；schema 精确匹配优先；多命中报错并列候选） |
| `--db-id <id>` | 直传 dbId（兜底，跳过名字解析） |
| `--sql "..."` / `--file x.sql` / stdin | SQL 输入，优先级递减（`--sql` > `--file` > 管道） |
| `--limit <n>` | 默认 200 |
| `--offset <n>` | 默认 0 |
| `--json` | 结构化输出（给 skill 消费） |
| `--style auto\|horizontal\|vertical` | 表格样式 |
| `--auto-login` | cookie 缺失/失效时自动弹浏览器登录 |

## 典型任务流程（Agent 必读）

### "查一下 X 数据源里的某表"
```bash
iramcli db list-ds --query ccs --json          # 1. 先找数据源名（不确定 --ds 传什么时）
iramcli db query --ds urge_cloud_flow_new --sql "SELECT * FROM mob_swechat_contact LIMIT 5" --json
```

### "数据源名记不全 / 多命中"
- `--ds` 对 dbName 做包含匹配；若命中多个会报 exit 2 并列出候选，按候选把名字写更精确，或直接用 `--db-id`。
```bash
iramcli db query --ds ccs_mob_erp --sql "SELECT COUNT(*) FROM xxx" --json
# 报多命中 → 看候选 → 用精确 schema 名或 --db-id 重试
```

### "SQL 很长 / 来自文件"
```bash
iramcli db query --ds ccs_mob_erp --file query.sql --json
echo "SELECT ..." | iramcli db query --ds ccs_mob_erp --json    # 管道
```

## 输出 schema（--json）

成功：
```json
{
  "ok": true,
  "datasource": { "ds": "...", "dbId": 37037, "dbName": "..." },
  "duration": 8,
  "rowCount": 1,
  "columns": [ { "name": "id", "type": "BIGINT(20)" } ],
  "rows": [ { "id": "1" } ]
}
```
失败：`{ "ok": false, "errorType": "sql|auth|args|network", "message": "...", "detail": {...} }`
- 值原样字符串，不做类型转换；`rows` 为对象数组。
- `list-ds --json` 返回 `{ ok, count, datasources }`。

## Notes

- **数据源名 = dbName 里的 schema**：`list-ds` 输出的 `schema` 列即可直接作为 `--ds` 值。
- SQL 结果默认表格展示（人读）；宽表自动竖排 `key: value`。
- 退出码：0 成功 / 2 参数错误（缺 SQL/数据源、`--ds` 多命中）/ 3 认证失效（跑 `iramcli db login`）/ 4 SQL 执行错误（平台返回 errMsg）/ 5 网络/平台不可达。
- 这是**只读查询取向**的原子工具；具体查哪张表、什么业务语义交给上层判断。复杂的多表/业务查询建议配合 joytest MCP 的 db_* 能力（有 catalog / 枚举 / 软删元数据）。
