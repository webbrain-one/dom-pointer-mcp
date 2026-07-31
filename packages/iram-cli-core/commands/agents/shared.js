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

## 各功能域（用法见 \`iramcli <域> --help\`）

- **db** — MyDB SQL 查询与数据库操作：查数据库、执行 SQL、看数据源。
- **xingyun** — 行云部署：应用部署、构建、扩缩容、回滚、看部署状态 / 日志。
- **joyspace** — JoySpace 云文档：读 / 搜 / 写云文档、导出、上传、删除。
- **ducc** — DUCC 配置中心（只读）：查配置项。
- **jes** — 泰山 tpaas ES 查询：查 ES 数据 / 聊天记录索引、查 ES 模板与实例。
- **pmp** — 行云 PMP：项目、工时填报、排期、审核。
- **logbook** — DongMonitor 线上日志查询：查线上日志、排查报错 / 延迟。
- **browser** — 浏览器自动化：DOM 操作、模拟点击、截图、抓包、读渲染后页面（纯 API 做不了的 UI 型任务）。
- **easyjob** — 泰山定时任务（只读）：查定时任务、执行历史、任务日志。
`;

module.exports = {
  parseArgs,
  config,
  USAGE_FILENAME,
  USAGE_PATH,
  USAGE_BODY,
};
