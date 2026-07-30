'use strict';

// 标签：tabs/newtab/closetab

const S = require('./shared');

const ACTIONS = ['tabs', 'newtab', 'closetab'];

async function run(action, p, asJson) {
  return S.exec(action, p, asJson);
}

module.exports = { ACTIONS, run };
