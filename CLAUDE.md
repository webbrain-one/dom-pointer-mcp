# CLAUDE.md
## 始终使用中文回复
Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.
**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```
Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.
---
**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

## 5. 提交与分支规范

- **提交前必跑检查**：按顺序执行 `pnpm lint` → `pnpm typecheck` → `pnpm build` → `pnpm test`，全部通过后才能 commit / push（遵循 CONTRIBUTING.md 的流程；曾因跳过 test 导致失败）。
- **中文文案**：commit message、发版描述一律用中文；代码变量名、注释保持英文。

## 6. 发布流程

本项目内网使用，只发布**一个自包含单包** `@jd/iramcli`（`packages/cli`）到内网 registry `http://registry.m.jd.com`。该包通过 `scripts/bundle.sh` 把三样东西打平进 `vendor/`：iramcli 核心（`packages/iram-cli-core`）+ dom-pointer daemon 进程本体（`packages/server/dist/cli.cjs`，被 `iramcli daemon start` spawn 的常驻服务）+ Chrome 扩展（`packages/server/extension`），装完后只有 `iramcli` 一个命令（`dom-pointer` 命令已废弃移除）。其余包（`@jd/iram-dom-pointer-server`/`-extension`/`-shared`、`@jd/iram-cli-core`）都是 `private`，不单独发布。

### 版本号升级规则（语义化，幅度以 `packages/cli/package.json` 的 `version` 为基准；实际 bump 时四处同改，见下方铁律）

判断本次 bump 幅度（`MAJOR.MINOR.PATCH`）：

- **PATCH**（x.y.**Z**）：不改变行为的修复与小改动——bug 修复、文案/提示措辞调整、文档/SKILL.md 补充、注释、内部重构。用户已有用法不受影响。
- **MINOR**（x.**Y**.0）：向后兼容的功能增强——**新增命令/子命令/域/选项**、新增可选能力、输出里新增字段、对既有能力的明显改进（改动后老用法仍可用）。PATCH 归零。
- **MAJOR**（**X**.0.0）：破坏性变更——**删除/重命名命令、域、选项**，改变默认行为，改变 `--json` 已有字段含义/结构，退出码语义变化。凡「用户脚本或 skill 编排可能因此失效」都算 MAJOR。MINOR、PATCH 归零。
- 拿不准就往高一档报（宁可 MINOR 不 PATCH、宁可 MAJOR 不 MINOR），并在发布提交里说明理由。
- 参考：删 auth 域并入 db（命令名变了）本应 MAJOR，但 0.x 阶段（`0.y.z`，尚未 1.0）按惯例可放宽为 MINOR——**1.0 之前 MINOR 允许含破坏性变更，1.0 之后严格遵守上面规则**。

> **⚠️ 版本号铁律（必守）**：dom-pointer 的 daemon、扩展与发布包**必须版本号完全一致**——`iramcli version` 与 daemon 自报版本（HTTP `/status` 的 `version`）、扩展 manifest 三者不一致会导致 `check-update` 误判、daemon 版本自愈误触发、用户装到"半新半旧"的包。因此 bump 时**四处一起改**，缺一不可：
> - `packages/cli/package.json`（发布包版本，也是 build-info 真源）
> - `packages/server/package.json`（server build 时经 `$npm_package_version` 内嵌为 `DOM_POINTER_VERSION`，即 daemon 自报版本）
> - `packages/chrome-extension/package.json`
> - `packages/chrome-extension/src/manifest.json`（由 `pnpm --filter @jd/iram-dom-pointer-extension run bump-manifest` 从其 package.json 同步，改完 package.json 必须跑这条）
>
> **校验已自动化**：`packages/cli` 的 `prepack` 会先跑 `scripts/check-versions.sh` 比对上述四处，不一致直接中止 `npm publish`（退出码 1）。可随时手动 `pnpm --filter @jd/iramcli run check-versions` 预检。**版本没改全，绝不允许发版。**

**用户说"发布"时**，全自动执行、无需逐步确认，遇失败自行排查修复：
1. 按上面规则确定 bump 幅度，把版本同步到**上述四处**：先改 cli/server/chrome-extension 三个 `package.json` 到同一版本，再跑 `pnpm --filter @jd/iram-dom-pointer-extension run bump-manifest` 同步 manifest。**无需手动改 build-info**——`iramcli version` 的 version/commit/buildTime 由 `bundle.sh` 在 `prepack` 时自动读 `packages/cli/package.json` 的 `version` + 当前 git 短哈希 + 构建时间生成到 `vendor/`。
2. 全量构建：仓库根 `pnpm build`（依次构建 shared → extension → server，产出 server/dist 与 server/extension，供 bundle 打平）。
3. 在 `packages/cli` 下 `npm publish --registry http://registry.m.jd.com`。`prepack` 钩子会先跑 `check-versions.sh`（版本不一致即中止），再跑 `bundle.sh` 重新生成 `vendor/`，因此 publish 前务必先完成第 2 步的 `pnpm build`，否则 bundle 会打进旧 dist。**注意 npm 不允许覆盖已发布版本**——若某版本号已被占用（哪怕内容有误），只能再 bump 一档重发。
4. 提交版本变更并推送（commit message 用中文，说明本次发布内容与版本号变化）。

**发版前检查 README**：对照本次改动确认 `README.md`（根，dom-pointer 说明）与 `packages/iram-cli-core/README.md`（iramcli 说明）是否需同步（新功能、配置项、使用方式）。

**关键点**：
- `@jd/iramcli` 是自包含单包，发布时不能残留 `@jd/iram-*` workspace 依赖——`bundle.sh` 已把内部包产物打平进 `vendor/`，`package.json` 的 `files` 只含 `bin` 与 `vendor`。
- publish 目标是内网 registry，本机默认 registry 是内网 `registry.m.jd.com`，publish 时显式带 `--registry http://registry.m.jd.com` 以防被临时切到公网。

---

# iramcli 开发指南

`iramcli` 是京东科技多功能原子 CLI，已并入本 monorepo，与 dom-pointer daemon/扩展打包在同一个内网 npm 包 `@jd/iramcli` 里（一次安装即得 `iramcli` 命令与随附的常驻 daemon、扩展）。**设计原则：原子功能，业务/环境语义交给 skill 编排；核心实现零第三方依赖**（Node v20+ 内置 `fetch` / `WebSocket` / `child_process`）。

相关包：

- `packages/iram-cli-core`（`@jd/iram-cli-core`，private）：iramcli 核心实现，纯 CommonJS + 零依赖。
- `packages/cli`（`@jd/iramcli`）：分发包，`bundle.sh` 把 iram-cli-core + dom-pointer server/extension 打进 `vendor/`，暴露 `iramcli` 与 `dom-pointer` 两个 bin，发到内网 registry。

已有功能域：`db`（MyDB SQL + 登录）、`xingyun`（行云部署）、`joyspace`（JoySpace 云文档）、`ducc`（DUCC 配置中心只读查询）、`jes`（泰山 tpaas ES 查询）、`pmp`（行云 PMP 项目/工时）、`logbook`（DongMonitor 日志查询）、`browser`（浏览器自动化）、`easyjob`（泰山定时任务只读查询）、`agents`（为 AI 工具生成使用指南）、`daemon`（dom-pointer 常驻服务生命周期）、`pointed`（取回浏览器圈选元素、铺 /pointed skill）。

## 一、开发 / 验证命令

- **核心实现无 build / lint / typecheck**：`packages/iram-cli-core` 纯 CommonJS + 零依赖。
- **跑测试**：`packages/iram-cli-core` 下 `node --test test/*.test.js`（Node 内置 test runner）。**必须显式给文件 glob**——裸 `node --test test/` 在新 Node 上会报 `MODULE_NOT_FOUND`。测试极少（只有 browser-bridge 契约测试），主要靠真实网关手动 smoke。
- **本地冒烟**：`node packages/iram-cli-core/bin/iramcli.js <domain> <cmd> [--json]` 直接跑，改代码即时生效。
- **打包分发**：`packages/cli` 下 `pnpm bundle`（= `scripts/bundle.sh`）生成 `vendor/`；发版走 `@jd/iramcli`（内网 registry `http://registry.m.jd.com`）。

## 二、架构（新域照抄，均在 `packages/iram-cli-core/` 下）

```
bin/iramcli.js          入口：DOMAINS 表 dispatch domain → commands/<domain>；
                       顶层 help 由 lib/help.renderTopHelp 渲染，读各域导出的 meta
lib/
  args.js              零依赖参数解析：parseArgs(argv, {string:[], boolean:[]})
  config.js            ~/.iramcli 路径、config.json 读写、浏览器探测（detectBrowserPath）
  http.js              带 cookie 的 fetch 封装；AuthError/NetworkError；403/302 → AuthError
  chrome-cdp.js        拉起独立 profile Chrome + CDP 抓 cookie（captureCookies）
  auth.js              cookie 按域存取（~/.iramcli/cookies.json）+ login/status 编排
  browser-bridge.js    与 dom-pointer 扩展通信（sendCommand），供 browser 域用
  help.js              声明式帮助渲染：renderDomainHelp(spec) / renderTopHelp({domains, loadMeta})
  output.js            表格（横/竖排）+ summary 渲染
commands/
  <domain>/                  每个域一个目录（统一布局，无论命令多少个）：
    index.js                 导出 { run, meta }：run(argv) 做 config.loadConfig() → dispatch
                             （login/status 特判 + CMDS 表/switch）+ 域帮助（renderDomainHelp）；
                             meta = { desc, core, actions } 供顶层 help 展示
    shared.js                常量 + 共享 helper（fetchApi/getCookieOrThrow/reloginOrThrow/apiWithAuth/prep/emitRows/fail/failFromErr…）
    <cmd>.js                 每个子命令一个文件，导出 { run }，顶部 const S = require('./shared')
    login.js                 （可选）认证命令（cmdLogin + cmdStatus），也可并入 index.js
  <domain>.SKILL.md          （可选）给 agent 的编排指南，放 commands/ 下与域同名
```

- **bin 解析**：`require('../commands/<domain>')` → `<domain>/index.js`（Node 自动解析目录）。
- **lib 引用深度**：目录域深一层，一律用 `../../lib/xxx`。
- **统一目录布局**：所有域（含单命令的 jes、双命令的 db）都用 `commands/<domain>/`，不用单文件 `<domain>.js`。理由：布局一致、便于后续加命令时无需重构、shared 层强制分离认证/API/输出与命令逻辑。
- **帮助渲染统一走 `lib/help.js`**：各域帮助用声明式 `spec`（title/commands/notes/common/examples）交给 `renderDomainHelp`；顶层 help 读各域 `meta.desc` / `meta.core` 拼一览表。新域必须导出 `meta`，否则顶层 help 该行为空。
- **认证命令统一**：所有需登录的域一律 `iramcli <domain> login` / `iramcli <domain> status`（不再有 `auth-status` / `tpaas-login` 等异名）。jes 的 `login` 依次登两套（query 的 .jd.com SSO + tpaas 的 jdcloud UAS，可用 `--skip-tpaas`/`--tpaas-only` 分别只登一套），`status` 一并展示两侧。业务命令若与 `status` 撞名需改名（如 xingyun 应用全貌命令已从 `status` 改为 `app-status`）。
- **全局登录 `iramcli login`**（`commands/login/` + 注册表 `lib/domains.js`）：遍历 `AUTH_DOMAINS` 判断各域是否已认证（含 SSO 复用回退），对缺失域优先经 dom-pointer 扩展（`browser navigate`/`newtab`）在用户浏览器打开登录页，靠扩展 cookie-sync 自动落盘并轮询；扩展/服务不可用则打印各未认证域登录 URL 供手动登录，最后展示结果表。`lib/domains.js` 是「登录态元信息」的单一真源（storeDomain/loginUrl/requiredCookie/allCookies/reuseFrom/loginCmd），新增需登录的域时在此登记一条。

**新增一个域**：
1. 建目录 `commands/<domain>/`：`index.js`（dispatch + `renderDomainHelp` + 导出 `meta`）+ `shared.js`（常量/API/认证/错误输出）+ 每命令一文件 `<cmd>.js`。即便只有 1 个命令也照此布局（例：jes 单 query 命令仍拆 index/shared/query）。
2. `bin/iramcli.js` 的 `DOMAINS` 注册一行 + `DOMAIN_ORDER` 加一项（顶层 help 展示顺序）。
3. 复用 `lib/`，不引第三方依赖。

## 三、认证机制

iramcli **抓 cookie 存本地 → Node fetch 带 Cookie 头**：

- **登录**：`auth.login({ domain, loginUrl, requiredCookie, allCookies, timeoutMs, evalOnCapture })` 拉起独立临时 profile 的 Chrome，用户手动登录，CDP 轮询到 `requiredCookie` 出现即抓取，按 `domain` 存 `~/.iramcli/cookies.json`。`evalOnCapture` 可在抓 cookie 时顺带在页面执行 JS 取额外值（如 logbook 抓 erp），返回 `pageValue`。
- **`allCookies: true`**：跨子域场景（如行云 API 在 `jcd.jd.com`、登录在 `xingyun.jd.com`）必须抓全量 cookie，否则漏掉 SSO 态。**凡是 `.jd.com` SSO 的域，一律用 `allCookies: true`。**
- **cookie 复用**：京东内网多数系统共用 `.jd.com` SSO（`sso.jd.com`/`ssa.ticket`/`X-JACP-TOKEN` 等）。**一次登录，多个平台通用**——例：joyspace / ducc / jes query 直接复用 xingyun 存的 cookie：
  ```js
  let ch = auth.getCookieHeader(MY_DOMAIN) || auth.getCookieHeader('xingyun.jd.com');
  ```
  pmp 干脆把 cookie 存在 `xingyun.jd.com` 键下与行云共用一次登录。新域先试复用已有 SSO cookie，通了就零登录成本。
- **独立登录态的例外**：不是所有域都能复用 `.jd.com` SSO，遇到以下要各登各的：
  - MyDB（db）：用自己的 `rememberMe`，与 `.jd.com` SSO 互不通用。
  - easyjob（schedule.jd.com）：独立会话 cookie `schedule-session-id`（同一京东 SSO 账号但独立会话）。
  - logbook（dongmonitor.jd.com）：走 `origin-gateway-new` OIDC，与行云 cookie 不通用，独立登录。
  - jes template-*（es.tpaas.jd.com）：走 jdcloud UAS，独立登录态。
- **自愈**：`getCookieOrThrow(allowLogin)` 无 cookie 时按 `--auto-login` 决定是否弹浏览器；API 遇 `AuthError` 时 `reloginOrThrow` 重登一次重试（`apiWithAuth` 封装，`cookieRef = {value}` 便于就地更新）。

### ⚠️ 关键坑
- **Chrome 150+ 弃用 `Network.getAllCookies`**：`chrome-cdp.js` 必须**优先 `Storage.getCookies`**（已修）。否则登录"没反应"（抓不到 cookie）。
- **HttpOnly / 动态 token / 网关换态**：有些平台的会话凭证不在直接抓到的 cookie 里，要运行时二次换取：
  - joyspace `focus-token`：用 SSO cookie 换（`GET /v1/auth/exchangeFocusToken`）。
  - logbook：用 SSO cookie 打 `ssa.jd.com/oidc/authorize` 拿 `oidc.qc`，回递给网关换 `ssa.origin-gateway` 会话 cookie（`establishGatewaySession`）。
  抓包看请求头/响应确认换取链路。

## 四、命令实现规范（照 commands/xingyun/ / joyspace/）

- **参数**：`parseArgs`；每个命令统一支持 `--json`（结构化，给 skill）+ `--auto-login`。
- **API 调用**：封装 `fetchApi(cookieHeader, url/path, {method, headers, body, appId…})` + `apiWithAuth(cookieRef, autoLogin, ...)`（带认证自愈）。`cookieRef = {value}` 用对象包裹，重登后能就地更新。
- **平台失效识别**：不同平台失效信号不同，必须各自判：
  - MyDB：HTTP 403
  - 行云 / pmp：HTTP 200 但业务码 `500400` / `success:false` / message 含 login
  - joyspace：接口返回登录占位 HTML（`请在浏览器内打开` / `<h1>`）
  - easyjob：HTTP/业务 `status` 401/403
  - logbook：HTTP 401/403 或响应含 `sso_redirect_url` / `redirectLocation`
  - jes template-*：HTTP 400 "uas not found"
- **异步任务**：trigger → 拿 taskId → 轮询进度（`getExportProcess` / `v1/percent/{taskId}`）→ 完成拿 downloadUrl → 下载。用 `sleep(ms)` 轮询。
- **写操作安全**：破坏性操作走**预览→确认**——不带 `--confirm`（或 `--execute`）仅预览，带了才执行。agent 必须先预览给用户看。
- **输出**：`emitRows(asJson, {columns, rows})`；人读走 `output.renderTable` 横排；`--json` 输出 `{ok, count, rows}`。
- **错误**：`fail(asJson, errorType, message, detail, code)` + `failFromErr`。退出码：0 成功 / 2 参数 / 3 认证失效 / 4 业务错误 / 5 网络平台错误。

## 五、能力边界（不要硬啃）

- **富文本正文**（协作文档 Slate 正文）：走 WebSocket OT 协同协议，纯 CLI 读不到 → 用 MCP。
- **DOM 操作型能力**（读渲染 DOM、模拟 UI 点击、读 iframe JSAPI）：纯 API 做不了。这类需求走 `browser` 域（经 dom-pointer 扩展驱动真实浏览器）或对应 MCP。
- **表格/文件导出**：多数平台有 export API（trigger+poll+download），可做。
- 判断"到底能不能纯 API 做"的黄金标准：**抓包看数据来自 REST 响应体，还是 WebSocket / 渲染后 DOM**。前者能做，后者走 browser 域 / MCP。

### 抓真实 API（不要盲信文档端点）
浏览器内发的请求，端点/方法**未必对纯 Node 网关有效**。**抓包方法**（已验证可靠）：起独立 profile Chrome + CDP `Network.enable`，监听 `Network.requestWillBeSent`（拿 method/url/postData）+ `Network.responseReceived`，用户在页面手动操作一次即可抓到真实请求；`Network.getResponseBody({requestId})` 拿响应体，正文类还要监听 `Network.webSocketFrameReceived`。

## 六、iramcli 域相关 Git 约定

- 只提交本域相关文件（`packages/iram-cli-core/commands/<domain>/`、`bin/iramcli.js`，可选 SKILL）。
- 破坏性/写操作实测会改真实数据，测完清理测试残留（如 create 的测试数据删掉）。
- commit message 用中文，说明加/改了哪些命令、关键坑（如端点修正、换态链路）。

## 七、参考实现（均在 `packages/iram-cli-core/commands/` 下）

- `xingyun/`：行云部署；`jcd.jd.com` API + `X-Tenant: ls` 头 + `/jdt` builder 前缀。
- `joyspace/`：JoySpace 云文档；复用行云 SSO + focus-token 换取（`exchangeFocusToken`）；delete 端点抓包修正为 `v2/folders/bulkRemoveAsyn`。
- `ducc/`：只读配置查询，`taishan.jd.com`，复用行云 SSO。
- `jes/`：JES 泰山 tpaas ES；**两套并存认证**范例——`query` 走 `.jd.com` SSO（复用行云）→ `esm-admin-tpaas.jd.com` execEsCommand（结果在 `content`，成功码 `code:1`）；`template-list`/`template-detail` 走 **jdcloud UAS**（`uas_token_*` 挂 `.jdcloud.com`，独立登录态存 `es.tpaas.jd.com`，`iramcli jes login` 一次登两套并抓全域 cookie，`x-csrf-token` 从 `csrfToken` cookie 自动取）→ `es.tpaas.jd.com/openApi/es/...`（结果在 `result`，失效返 HTTP 400 "uas not found"）。同一域两套登录态互不干扰。
- `pmp/`：行云 PMP；复用行云 SSO（cookie 存 `xingyun.jd.com` 键下），3 个 host + 3 个 `appId`（jacp / pmp / jacp-worktime），`appId` 头决定子服务网关鉴权。含 list/create/edit/delete/assign/fill/worktime/audit 等读写命令。
- `logbook/`：DongMonitor 日志查询；`dongmonitor.jd.com/api` + `x-proxy-opts` 头让前端网关转发内网服务；OIDC 换态（`establishGatewaySession`）拿 `ssa.origin-gateway` 会话；`pin` 头需 erp（登录时 `evalOnCapture` 读页面 Vuex 存起来）。
- `browser/`：浏览器自动化；经 `lib/browser-bridge.js` 与 dom-pointer 扩展通信（navigate/click/screenshot/evaluate/network 抓包等），扩展是 MV3 service worker 会被回收，桥接层对"扩展未连上"类错误做指数退避重试。
- `easyjob/`：泰山定时任务只读查询，`schedule.jd.com` 独立会话（`schedule-session-id`）；部分接口带本地签发的 `Auth-Fp` JWT（HS256，密钥=principal.fp）。
- `db/`（login / status / query / list-ds）：少命令域范例，MyDB rememberMe 认证（与 .jd.com SSO 互不通用），login/status 直接并在本域内（不再有独立 auth 域）。