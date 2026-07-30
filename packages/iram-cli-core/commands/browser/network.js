'use strict';

// 网络：network/network-get

const S = require('./shared');

const ACTIONS = ['network', 'network-get'];

async function run(action, p, asJson) {
  return S.exec(action, p, asJson);
}

module.exports = { ACTIONS, run };
