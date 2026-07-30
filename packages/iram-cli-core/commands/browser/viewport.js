'use strict';

// 视口：emulate

const S = require('./shared');

const ACTIONS = ['emulate'];

async function run(action, p, asJson) {
  return S.exec(action, p, asJson);
}

module.exports = { ACTIONS, run };
