'use strict';

// 交互：click/hover/type/press/scroll/waitfor/upload

const S = require('./shared');

const ACTIONS = ['click', 'hover', 'type', 'press', 'scroll', 'waitfor', 'upload'];

async function run(action, p, asJson) {
  return S.exec(action, p, asJson);
}

module.exports = { ACTIONS, run };
