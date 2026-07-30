'use strict';

// 对话框：dialog

const S = require('./shared');

const ACTIONS = ['dialog'];

async function run(action, p, asJson) {
  return S.exec(action, p, asJson);
}

module.exports = { ACTIONS, run };
