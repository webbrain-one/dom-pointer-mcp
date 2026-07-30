'use strict';

// 导航：navigate/reload/back/forward

const S = require('./shared');

const ACTIONS = ['navigate', 'reload', 'back', 'forward'];

async function run(action, p, asJson) {
  return S.exec(action, p, asJson);
}

module.exports = { ACTIONS, run };
