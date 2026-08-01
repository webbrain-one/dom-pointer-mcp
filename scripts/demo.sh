#!/usr/bin/env bash
# iramcli 全命令演示脚本（结合个微/SWX 场景）
#
# 约定：
#   - 读操作真跑看真实输出；写操作只列命令不执行（demo_show）。
#   - joyspace 例外：读+写全真跑，写操作在自建产物上做闭环，结束全部 delete 清理。
#   - 各域段前做登录态预检，未登录/未连上则该段降级为只列命令，不中断整体。
#   - 默认预发环境，只读查询用小 limit，避免大扫描。
#
# 用法：bash scripts/demo.sh [domain]
#   不带参数：按顺序演示全部域；带 domain：只演示该域（如 bash scripts/demo.sh jes）。
#   bash scripts/demo.sh joyspace delete：清理 joyspace 演示产物（[demo] 前缀，含回收站彻底删除）。

set -o pipefail

JDT="iramcli"
[ -f "$HOME/.iramcli/demo.env" ] && . "$HOME/.iramcli/demo.env"

# ---- 真实测试标识（预发，只读，勿外传）----
OWNER_WXID="wxid_qz6wkahkfwyd22"
TALKER_WXID="zhenhua1102"
CUI_ACCOUNT="lizhenhua"
DEVICE_ID="10AG3S21PT0017E"
TASK_ID="1180204"
ES_CLUSTER="1793"
ES_INDEX="index_swechat_record_pre_202607"
APP="ccs-mob-rpa-mq"        # xingyun / logbook 演示应用
DUCC_NS="ccs-mob-erp"       # ducc 演示 namespace
EASYJOB_APP="ccs_quality"   # easyjob 演示应用（个微离线质检）

# ---- 输出辅助 ----
c_title() { printf '\n\033[1;36m========== %s ==========\033[0m\n' "$1"; }
c_sub()   { printf '\n\033[1;33m--- %s ---\033[0m\n' "$1"; }
c_cmd()   { printf '\033[1;32m$ %s\033[0m\n' "$1"; }
c_note()  { printf '\033[1;34m# %s\033[0m\n' "$1"; }
c_cost()  { printf '\033[1;35m⏱  耗时 %s ms\033[0m\n' "$1"; }

# 当前时间戳（毫秒），兼容 macOS（自带 date 不支持 %N）
now_ms() { python3 -c 'import time;print(int(time.time()*1000))'; }

# demo_run "说明" 命令...    真跑，显示命令、输出与耗时，报错不中断
demo_run() {
  local desc="$1"; shift
  [ -n "$desc" ] && c_note "$desc"
  c_cmd "$*"
  local t0 t1
  t0=$(now_ms)
  "$@" 2>&1 || c_note "（命令返回非 0，已忽略，继续演示）"
  t1=$(now_ms)
  c_cost "$((t1 - t0))"
  echo
}

# demo_show "说明" "命令字符串"   只列命令，不执行（写操作）
demo_show() {
  local desc="$1"; local cmd="$2"
  [ -n "$desc" ] && c_note "$desc"
  c_cmd "$cmd"
  c_note "（写操作，仅展示不执行）"
  echo
}

# demo_list "命令字符串" ["说明"]   仅列命令（只读命令因未登录/环境不满足而无法真跑时用）
demo_list() {
  [ -n "$2" ] && c_note "$2"
  c_cmd "$1"
  echo
}

# 从 --json 输出的 rows[] 里取某 field 的 value
json_field() {
  python3 -c "import sys,json
d=json.load(sys.stdin)
rows=d.get('rows',[])
print(next((r.get('value','') for r in rows if r.get('field')=='$1'),''))" 2>/dev/null
}

# joyspace 演示产物 id 记录文件（供 joyspace delete 精准清理，不依赖标题/列表覆盖）
JOYSPACE_ARTIFACTS="$HOME/.iramcli/tmp/demo-joyspace-artifacts.txt"
record_artifact() {
  [ -z "$1" ] && return
  mkdir -p "$(dirname "$JOYSPACE_ARTIFACTS")"
  echo "$1" >> "$JOYSPACE_ARTIFACTS"
}

# ============================================================
# db 登录态 —— MyDB
# ============================================================
demo_auth() {
  c_title "db 登录态（MyDB）"
  demo_run "查看 MyDB 登录态" $JDT db status
}

# ============================================================
# db —— MyDB SQL 查询（只读）
# ============================================================
demo_db() {
  c_title "db（MyDB SQL 查询，只读）"
  if ! $JDT db status 2>&1 | grep '已缓存' >/dev/null; then
    c_note "MyDB 未登录，跳过 db 段（先 iramcli db login）"; return
  fi
  demo_run "列数据源（按关键字过滤个微相关库）" \
    $JDT db list-ds --query mob
  demo_run "坐席已绑定的个微账号" \
    $JDT db query --ds urge_cloud_flow_new --sql \
    "SELECT owner_wxid, wx_alias, device_id, bind_status, bind_time FROM mob_swechat_user_bind WHERE cui_user_account='$CUI_ACCOUNT' AND bind_status=1 ORDER BY bind_time DESC LIMIT 5"
  demo_run "看表结构（SHOW CREATE TABLE）" \
    $JDT db query --ds urge_cloud_flow_new --sql \
    "SHOW CREATE TABLE mob_swechat_user_bind"
  demo_run "个微 RPA 任务（CDS 分库分表，用逻辑表名 + task_id 走索引）" \
    $JDT db query --ds data_detail_pre --sql \
    "SELECT id, task_id, task_type, owner_wxid, contact_wxid, result_code FROM ccs_mob_rpa_task_swx WHERE task_id=$TASK_ID LIMIT 10"
  demo_run "设备当前登录的个微账号" \
    $JDT db query --ds urge_cloud_flow_new --sql \
    "SELECT device_id, swx_owner_wxid, swx_status FROM ccs_mob_device_manage WHERE device_id='$DEVICE_ID'"
}

# ============================================================
# jes —— ES 聊天记录
# ============================================================
demo_jes() {
  c_title "jes（JES / ES 聊天记录）"
  demo_run "查看登录态" $JDT jes status
  if ! $JDT jes status 2>&1 | grep '已缓存\|可复用' >/dev/null; then
    c_note "JES 未登录，跳过查询（先 iramcli jes login 或复用行云 SSO）"; return
  fi
  demo_run "某坐席×某客户对话（filter owner+talker，精简 _source）" \
    $JDT jes query --cluster-id $ES_CLUSTER --index $ES_INDEX --query \
    "{\"size\":10,\"sort\":[{\"createTime\":\"asc\"}],\"_source\":[\"createTime\",\"isSend\",\"msgType\",\"content\"],\"query\":{\"bool\":{\"filter\":[{\"term\":{\"ownerWxid\":\"$OWNER_WXID\"}},{\"term\":{\"talkerWxid\":\"$TALKER_WXID\"}}]}}}"
  demo_run "只算命中量（size:0 + track_total_hits）" \
    $JDT jes query --cluster-id $ES_CLUSTER --index $ES_INDEX --query \
    "{\"size\":0,\"track_total_hits\":true,\"query\":{\"bool\":{\"filter\":[{\"term\":{\"ownerWxid\":\"$OWNER_WXID\"}}]}}}"
  demo_run "结构化输出（--json，ES 响应在 result）" \
    $JDT jes query --cluster-id $ES_CLUSTER --index $ES_INDEX --json --query \
    "{\"size\":1,\"query\":{\"term\":{\"ownerWxid\":\"$OWNER_WXID\"}}}"

  c_sub "jes 实例/索引模板（走 tpaas 独立登录态，jdcloud UAS）"
  # 用一条实跑探测 tpaas 是否可用（cookie 在但可能失效），失败则整组仅列命令
  if $JDT jes instance-list --page-size 5 >/dev/null 2>&1; then
    demo_run "列出 ES 实例/集群（现查 cluster-id）" $JDT jes instance-list --page-size 5
    demo_run "索引模板列表（预发）"                 $JDT jes template-list --env pre --page-size 5
    demo_run "索引模板详情"                         $JDT jes template-detail --template index_swechat_record_pre --env pre
  else
    c_note "tpaas 未登录/失效（模板接口需 jdcloud UAS，与 query 的 SSO 分开），以下只读命令仅列出，登录后可执行"
    demo_list "$JDT jes login   # 一并登 query 与 tpaas 两套登录态"
    demo_list "$JDT jes instance-list --page-size 5"
    demo_list "$JDT jes template-list --env pre --page-size 5"
    demo_list "$JDT jes template-detail --template index_swechat_record_pre --env pre"
  fi
}

# ============================================================
# logbook —— 日志检索
# ============================================================
demo_logbook() {
  c_title "logbook（Logbook / DongMonitor 日志检索）"
  demo_run "查看登录态" $JDT logbook status
  if ! $JDT logbook status 2>&1 | grep '已缓存' >/dev/null; then
    c_note "Logbook 未登录（独立 SSO），跳过检索（先 iramcli logbook login）"; return
  fi
  demo_run "列出当前 erp 名下登记的应用" \
    $JDT logbook apps --keyword rpa
  demo_run "现场日志检索（live，小 limit + 短超时）" \
    $JDT logbook grep "swx" --app $APP --limit 20 --search-timeout 20
  demo_run "历史日志：完全匹配" \
    $JDT logbook grep "swxLogin" --app $APP --mode history --hours 2 --limit 5 --search-timeout 30
  demo_run "历史日志：完全匹配 + 排除关键字（--exclude 去噪声行）" \
    $JDT logbook grep "swxLogin" --app $APP --mode history --exclude "MsgResultConsumer" --hours 2 --limit 5 --search-timeout 30
  demo_run "历史日志：正则匹配（--regex）" \
    $JDT logbook grep "SwxLogin.*收到消息" --app $APP --mode history --regex --hours 2 --limit 5 --search-timeout 30
  demo_run "历史日志：正则匹配 + 排除关键字" \
    $JDT logbook grep "Swx(Login|Media)MsgHandler" --app $APP --mode history --regex --exclude "onMessage" --hours 2 --limit 5 --search-timeout 30
}

# ============================================================
# ducc —— 配置中心（只读）
# ============================================================
demo_ducc() {
  c_title "ducc（DUCC 配置中心，只读）"
  demo_run "查看登录态（可复用行云 SSO）" $JDT ducc status
  if ! $JDT ducc status 2>&1 | grep '已缓存\|可复用' >/dev/null; then
    c_note "DUCC 未登录，跳过（先 iramcli ducc login 或复用行云 SSO）"; return
  fi
  demo_run "列出配置项 key（预发 business）" \
    $JDT ducc list --namespace $DUCC_NS --configuration pre.business --ducc-profile DUCC_DEFAULT_PROFILE --config-env online
  # 从 list 动态取一个 key 再读它的 value
  local KEY
  KEY=$($JDT ducc list --namespace $DUCC_NS --configuration pre.business --ducc-profile DUCC_DEFAULT_PROFILE --config-env online --json 2>/dev/null \
    | python3 -c "import sys,json
try:
  d=json.load(sys.stdin); rows=d.get('rows',[])
  print(rows[0].get('key','') if rows else '')
except Exception: print('')")
  if [ -n "$KEY" ]; then
    demo_run "读取单个配置项 value（key=$KEY）" \
      $JDT ducc config "$KEY" --namespace $DUCC_NS --configuration pre.business --ducc-profile DUCC_DEFAULT_PROFILE --config-env online
  else
    demo_list "$JDT ducc config <key> --namespace $DUCC_NS --configuration pre.business --ducc-profile DUCC_DEFAULT_PROFILE --config-env online" "未取到 key，示例命令"
  fi
}

# ============================================================
# pmp —— 行云项目管理（读真跑 / 写 echo）
# ============================================================
demo_pmp() {
  c_title "pmp（行云 PMP 项目管理）"
  demo_run "查看登录态（复用行云 SSO）" $JDT pmp status
  if ! $JDT pmp status 2>&1 | grep '已缓存\|可复用' >/dev/null; then
    c_note "PMP 未登录，读操作跳过，仅列写操作命令"
  else
    demo_run "空间列表" $JDT pmp list spaces
    demo_run "项目列表" $JDT pmp list projects
    demo_run "个人今日工时" $JDT pmp worktime
    demo_run "个人计划负载（本周起2周）" $JDT pmp load --weeks 1
    demo_run "本周可按天填报的工作项" $JDT pmp worktime-entities
  fi
  c_sub "pmp 写操作（仅列命令，不执行）"
  demo_show "填报工时"       "$JDT pmp fill --card <id> --content <工作项名> --days 1 --project <id> --confirm"
  demo_show "按天填百分比工时" "$JDT pmp percent-fill --entity <entityId> --date YYYY-MM-DD --confirm"
  demo_show "为他人指派工时" "$JDT pmp assign --card <id> --content <名> --erp <erp> --days 1 --project <id> --confirm"
  demo_show "新建工作项"     "$JDT pmp create --type card --name <标题> --space <id> --confirm"
  demo_show "编辑工作项"     "$JDT pmp edit --space <id> --card <id> --props '{\"cardStatusId\":13}' --confirm"
  demo_show "删除任务"       "$JDT pmp delete --task <id> --confirm"
}

# ============================================================
# xingyun —— 行云部署（读真跑 / 写 echo）
# ============================================================
demo_xingyun() {
  c_title "xingyun（行云部署）"
  demo_run "查看登录态" $JDT xingyun status
  if ! $JDT xingyun status 2>&1 | grep '已缓存\|可复用' >/dev/null; then
    c_note "行云未登录，读操作跳过，仅列写操作命令"
  else
    demo_run "我的应用列表"       $JDT xingyun apps --limit 10
    demo_run "应用详情"           $JDT xingyun app-info $APP
    demo_run "分组列表（区分 pre/prod）" $JDT xingyun groups $APP
    demo_run "构建历史"           $JDT xingyun builds $APP --limit 5
    demo_run "构建分支列表"       $JDT xingyun branches $APP
    demo_run "当前用户/角色"      $JDT xingyun me
    # 动态取一个分组（优先预发 env=pre），用于 status / config / deploy-status
    local GROUP
    GROUP=$($JDT xingyun groups $APP --json 2>/dev/null | python3 -c "import sys,json
try:
  d=json.load(sys.stdin); rows=d.get('rows',[])
  pre=[r for r in rows if (r.get('env') or '').lower()=='pre']
  pick=(pre[0] if pre else (rows[0] if rows else {}))
  print(pick.get('group') or pick.get('name') or pick.get('groupName',''))
except Exception: print('')")
    if [ -n "$GROUP" ]; then
      demo_run "应用全貌（分组=$GROUP）" $JDT xingyun app-status $APP --group "$GROUP"
      demo_run "当前部署状态"           $JDT xingyun deploy-status $APP --group "$GROUP"
      demo_run "部署历史"               $JDT xingyun deploy-history $APP --group "$GROUP"
      demo_run "配置文件列表（先列再取）" $JDT xingyun config-list --app $APP --group "$GROUP"
      demo_run "启动日志（startup，小量）" $JDT xingyun log $APP --type startup --group "$GROUP" --lines 30
    else
      c_note "未取到分组，status/config/deploy-status/log 略过"
    fi
  fi
  c_sub "xingyun 写操作（仅列命令，不执行）"
  demo_show "触发构建" "$JDT xingyun build $APP --confirm --wait"
  demo_show "部署应用" "$JDT xingyun deploy $APP --group <g> --confirm"
  demo_show "回滚部署" "$JDT xingyun rollback $APP --group <g> --confirm"
  demo_show "扩缩容"   "$JDT xingyun scale $APP --group <g> --count 3 --confirm"
}

# ============================================================
# easyjob —— 定时任务（只读）
# ============================================================
demo_easyjob() {
  c_title "easyjob（泰山 EasyJob 定时任务，只读）"
  demo_run "查看登录态" $JDT easyjob status
  if ! $JDT easyjob status 2>&1 | grep '已缓存' >/dev/null; then
    c_note "EasyJob 未登录（独立会话），跳过（先 iramcli easyjob login）"; return
  fi
  demo_run "我有权限的应用列表" $JDT easyjob apps
  demo_run "个微离线质检相关任务" $JDT easyjob jobs --app $EASYJOB_APP 个微
  # 动态取"预发-个微消息离线质检"的 jobName（数字 id，避免同 jobClass 歧义）
  local JOB
  JOB=$($JDT easyjob jobs --app $EASYJOB_APP 个微 --json 2>/dev/null | python3 -c "import sys,json
try:
  d=json.load(sys.stdin); rows=d.get('rows',[])
  m=[r for r in rows if '预发' in (r.get('description') or '')]
  print((m[0] if m else rows[0]).get('name','') if rows else '')
except Exception: print('')")
  if [ -n "$JOB" ]; then
    demo_run "任务详情（job=$JOB）" $JDT easyjob job --app $EASYJOB_APP --job "$JOB"
    demo_run "任务历史执行记录"    $JDT easyjob history --app $EASYJOB_APP --job "$JOB" --limit 5
    local TASKLOG
    TASKLOG=$($JDT easyjob history --app $EASYJOB_APP --job "$JOB" --limit 5 --json 2>/dev/null | python3 -c "import sys,json
try:
  d=json.load(sys.stdin); rows=d.get('rows',[])
  print(rows[0].get('taskId','') if rows else '')
except Exception: print('')")
    if [ -n "$TASKLOG" ]; then
      demo_run "单次执行详情（taskId=$TASKLOG）" $JDT easyjob log --app $EASYJOB_APP --task-log "$TASKLOG"
    fi
  fi
}

# ============================================================
# browser —— 浏览器自动化（依赖 dom-pointer 扩展）
# ============================================================
demo_browser() {
  c_title "browser（浏览器自动化，需 dom-pointer 扩展）"
  if $JDT browser status 2>&1 | grep -i 'error\|错误\|未连' >/dev/null; then
    c_note "dom-pointer 扩展未连上，以下只读命令仅列出，扩展开启后可执行"
    demo_list "$JDT browser navigate https://www.jd.com" "导航"
    demo_list "$JDT browser content" "取内容"
    demo_list "$JDT browser screenshot --path /tmp/shot.png" "截图"
    demo_list "$JDT browser click <selector>" "点击"
    demo_list "$JDT browser type <selector> <text>" "输入"
    demo_list "$JDT browser tabs" "标签列表"
    demo_list "$JDT browser network --limit 20" "抓包"
    return
  fi
  demo_run "会话状态"     $JDT browser status
  demo_run "新建标签打开页面" $JDT browser newtab https://www.jd.com
  demo_run "标签列表"     $JDT browser tabs
  demo_run "截图落盘"     $JDT browser screenshot --path /tmp/iramcli-demo-shot.png

  c_sub "browser 端到端点击/输入演示（云催个微窗口，需已登录）"
  node <<'NODE'
const { spawnSync } = require('node:child_process');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function run(args, attempts = 6) {
  let last = '';
  for (let i = 0; i < attempts; i += 1) {
    const r = spawnSync('iramcli', ['browser', ...args], { encoding: 'utf8' });
    last = `${r.stdout || ''}${r.stderr || ''}`.trim();
    if (!/超时|not-connected|extension-not-connected/.test(last)) return last;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  return last;
}
const ev = (js) => run(['evaluate', js]);
(async () => {
  const steps = [
    ['打开工作台', async () => { const r = run(['newtab', 'https://clourge.jd.com/#/dashboard/myWorkbench']); await sleep(3000); return r; }],
    ['确认已登录', () => ev(`(() => { const url = location.href; return { url, loggedIn: !url.includes('/login') && !!document.querySelector('.swechat-entry') }; })()`)],
    ['点击微信入口', () => ev(`(() => { const e = document.querySelector('.swechat-entry .iconweixin, .swechat-entry'); if (!e) return 'MISSING_1'; (e.closest('.swechat-entry') || e).click(); return 'CLICKED_1'; })()`)],
    ['点击固定/解锁按钮', () => ev(`(() => { const e = document.querySelector('.swechat-empty-wrap .swx-icon-btn, button.swx-icon-btn.is-pinned, button.swx-icon-btn'); if (!e) return 'MISSING_2'; e.click(); return 'CLICKED_2'; })()`)],
    ['点击联系人', () => ev(`(() => { const e = document.querySelector('.swx-contact-panel .swx-list-item.active .swx-meta, .swx-contact-panel .swx-list-item .swx-meta, .swx-contact-panel .swx-list-item'); if (!e) return 'MISSING_3'; e.click(); return 'CLICKED_3'; })()`)],
    ['输入消息', () => ev(`(() => { const e = document.querySelector('textarea.swx-textarea'); if (!e) return 'MISSING_4'; const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; setter.call(e, '你好'); e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '你好' })); e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()`)],
    ['点击发送', () => ev(`(() => { const e = document.querySelector('button.swx-send-btn:not([disabled]), button.swx-send-btn'); if (!e) return 'MISSING_5'; e.click(); return 'CLICKED_5'; })()`)],
    ['下滑消息列表', () => ev(`(() => { const e = document.querySelector('.swx-bubbles'); if (!e) return 'MISSING_BUBBLES'; e.scrollTop += 500; e.dispatchEvent(new Event('scroll', { bubbles: true })); return { scrollTop: e.scrollTop, scrollHeight: e.scrollHeight }; })()`)],
    ['截图落盘', () => run(['screenshot', '--path', '/tmp/clourge-browser-demo-after-send.png'])],
  ];
  for (const [name, fn] of steps) {
    console.log(`\n# ${name}`);
    const out = await fn();
    console.log(out);
    if (name === '确认已登录' && /"loggedIn":\s*false/.test(out)) {
      console.log('未登录：请先在浏览器完成云催登录后重跑 browser demo');
      break;
    }
  }
})();
NODE
  c_note "云催个微窗口截图：/tmp/clourge-browser-demo-after-send.png"
}

# ============================================================
# daemon —— dom-pointer 常驻服务（pointed 与 browser 共用）
# ============================================================
demo_daemon() {
  c_title "daemon（dom-pointer 常驻服务生命周期）"
  demo_run "启动 daemon（已在跑则复用；版本不符自动重启）" $JDT daemon start
  demo_run "查看状态（pid / 端口 / 版本 / 扩展连接）"       $JDT daemon status
  demo_run "查看日志尾部"                                   $JDT daemon logs --lines 10
  c_note "stop/restart 为管理操作，此处仅列出，不执行以免打断 pointed 演示"
  demo_list "$JDT daemon restart" "重启 daemon"
  demo_list "$JDT daemon stop" "停止 daemon"
}

# ============================================================
# pointed —— 取回浏览器 Option+Click 圈选的元素（/pointed skill 数据源）
# ============================================================
demo_pointed() {
  c_title "pointed（取回浏览器圈选元素并执行 note）"
  $JDT daemon start >/dev/null 2>&1
  local has
  has=$($JDT pointed get --json 2>/dev/null | python3 -c "import sys,json;print('yes' if json.load(sys.stdin).get('selection') else 'no')" 2>/dev/null)
  if [ "$has" = "yes" ]; then
    demo_run "取最新选区（默认详略）"       $JDT pointed get --json
    demo_run "取最新选区（无文本 + 布局CSS）" $JDT pointed get 0 1 --json
    demo_run "列出选区历史"                 $JDT pointed list --json
  else
    c_note "当前无选区。请在浏览器 Option+Click 圈选元素、写 note、按 Cmd/Ctrl+Enter，再重跑本段"
    demo_list "$JDT pointed get --json" "取最新选区"
    demo_list "$JDT pointed get 0 1 --json" "取最新选区（无文本 + 布局CSS）"
    demo_list "$JDT pointed list --json" "列出选区历史"
  fi
  demo_list "$JDT pointed use <selectionId> --json" "按 id 取历史选区"
  demo_list "$JDT pointed clear" "清理全部选区"
  c_note "写操作仅列出："
  demo_list "$JDT pointed install" "交互式为各 AI 工具铺 /pointed skill 并清旧 MCP"
  demo_list "$JDT init" "一键：铺扩展 + 交互选 agent 铺 skill + 装 shell 补全"
}

# ============================================================
# joyspace —— 云文档（读+写全真跑，自建闭环，结束清理）
# ============================================================
demo_joyspace() {
  c_title "joyspace（JoySpace 云文档，读+写全真跑）"
  demo_run "查看登录态" $JDT joyspace status
  if ! $JDT joyspace status 2>&1 | grep '已缓存\|可复用' >/dev/null; then
    c_note "JoySpace 未登录，跳过整段（涉及建/删真实数据）"; return
  fi

  c_sub "joyspace 读操作"
  demo_run "团队空间列表"     $JDT joyspace list spaces
  demo_run "个人文档列表"     $JDT joyspace list personal --limit 10
  demo_run "搜索文档"         $JDT joyspace search "个微"
  demo_run "模板分类浏览"     $JDT joyspace template
  # 动态取一个 teamId 演示 list space
  local TEAM
  TEAM=$($JDT joyspace list spaces --json 2>/dev/null | python3 -c "import sys,json,re
try:
  d=json.load(sys.stdin); rows=d.get('rows',[])
  u=rows[0].get('url','') if rows else ''
  m=re.search(r'/teams/([^/?]+)',u); print(m.group(1) if m else '')
except Exception: print('')")
  [ -n "$TEAM" ] && demo_run "指定团队空间内容（teamId=$TEAM）" $JDT joyspace list space --space-id "$TEAM" --limit 10

  c_sub "joyspace 写操作闭环（自建产物 → 操作 → 全部清理）"
  local TS DOC_A FOLDER_F SHEET_S DOC_B
  TS=$(date +%m%d-%H%M%S)

  # 1. create doc
  c_note "① 新建演示文档"
  c_cmd "$JDT joyspace create doc --title \"[demo] iramcli演示-$TS\""
  DOC_A=$($JDT joyspace create doc --title "[demo] iramcli演示-$TS" --json 2>/dev/null | json_field id)
  record_artifact "$DOC_A"
  echo "  → docId=$DOC_A"; echo

  # 2. create folder
  c_note "② 新建演示文件夹"
  c_cmd "$JDT joyspace create folder --title \"[demo] 演示夹-$TS\""
  FOLDER_F=$($JDT joyspace create folder --title "[demo] 演示夹-$TS" --json 2>/dev/null | json_field id)
  record_artifact "$FOLDER_F"
  echo "  → folderId=$FOLDER_F"; echo

  # 3. create sheet
  c_note "③ 新建演示多维表格"
  c_cmd "$JDT joyspace create sheet --title \"[demo] 演示表-$TS\""
  SHEET_S=$($JDT joyspace create sheet --title "[demo] 演示表-$TS" --json 2>/dev/null | json_field id)
  record_artifact "$SHEET_S"
  echo "  → sheetId=$SHEET_S"; echo

  # 4. view 自建文档
  [ -n "$DOC_A" ] && demo_run "④ 读取自建文档元数据" $JDT joyspace view "$DOC_A" --meta-only

  # 4.5 write 写入 markdown 正文（经浏览器扩展注入 Slate，需扩展连上 + 浏览器已登录 JoySpace）
  if [ -n "$DOC_A" ]; then
    c_sub "④½ 写入 markdown 正文（write，经 dom-pointer 扩展）"
    if $JDT browser status 2>&1 | grep -i 'error\|错误\|未连' >/dev/null; then
      c_note "dom-pointer 扩展未连上，write 仅列命令（扩展开启且浏览器已登录 JoySpace 后可执行）"
      demo_list "$JDT joyspace write $DOC_A --content \"# 标题\\n正文 **加粗**\\n\\n- 列表项\""
    else
      local MD_FILE="$HOME/.iramcli/tmp/demo-joyspace-write.md"
      mkdir -p "$(dirname "$MD_FILE")"
      cat > "$MD_FILE" <<'MD'
# 演示：markdown 正文写入

这是通过 `iramcli joyspace write` 写入的正文，支持 **加粗**、*斜体*、`行内代码`。

## 功能清单

- 标题 / 段落 / 列表
- 表格 / 代码块 / 引用

| 能力 | 状态 |
|------|------|
| 标题 | ok |
| 表格 | ok |

```js
const hello = 'joyspace';
```

> 引用块也支持
MD
      demo_run "写入 markdown 正文（末尾追加）" $JDT joyspace write "$DOC_A" --file "$MD_FILE"
      sleep 2
      demo_run "读回正文验证写入效果"           $JDT joyspace view "$DOC_A"
      rm -f "$MD_FILE" 2>/dev/null
    fi
  fi

  # 5. star 收藏再取消
  if [ -n "$DOC_A" ]; then
    demo_run "⑤ 收藏文档"     $JDT joyspace star "$DOC_A" --action add
    demo_run "⑤ 取消收藏"     $JDT joyspace star "$DOC_A" --action remove
  fi

  # 6. copy 复制副本
  if [ -n "$DOC_A" ]; then
    c_note "⑥ 复制文档副本"
    c_cmd "$JDT joyspace copy $DOC_A"
    DOC_B=$($JDT joyspace copy "$DOC_A" --json 2>/dev/null | python3 -c "import sys,json,re
try:
  d=json.load(sys.stdin); rows=d.get('rows',[])
  u=next((r.get('value','') for r in rows if r.get('field')=='copy_url'),'')
  m=re.search(r'/pages/([^/?]+)',u); print(m.group(1) if m else '')
except Exception: print('')")
    record_artifact "$DOC_B"
    echo "  → 副本 docId=$DOC_B"; echo
  fi

  # 7. move 副本进文件夹
  if [ -n "$DOC_B" ] && [ -n "$FOLDER_F" ]; then
    demo_run "⑦ 移动副本到演示文件夹" $JDT joyspace move "$DOC_B" --target "$FOLDER_F"
  fi

  # 8. list folder（move 后可见副本）
  [ -n "$FOLDER_F" ] && demo_run "⑧ 列出自建文件夹内容（含刚移入的副本）" $JDT joyspace list folder --folder-id "$FOLDER_F"

  # 9. export 多维表格
  [ -n "$SHEET_S" ] && demo_run "⑨ 导出多维表格为 xlsx" $JDT joyspace export "$SHEET_S"

  # 10. 清理演示产物（独立命令：bash scripts/demo.sh joyspace delete）
  c_sub "⑩ 清理演示产物"
  c_note "本次创建的产物：$DOC_A $DOC_B $SHEET_S $FOLDER_F"
  c_note "产物 id 已记录到：$JOYSPACE_ARTIFACTS"
  c_note "执行清理请运行：bash scripts/demo.sh joyspace delete"
  # 兜底清理 export 落盘的 xlsx（默认在 ~/Downloads/<sheetId>.xlsx）
  [ -n "$SHEET_S" ] && rm -f "$HOME/Downloads/$SHEET_S.xlsx" 2>/dev/null
  echo
  c_note "演示完成。产物未自动删除，用 joyspace delete 子命令清理（含回收站彻底删除）"
}

# 独立清理命令：demo.sh joyspace delete
# 读产物记录文件，逐个 delete 移入回收站 → 再按 originId 匹配 purge 彻底删除，真正零残留。
# 不依赖标题前缀（sheet 建出来无标题）或列表覆盖范围（副本被 move 进文件夹、folder 不在根列表）。
demo_joyspace_delete() {
  c_title "joyspace 清理演示产物（delete + purge）"
  if ! $JDT joyspace status 2>&1 | grep '已缓存\|可复用' >/dev/null; then
    c_note "JoySpace 未登录，跳过"; return
  fi
  if [ ! -s "$JOYSPACE_ARTIFACTS" ]; then
    c_note "无产物记录（$JOYSPACE_ARTIFACTS 不存在或为空），无需清理"
    return
  fi

  # 读记录的产物 id（去重、去空）
  local IDS
  IDS=$(python3 -c "
import sys
seen=set(); out=[]
for line in open('$JOYSPACE_ARTIFACTS'):
  x=line.strip()
  if x and x not in seen: seen.add(x); out.append(x)
print('\n'.join(out))")

  c_sub "一：删除演示产物（移入回收站）"
  while IFS= read -r id; do
    [ -z "$id" ] && continue
    c_cmd "$JDT joyspace delete $id --execute"
    local out
    out=$($JDT joyspace delete "$id" --execute 2>&1 | head -1)
    if echo "$out" | grep -q '没有权限\|不存在'; then
      c_note "（已随父级文件夹删除或不存在，跳过）"
    else
      echo "$out"
    fi
  done <<< "$IDS"
  echo

  c_sub "二：从回收站彻底删除（purge）"
  # 按 originId（=产物 id）匹配回收站条目，取 trashId 后 purge
  local TRASH_IDS
  TRASH_IDS=$($JDT joyspace list trash --limit 100 --json 2>/dev/null | IDS="$IDS" python3 -c "
import sys,json,os
want=set(x for x in os.environ.get('IDS','').split('\n') if x)
try:
  d=json.load(sys.stdin)
  print(','.join(str(r.get('trashId')) for r in d.get('rows',[]) if r.get('originId') in want))
except Exception: print('')")
  if [ -n "$TRASH_IDS" ]; then
    c_cmd "$JDT joyspace purge $TRASH_IDS --execute"
    $JDT joyspace purge "$TRASH_IDS" --execute 2>&1 | head -20 || true
  else
    c_note "回收站无匹配条目（可能已彻底删除）"
  fi

  # 清空记录文件
  : > "$JOYSPACE_ARTIFACTS"
  echo
  c_note "清理完成（回收站彻底删除），产物记录已清空"
}

# ============================================================
# 主流程
# ============================================================
ALL_DOMAINS="auth db jes logbook ducc pmp xingyun easyjob browser daemon pointed joyspace"

main() {
  local target="${1:-}"
  local sub="${2:-}"
  command -v $JDT >/dev/null 2>&1 || { echo "未安装 iramcli，请先安装/接入"; exit 1; }

  # 二级子命令：joyspace delete —— 清理演示产物
  if [ "$target" = "joyspace" ] && [ "$sub" = "delete" ]; then
    demo_joyspace_delete
    return
  fi

  if [ -n "$target" ]; then
    if ! echo " $ALL_DOMAINS " | grep -q " $target "; then
      echo "未知 domain：$target"; echo "可选：$ALL_DOMAINS"
      echo "清理演示产物：bash scripts/demo.sh joyspace delete"
      exit 2
    fi
    "demo_$target"
    return
  fi

  for d in $ALL_DOMAINS; do
    "demo_$d"
  done
  c_title "演示结束"
}

main "$@"
