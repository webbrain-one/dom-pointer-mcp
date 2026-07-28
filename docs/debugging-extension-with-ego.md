# 用 ego-browser + CDP 自动化调试本扩展

> 记录于 2026-07-28。总结「扩展自动同步 cookie」这次开发中，如何用 ego-browser 无人值守地
> 安装/重载扩展、驱动 MV3 service worker、并做端到端验证的完整流程，供以后调试本扩展参考。

## 0. 前置：两个 checkout 与运行时的关系（最容易踩的坑）

本扩展在本机有**两个 checkout**，编辑的和运行的不是同一份：

- **编辑用**：`~/jd_tech/dom-pointer-mcp`
- **运行用**：`~/GithubStudy/mcp-pointer`
  - 全局命令 `dom-pointer-mcp` 软链 → `~/GithubStudy/mcp-pointer/packages/server/dist/cli.cjs`
  - ego-lite 里注册的 unpacked 扩展（id `ojlilkfgkacfffbnlfmfgokkkanbiddn`）→ `~/GithubStudy/mcp-pointer/packages/chrome-extension/dist`

**所以：在 jd_tech 改完代码，构建产物必须部署到 GithubStudy 的 dist，运行时才会生效。**
两处 `dist` 都是 gitignored 的构建产物，覆盖它不污染 tracked 树，`pnpm build` 可复原。

```bash
SRC=~/jd_tech/dom-pointer-mcp; DST=~/GithubStudy/mcp-pointer
# 备份（保险）
cp -r "$DST/packages/chrome-extension/dist" /tmp/ext-dist-backup-$$
cp "$DST/packages/server/dist/cli.cjs" /tmp/server-cli-backup-$$.cjs
# 部署扩展 + server 产物
rm -rf "$DST/packages/chrome-extension/dist"
cp -r "$SRC/packages/chrome-extension/dist" "$DST/packages/chrome-extension/dist"
cp "$SRC/packages/server/dist/cli.cjs"     "$DST/packages/server/dist/cli.cjs"
cp "$SRC/packages/server/dist/cli.cjs.map" "$DST/packages/server/dist/cli.cjs.map"
```

ego-lite profile 路径：`~/Library/Application Support/Citro Labs/ego lite/Profile 1`
（活跃 profile 是 **Profile 1**，不是 Default）。ego-browser **没有 `--load-extension`**，
扩展靠 profile 里已注册的 unpacked 记录加载。

## 1. 构建

```bash
cd ~/jd_tech/dom-pointer-mcp
pnpm install                                        # 首次；node_modules 缺失会 tsc: command not found
pnpm --filter @dom-pointer-mcp/server build         # esbuild → dist/cli.cjs
pnpm --filter @dom-pointer-mcp/chrome-extension build # esbuild → dist/*
pnpm --filter @dom-pointer-mcp/server test          # jest
```

注意：`pnpm typecheck` 会因 shared 包的 project-reference（TS6305）和历史 implicit-any 报错，
但**真正的构建走 esbuild bundle，不依赖 tsc**，以 build + test 通过为准。

## 2. 重启 MCP server 抢占 :7007

server 是 WS **leader**（监听 :7007），扩展是 WS **client**（连出去）。多个 MCP 客户端会各自
拉起 `dom-pointer-mcp start`，验证前要杀干净再拉一个新的用新 dist。server 读 stdin，stdin 关就退出，
后台跑要用 fifo 一直喂着：

```bash
pkill -f 'dom-pointer-mcp start'; sleep 1
cd ~/GithubStudy/mcp-pointer/packages/server
rm -f /tmp/dpm.fifo; mkfifo /tmp/dpm.fifo
( sleep 100000 > /tmp/dpm.fifo & echo $! > /tmp/dpm-holder.pid )
nohup node dist/cli.cjs start < /tmp/dpm.fifo > /tmp/dom-pointer-verify.log 2>&1 &
echo $! > /tmp/dpm-server.pid
sleep 2; lsof -iTCP:7007 -sTCP:LISTEN     # 确认 leader
# 停止：kill $(cat /tmp/dpm-server.pid) $(cat /tmp/dpm-holder.pid)
```

看日志：`tail -f /tmp/dom-pointer-verify.log`。server 端把收到的消息类型打出来
（如 `📨 Received message from browser: cookie-sync`），是验证链路最直接的信号。

## 3. ego-browser 驱动：所有操作走 `ego-browser nodejs <<'EOF'`

用同一个 task space 贯穿多轮（`useOrCreateTaskSpace(名字)` 建，之后用返回的 `task.id` 复用）。

### 3.1 查已加载的扩展 / service worker（CDP Target）

```js
const t = await cdp('Target.getTargets')
const sws = t.targetInfos.filter(x => x.type === 'service_worker')
cliLog(sws.map(s => s.url).join('\n'))
```

### 3.2 读某扩展的 manifest / 权限（附加到它的 SW 里 evaluate）

页面上下文跨 origin fetch chrome-extension:// 会被拦。正确做法是**附加到该扩展的 SW**再 evaluate：

```js
const sw = (await cdp('Target.getTargets')).targetInfos
  .find(x => x.type==='service_worker' && x.url.includes('<扩展id>'))
const { sessionId } = await cdp('Target.attachToTarget', { targetId: sw.targetId, flatten: true })
const r = await cdp('Runtime.evaluate', {
  expression: 'JSON.stringify({name:chrome.runtime.getManifest().name, perms:chrome.runtime.getManifest().permissions})',
  returnByValue: true, awaitPromise: true,
}, sessionId)
cliLog(r.result.value)
await cdp('Target.detachFromTarget', { sessionId })
```

### 3.3 重载扩展（改了代码/manifest/权限后必须做）

`chrome://extensions` 用深层 shadow DOM，得穿透 shadowRoot 点开发者模式的 Reload 按钮：

```js
await openOrReuseTab('chrome://extensions/', { wait: true, timeout: 15 })
await js(String.raw`(() => {
  const mgr = document.querySelector('extensions-manager')
  const toolbar = mgr.shadowRoot.querySelector('extensions-toolbar')
  const dev = toolbar?.shadowRoot?.querySelector('#devMode')
  if (dev?.getAttribute('aria-pressed') !== 'true') dev?.click()   // 确保开发者模式
  const items = mgr.shadowRoot.querySelector('extensions-item-list')
  const card = [...items.shadowRoot.querySelectorAll('extensions-item')]
    .find(c => c.id === '<扩展id>')
  card.shadowRoot.querySelector('#dev-reload-button')?.click()
})()`)
```

同样的穿透方式可读所有扩展的 id/名称/启用态（`#name` / `#enableToggle` 的 aria-pressed）。

### 3.4 打开扩展自己的页面（popup / options）直接测

扩展页可当普通 URL 打开，DOM 用标准选择器即可（不像 chrome:// 那样深 shadow）：

```js
await openOrReuseTab('chrome-extension://<扩展id>/popup.html', { wait: true, timeout: 15 })
await openOrReuseTab('chrome-extension://<扩展id>/cookie-sync.html', { wait: true, timeout: 15 })
// 读控件
const st = await js(`JSON.stringify({checked: document.getElementById('cookieSync').checked})`)
// 点按钮
await click('#saveBtn', { label: 'save config' })
```

### 3.5 读/写扩展存储（复位状态、免手工点）

直接在扩展页上下文操作 `chrome.storage.sync`，比模拟点击更稳，适合读断言和收尾复位：

```js
await ensureRealTab()
const stored = await js(String.raw`new Promise(r=>
  chrome.storage.sync.get('dom_pointer_mcp_config', x=>r(JSON.stringify(x.dom_pointer_mcp_config))))`)
// 复位示例：把某字段改回默认再写回 chrome.storage.sync.set({...})
```

### 3.6 从 SW 里调 chrome.* API（模拟触发 onChanged 等）

```js
const sw = (await cdp('Target.getTargets')).targetInfos
  .find(x => x.type==='service_worker' && x.url.includes('<扩展id>'))
const { sessionId } = await cdp('Target.attachToTarget', { targetId: sw.targetId, flatten: true })
await cdp('Runtime.evaluate', {
  expression: `new Promise(res=>chrome.cookies.set({url:'https://xingyun.jd.com/',name:'probe',value:'1',domain:'.jd.com'},c=>res(!!c)))`,
  returnByValue: true, awaitPromise: true,
}, sessionId)
await cdp('Target.detachFromTarget', { sessionId })
```

## 4. MV3 service worker 会休眠——最大的调试障碍

MV3 的 background service worker 空闲即被浏览器杀掉，表现为 `Target.getTargets` 里**找不到该 SW**
（`targetId` 为 undefined，一 attach 就报错）。应对：

- **验证「启动推送」类逻辑**：用 §3.3 **Reload 扩展**，reload 会重新拉起 SW 并跑 `initialize()`，
  最可靠。这次就是靠 reload 触发扩展的启动推送，端到端验证 cookie 同步。
- **验证「事件触发」类逻辑**（如 onChanged）：SW 睡了就抓不到 target。可先打开一个扩展页
  （popup/options）让 runtime 活跃，或直接接受「启动推 + reload 推」两条路径已覆盖同一 push 逻辑。
- 目标页可能拦 `document.cookie`（SecurityError），种 cookie 优先从 SW 里调 `chrome.cookies.set`（§3.6）。

## 5. 已知的 ego 工具限制

- `listTabs()` 返回项**不带可用的 tab id**、`switchTab(id)` 会 `Invalid parameters`。
  需要「在某个已打开的扩展页上操作」时，用 `ensureRealTab()` 切到真实页，或干脆用
  `openOrReuseTab('chrome-extension://.../x.html')` 直接把目标页顶到前台再操作。
- 跨 origin fetch chrome-extension:// 资源在页面上下文会 `Failed to fetch`——改用 §3.2 的 SW attach。
- `Browser.getVersion` / `Browser.getBrowserCommandLine` 等 Browser 域方法在 ego 里 `wasn't found`，
  拿浏览器/profile 信息只能靠进程与文件系统（`ps`、profile 目录）。

## 6. 收尾清单

- 复位这次改动的临时状态（如把配置里的自定义路径改回默认）。
- 删探针文件（`/tmp/...`）。
- 关 ego task space：`completeTaskSpace(task.id, { keep: false })`。
- 需要的话停掉验证 server（§2 的 kill 命令）；不停也行，下次 MCP 客户端会用新 dist 重新拉起。
```

## 一句话流程

改码(jd_tech) → build+test → 部署 dist 到 GithubStudy → 杀旧 server 起新 server(fifo 喂 stdin) →
ego 里 Reload 扩展 → 打开 popup/options 页或 attach SW 验证 → 看 server 日志确认链路 → 收尾复位。
