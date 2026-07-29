---
name: iramcli-jes
description: 用 iramcli 查询 JD 泰山 tpaas Elasticsearch——执行 ES 查询 DSL（execEsCommand）、列 ES 实例（集群）、查索引模板列表与模板详情（settings/mappings）。先靠 instance-list/template-* 摸清集群与字段，再写 query。触发词：JES、泰山 ES、tpaas ES、Elasticsearch 查询、查索引、ES 集群、索引模板、mapping、template、查 ES 数据、index_swechat_record、ES DSL。
---

# iramcli jes —— 泰山 tpaas Elasticsearch 查询

通过 `iramcli jes <action>` 直连泰山 tpaas ES。四个命令可串成一条**探索链路**：先摸清集群、索引模板、mapping 字段，再据此写查询。

## 前置与认证（必读——两套认证并存）

jes 域涉及两个不同鉴权体系，登录态分开存，互不干扰：

| 命令 | 后端 | 鉴权 | 登录方式 |
|------|------|------|----------|
| `query` | `esm-admin-tpaas.jd.com`（execEsCommand） | `.jd.com` SSO | 复用行云 cookie，或 `iramcli jes login` |
| `instance-list` / `template-list` / `template-detail` | `es.tpaas.jd.com/openApi`（jdcloud UAS） | jdcloud UAS（`uas_token_*` 挂 `.jdcloud.com`） | `iramcli jes login`（会一并登 tpaas） |

- **query** 与行云同为 `.jd.com` SSO，若已 `iramcli xingyun login` 过则通常无需再登。
- **instance/template 三命令** 走独立的 tpaas UAS 登录态（复用不了行云 SSO）。`iramcli jes login` 会**依次登 query 与 tpaas 两套**，一次搞定；也可 `iramcli jes login --tpaas-only` 只补 tpaas、`--skip-tpaas` 只登 query。
- cookie 失效时任意命令加 `--auto-login` 自动弹浏览器重登。
- 给 agent 消费统一加 `--json`。

```bash
iramcli jes login          # 依次登 query（可复用行云）+ tpaas（jdcloud UAS）
iramcli jes login --skip-tpaas   # 只登 query
iramcli jes login --tpaas-only   # 只登 tpaas（模板接口用）
iramcli jes status         # 查 query 与 tpaas 两侧登录态
```

## 已知集群（region jdtechcn-north-1）

| 集群名(--cluster) | clusterId(query 用) | instanceId(模板用) | 用途 |
|---|---|---|---|
| `ccs-pre` | 1793 | es-v4vwhii0g4 | **预发** |
| `ccs-mob-console` | 1960 | es-n8g5iua8ud | **生产** |
| `ccs-quality` | 2046 | es-ozewy2tahr | 云催质检 |
| `jes-core_ps_urge_record` | 659 | es-8qzp2qmfim | 催记(5.4.3) |

> 一个集群有两套 id：query 用数字 `clusterId`、模板接口用字符串 `instanceId`。**四个命令都支持 `--cluster <名>` 自动解析**，不用记 id。id 会变时用 `instance-list` 现查。

## 典型任务流程（Agent 必读）——探索链路

不熟悉某集群/索引时，按顺序摸清再写 query（全程用同一个 `--cluster` 名）：

```bash
# ① 列出所有 ES 实例（集群），拿名称/instanceId
iramcli jes instance-list --json

# ② 看某集群有哪些索引模板 + indexPattern
iramcli jes template-list --cluster ccs-pre --json
#   模板多时按名过滤：
iramcli jes template-list --cluster ccs-pre --filter-name index_swechat_record_pre --json

# ③ 看某模板的 mapping 字段（写 query 的字段依据）
iramcli jes template-detail --cluster ccs-pre --template index_swechat_record_pre --json
#   → result 里 mappings.properties 就是可查字段（含类型：keyword/text/date...）

# ④ 据字段写查询（--cluster 自动解析 clusterId + node）
iramcli jes query --cluster ccs-pre --index index_swechat_record_pre_202606 \
  --query '{"size":10,"query":{"term":{"msgType":1}}}' --json
```

### "只查一段 ES 数据"（已知集群/索引）

```bash
# --cluster 按名自动解析 clusterId 和节点，无需手填
iramcli jes query --cluster ccs-pre --index index_swechat_record_pre_202606 \
  --query '{"size":0,"query":{"match_all":{}}}' --json

# query 也可从 stdin 传：
echo '{"size":1,"query":{"match_all":{}}}' | \
  iramcli jes query --cluster ccs-mob-console --index index_swechat_record_202607
```

## 命令参考

### query（execEsCommand，SSO）

在指定集群的索引上执行 `_search` DSL。

| 选项 | 说明 |
|------|------|
| `--index <索引>` | 索引名（必填），支持逗号/通配符（`index_swechat_record_2026*`） |
| `--query <DSL>` | ES 查询 JSON（必填），也可 stdin 传入；非法 JSON 直接拒 |
| `--cluster <名>` | 集群名，自动解析 clusterId + 取第一个节点（**推荐**，唯一子串匹配，多匹配报错列候选） |
| `--cluster-id <数字id>` | 直接指定数字 clusterId（如 1793），跳过名称解析 |
| `--node <ip:port>` | 直接指定 ES 节点，省去查节点 |
| `--env prod\|test` | 环境（默认 prod） |

- 输出：ES `_search` 原生响应（`hits` 等）。人读模式把 hits 渲染成表格；聚合/`_cat`/count 无 hits 时打印原始 JSON。
- 单次 `size` 上限约 1000，超量用 `search_after` 分页。

### instance-list（UAS，需先 jes login）

| 选项 | 说明 |
|------|------|
| `--name <名>` | 按 instanceName 过滤 |
| `--status <状态>` | 按状态过滤（如 running） |
| `--page-size <n>` | 单页条数（默认 50） |

### template-list / template-detail（UAS，需先 jes login）

| 选项 | 说明 |
|------|------|
| `--cluster <名>` | 集群名，按名解析 instanceId（也认直接传 instanceId） |
| `--instance-id <id>` | 直接指定 instanceId（优先级最高） |
| `--env pre\|prod` | 不给 cluster/instance-id 时按 env 映射（pre=es-v4vwhii0g4 / prod=es-n8g5iua8ud） |
| `--template <模板名>` | template-detail 必填，如 `index_swechat_record_pre` |
| `--filter-name <名>` | template-list 按模板名过滤 |

- 集群定位优先级：`--instance-id` > `--cluster`（按名查）> `--env` 映射。
- template-detail 的 `result` 是 JSON 字符串，工具已二次 parse；`mappings.properties` 即可查字段。

## Notes

- **query 与 tpaas 命令登录态分开**：query 走 SSO、instance/template 走 UAS。三命令报 "uas not found" / auth 失效就 `iramcli jes login`（或加 `--auto-login`）。
- **两套 id 别混**：`--cluster-id`（数字，query）≠ `--instance-id`（es-xxx，模板）。统一用 `--cluster <名>` 最省心。
- 退出码：0 成功 / 2 参数错误 / 3 未登录或登录态失效 / 4 业务错误 / 5 网络或平台错误。
- `--json` 模式结果与错误都走 stdout，靠 `ok` 字段判断。
- **索引/字段业务语义**（个微 index_swechat_record 的字段含义、msgType 取值、按月分片索引名、DSL 配方等）见 `swx-es` skill；本 skill 只管「怎么用 iramcli 打通 tpaas ES」，不重复业务字段字典。
