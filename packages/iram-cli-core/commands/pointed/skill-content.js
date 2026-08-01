'use strict';

// /pointed skill 正文（单一真源）：install 铺给各 agent 时写入，内容不含 MCP，
// 全走 iramcli pointed CLI + 让 agent 用自身读图能力打开返回的图片 path。

const SKILL_NAME = 'pointed';
const SKILL_DESCRIPTION = "Fetch the user's pointed elements (Option+Click in browser) and act on their note, via `iramcli pointed`.";

const SKILL_BODY = `# /pointed

用户在浏览器里 Option+Click 圈选了 DOM 元素并写了 note，通过 \`iramcli pointed\` 取回并执行。

## 触发即执行，先按第一个参数决定模式（决定后不再改）

- \`get\`  → 预览模式（只读）：\`iramcli pointed get [textDetail] [cssLevel] --json\`，汇总后**征询用户确认再动手**。
- \`list\`（或 \`history\`）→ \`iramcli pointed list --json\`，列出最近选区。
- \`use <selectionId>\` → \`iramcli pointed use <selectionId> [textDetail] [cssLevel] --json\`。
- \`clear [selectionId]\` → \`iramcli pointed clear [selectionId] --json\`，省略 id 清全部。
- 否则（默认，执行模式）→ \`iramcli pointed get [textDetail] [cssLevel] --json\`；\`/pointed\` 之后的文字用于细化 userNote。

## 处理返回的 JSON

命令返回 \`{ ok, selection }\`。\`selection\` 含：userNote、url、elements[]（selector / componentInfo.sourceFile / cssProperties / attributes，用 1-based 下标对应 [1]/[2]）、
以及 **screenshot.path** 和 **referenceImages[].path**。

- **图片**：screenshot 是选区截图，referenceImages 是用户粘贴的参考图（用途见 userNote，如"改成参考图的样式"）。
  需要看图时，用你自己的读图能力打开这些**本地文件路径**（不是网络图）。
- **执行模式**：userNote 非空 → 立即按 note 改源码，不必再确认；userNote 为空 → 询问用户想做什么再动手。
- **预览模式（get）**：不要改任何文件。先小结（url、userNote、每个元素的组件名/源文件/tag），再请用户确认；用户取消则回复"已取消"并停止。
- selection 为 null（无选区）→ 告诉用户先在浏览器 Option+Click 选元素、写 note、按 Cmd/Ctrl+Enter，再重试。

可选的两个位置整数是 textDetail(0-2) 与 cssLevel(0-3)，省略则用默认（\`iramcli pointed get\` 无参）。
- \`/pointed 0 0\` → \`iramcli pointed get 0 0\`
- \`/pointed 1 2\` → \`iramcli pointed get 1 2\`

需要向用户提问时，用你所在 agent 的用户交互工具（AskUserQuestion / request_user_input / task_ask_question / ask_question 等），没有则用纯文本。

> 依赖常驻服务：若命令报"暂无选区"或连接失败，让用户确认 \`iramcli daemon status\`（未运行则 \`iramcli daemon start\`）、并在扩展弹窗确认已连接。
`;

function buildSkillFile() {
  return `---\nname: ${SKILL_NAME}\ndescription: ${JSON.stringify(SKILL_DESCRIPTION)}\n---\n\n${SKILL_BODY}`;
}

module.exports = {
  SKILL_NAME, SKILL_DESCRIPTION, SKILL_BODY, buildSkillFile,
};
