'use strict';

// ===== 认证域注册表 =====
//
// 全局 `iramcli login` 与「统一 login/status」的单一真源：每个需要登录态的域在此登记
// 登录页 URL、cookie store key、判定登录成功的 cookie、是否复用其他域 SSO 等。
// 各域自身的登录实现仍在 commands/<domain>/，这里只描述「登录态元信息」，供全局编排使用。
//
// 复用关系（reuseFrom）：京东内网多数 .jd.com 系统共用 SSO，一次登录多处可用。
// 例：joyspace/ducc/jes 复用 xingyun 存的 cookie；pmp 直接把 cookie 存在 xingyun 键下。

const AUTH_DOMAINS = [
  {
    key: 'db',
    name: 'MyDB',
    storeDomain: 'mydb.jdfmgt.com',
    loginUrl: 'https://mydb.jdfmgt.com/',
    requiredCookie: 'rememberMe',
    allCookies: false,
    reuseFrom: null,
    loginCmd: 'iramcli db login',
    note: '独立 rememberMe，与 .jd.com SSO 互不通用',
  },
  {
    key: 'xingyun',
    name: '行云',
    storeDomain: 'xingyun.jd.com',
    loginUrl: 'http://xingyun.jd.com/jdosCD/ls/apps',
    requiredCookie: 'sso.jd.com',
    allCookies: true,
    reuseFrom: null,
    loginCmd: 'iramcli xingyun login',
    note: '.jd.com SSO 源头，登录后 joyspace/ducc/jes/pmp 均可复用',
  },
  {
    key: 'joyspace',
    name: 'JoySpace',
    storeDomain: 'joyspace.jd.com',
    loginUrl: 'https://joyspace.jd.com',
    requiredCookie: 'sso.jd.com',
    allCookies: true,
    reuseFrom: 'xingyun.jd.com',
    loginCmd: 'iramcli joyspace login',
  },
  {
    key: 'ducc',
    name: 'DUCC',
    storeDomain: 'taishan.jd.com',
    loginUrl: 'https://taishan.jd.com/ducc/web/nswork',
    requiredCookie: 'sso.jd.com',
    allCookies: true,
    reuseFrom: 'xingyun.jd.com',
    loginCmd: 'iramcli ducc login',
  },
  {
    key: 'jes',
    name: 'JES',
    storeDomain: 'taishan.jd.com',
    loginUrl: 'https://taishan.jd.com/jes/integration/clusterManager',
    requiredCookie: 'sso.jd.com',
    allCookies: true,
    reuseFrom: 'xingyun.jd.com',
    loginCmd: 'iramcli jes login',
    note: 'query 走 .jd.com SSO；模板接口的 tpaas 登录态见 jes-tpaas',
  },
  {
    key: 'jes-tpaas',
    name: 'JES-tpaas',
    storeDomain: 'es.tpaas.jd.com',
    loginUrl: 'https://tpaas.jd.com/es/clusters/jdtechcn-north-1/es-v4vwhii0g4?tab=index',
    requiredCookie: 'uas_token_uas-tpaas.jdcloud.com',
    allCookies: true,
    reuseFrom: null,
    loginCmd: 'iramcli jes login',
    note: '索引模板接口用，jdcloud UAS 独立登录态，与 query 的 SSO 分开',
  },
  {
    key: 'pmp',
    name: '行云PMP',
    storeDomain: 'xingyun.jd.com',
    loginUrl: 'http://xingyun.jd.com/jtime/percentReport/percentweekly',
    requiredCookie: 'sso.jd.com',
    allCookies: true,
    reuseFrom: 'xingyun.jd.com',
    loginCmd: 'iramcli pmp login',
    note: 'cookie 与行云共用（同存 xingyun.jd.com 键）',
  },
  {
    key: 'logbook',
    name: 'Logbook',
    storeDomain: 'dongmonitor.jd.com',
    loginUrl: 'https://dongmonitor.jd.com/logbook/query/grep?appName=ccs-am-server&platform=jdos',
    requiredCookie: 'sso.jd.com',
    allCookies: true,
    reuseFrom: null,
    loginCmd: 'iramcli logbook login',
    note: '独立 OIDC（origin-gateway-new），与行云 cookie 不通用',
  },
  {
    key: 'easyjob',
    name: 'EasyJob',
    storeDomain: 'schedule.jd.com',
    loginUrl: 'https://schedule.jd.com/app/list',
    requiredCookie: 'schedule-session-id',
    allCookies: true,
    reuseFrom: null,
    loginCmd: 'iramcli easyjob login',
    note: '独立会话 cookie（schedule-session-id），同一京东 SSO 账号',
  },
];

// 判定某域是否已具备可用登录态：自身 store 有 cookie，或其复用来源有 cookie。
// getCookieHeader 由调用方（lib/auth）注入，避免循环依赖。
function isAuthed(domain, getCookieHeader) {
  if (getCookieHeader(domain.storeDomain)) return { authed: true, via: 'self' };
  if (domain.reuseFrom && getCookieHeader(domain.reuseFrom)) return { authed: true, via: domain.reuseFrom };
  return { authed: false, via: null };
}

module.exports = { AUTH_DOMAINS, isAuthed };
