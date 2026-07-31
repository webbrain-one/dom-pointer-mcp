'use strict';

// iramcli agents —— 生成给 AI Agent 的 iramcli 使用指南（USAGE.md），
// 并打印三个主流 AI 编程工具的手动接入片段。零侵入：不改用户任何规则文件。

const path = require('path');
const config = require('../../lib/config');
const { parseArgs } = require('../../lib/args');

const USAGE_FILENAME = 'USAGE.md';
const USAGE_PATH = path.join(config.BASE_DIR, USAGE_FILENAME);

// 权威内容：随 iramcli 版本更新。加新域时改这里即随发布分发。
const USAGE_BODY = `# iramcli 使用指南（给 AI Agent）

本机装有 \`iramcli\`（京东科技多功能原子 CLI）。涉及下列京东内部系统的任务时，**优先直接调用 \`iramcli\`**，不要自己造轮子、也不要走网页操作。

**通用约定**：
- 用法不确定时，先跑 \`iramcli <域> --help\`（或 \`iramcli <域> <命令> --help\`）看真实参数，不要臆造。
- 所有命令都支持 \`--json\`，给 Agent 解析请一律加 \`--json\`（输出 \`{ok, count, rows}\` 结构）。
- 首次用某个域若未登录，命令会提示；可加 \`--auto-login\` 自动拉起浏览器登录，或先 \`iramcli <域> login\`。多数 \`.jd.com\` 域共用 SSO，一次登录多处通用。

**⚠️ 写操作安全铁律（必守）**：所有破坏性 / 写操作（新建、编辑、删除、部署、回滚、填报等）一律走「预览 → 确认」——
- 不带 \`--confirm\`（或 \`--execute\`）时命令**只预览不执行**；带上才真正生效。
- Agent **必须先执行预览、把将要发生的改动给用户看，得到用户确认后再带 \`--confirm\` 执行**。切勿一步到位直接改真实数据 / 部署线上。

---

## 各功能域

### db — MyDB SQL 查询与数据库操作
- 场景：查数据库、执行 SQL、看有哪些数据源。「查一下 XX 表」「跑这条 SQL」「这条数据在库里是什么」。
- 常用：\`iramcli db query --sql "select ..." --json\` / \`iramcli db list-ds --json\`
- 坑：MyDB 用自己的 rememberMe 认证，**与 \`.jd.com\` SSO 不通用**，要单独 \`iramcli db login\`。

### xingyun — 行云部署
- 场景：应用部署、构建、扩缩容、回滚、看部署状态 / 日志。「部署到预发」「发个构建」「看下应用实例」。
- 常用：\`iramcli xingyun apps --json\`（应用列表）/ \`iramcli xingyun app-status ...\`（应用全貌）/ \`iramcli xingyun build ...\` / \`iramcli xingyun deploy ...\` / \`iramcli xingyun rollback ...\` / \`iramcli xingyun build-log ...\`
- 坑：\`deploy\` / \`rollback\` / \`scale\` 是写操作，遵守预览→确认。

### joyspace — JoySpace 云文档
- 场景：读 / 搜 / 写云文档、导出、上传、删除。「这个 JoySpace 链接写了什么」「搜下文档」「把这段写成文档」。
- 常用：\`iramcli joyspace view <id> --json\` / \`iramcli joyspace search "关键词" --json\` / \`iramcli joyspace write ...\` / \`iramcli joyspace export ...\`
- 坑：复用行云 SSO；富文本正文（Slate 协同正文）纯 CLI 读不全，需要走 MCP。\`delete\` / \`write\` 为写操作。

### ducc — DUCC 配置中心（只读）
- 场景：查配置项。「这个 DUCC 配置是什么值」。
- 常用：\`iramcli ducc config ... --json\` / \`iramcli ducc list ... --json\`
- 坑：只读，复用行云 SSO。

### jes — 泰山 tpaas ES 查询
- 场景：查 ES 数据 / 聊天记录索引、查 ES 模板与实例。「查下 ES 里这条记录」「index_xxx 里搜」。
- 常用：\`iramcli jes query ... --json\` / \`iramcli jes template-list --json\` / \`iramcli jes instance-list --json\`
- 坑：**两套认证并存**——\`query\` 走 \`.jd.com\` SSO（可复用行云）；\`template-*\` 走 jdcloud UAS（独立登录态）。\`iramcli jes login\` 一次登两套。

### pmp — 行云 PMP 项目 / 工时
- 场景：项目、工时填报、排期、审核。「填工时」「看项目列表」「指派任务」。
- 常用：\`iramcli pmp list --json\` / \`iramcli pmp fill ...\` / \`iramcli pmp worktime ... --json\` / \`iramcli pmp assign ...\` / \`iramcli pmp audit ...\`
- 坑：复用行云 SSO（cookie 存在 xingyun.jd.com 下）。\`create\` / \`edit\` / \`delete\` / \`fill\` / \`assign\` / \`audit\` 为写操作。

### logbook — DongMonitor 线上日志查询
- 场景：查线上日志、排查报错 / 延迟。「看下这个应用的日志」「grep 下报错」。
- 常用：\`iramcli logbook apps --json\` / \`iramcli logbook catalog ... --json\` / \`iramcli logbook grep "关键词" ... --json\`
- 坑：走 OIDC 独立换态，**与行云 cookie 不通用**，独立 \`iramcli logbook login\`。

### browser — 浏览器自动化
- 场景：DOM 操作、模拟点击、截图、抓包、读渲染后页面。纯 API 做不了的 UI 型任务。
- 常用：\`iramcli browser navigate <url>\` / \`iramcli browser click ...\` / \`iramcli browser screenshot ...\` / \`iramcli browser network ...\`
- 坑：经 dom-pointer Chrome 扩展驱动真实浏览器，需要扩展已连上。

### easyjob — 泰山定时任务（只读）
- 场景：查定时任务、执行历史、任务日志。「这个定时任务上次跑成功了吗」。
- 常用：\`iramcli easyjob jobs --json\` / \`iramcli easyjob job <id> --json\` / \`iramcli easyjob history ... --json\` / \`iramcli easyjob log ... --json\`
- 坑：schedule.jd.com 独立会话，单独 \`iramcli easyjob login\`。
`;

module.exports = {
  parseArgs,
  config,
  USAGE_FILENAME,
  USAGE_PATH,
  USAGE_BODY,
};
