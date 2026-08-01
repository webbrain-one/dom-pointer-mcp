'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
// 备注：iramcli 零依赖，不引 `ws`。真实往返验证放在阶段 D 的 ego E2E（真扩展 + 真 server）。
// 这里以“契约说明”存在：sendCommand 生成 requestId、组装 browser-cmd、按 requestId 匹配 browser-result、超时 reject。
// Task 11 的手动 smoke + Task 13 E2E 做真实验证。

test('browser-bridge 契约：sendCommand 存在且导出 DEFAULT_PORT', async () => {
  const bridge = require('../lib/browser-bridge');
  assert.strictEqual(typeof bridge.sendCommand, 'function');
  assert.strictEqual(bridge.DEFAULT_PORT, 17007);
});
