'use strict';

// ===== auth（MyDB 登录态管理）共享层 =====
//
// auth 域负责登录 MyDB（mydb.jdfmgt.com，用 rememberMe cookie，与 .jd.com SSO 互不通用）。
// db 域读取同一份 mydb 缓存 cookie。

const { parseArgs } = require('../../lib/args');
const auth = require('../../lib/auth');
const config = require('../../lib/config');

const MYDB_ORIGIN = 'https://mydb.jdfmgt.com';
const MYDB_DOMAIN = 'mydb.jdfmgt.com';
const MYDB_LOGIN_URL = MYDB_ORIGIN + '/';
const REQUIRED_COOKIE = 'rememberMe';

module.exports = {
  MYDB_ORIGIN,
  MYDB_DOMAIN,
  MYDB_LOGIN_URL,
  REQUIRED_COOKIE,
  parseArgs,
  auth,
  config,
};
