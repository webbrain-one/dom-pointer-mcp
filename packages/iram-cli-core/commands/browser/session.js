'use strict';

// 会话：attach/detach/status（无额外参数，走 exec 默认空 args 路径）

const S = require('./shared');

const ACTIONS = ['attach', 'detach', 'status'];

async function run(action, p, asJson) {
  return S.exec(action, p, asJson);
}

module.exports = { ACTIONS, run };
