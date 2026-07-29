'use strict';

// 带 cookie 的 HTTP 封装（用 Node v20+ 内置 fetch）。
// 约定：mydb 平台 cookie 失效 → HTTP 403 空 body。

class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthError';
    this.errorType = 'auth';
  }
}

class NetworkError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NetworkError';
    this.errorType = 'network';
  }
}

function nowMs() {
  return Date.now();
}

// 发起请求；cookieHeader 为完整 Cookie 头字符串。
// 返回 { status, text, json }（json 解析失败为 null）。
async function request(url, { method = 'GET', headers = {}, body = null, cookieHeader = '' } = {}) {
  const finalHeaders = {
    'X-Requested-With': 'XMLHttpRequest',
    ...headers,
  };
  if (cookieHeader) finalHeaders['Cookie'] = cookieHeader;

  let resp;
  try {
    resp = await fetch(url, { method, headers: finalHeaders, body, redirect: 'manual' });
  } catch (e) {
    throw new NetworkError(`网络请求失败：${e.message}`);
  }

  const status = resp.status;
  const text = await resp.text().catch(() => '');

  // 403（cookie 失效/缺失）或 302 跳登录 → 认证失效
  if (status === 403) {
    throw new AuthError('登录态失效或缺失（平台返回 403）');
  }
  if (status === 302 || status === 301) {
    throw new AuthError('登录态失效（平台重定向到登录页）');
  }
  if (status >= 500) {
    throw new NetworkError(`平台服务异常（HTTP ${status}）`);
  }

  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {
    json = null;
  }
  return { status, text, json };
}

module.exports = { request, AuthError, NetworkError, nowMs };
