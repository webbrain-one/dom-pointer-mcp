'use strict';

// 页面：content/snapshot/screenshot/evaluate
// screenshot 带 --path 且响应含 dataBase64 时落盘并输出 {saved: path}，其余走默认输出。

const S = require('./shared');

const ACTIONS = ['content', 'snapshot', 'screenshot', 'evaluate'];

function screenshotPost(result, p, asJson) {
  if (p.path && result && result.dataBase64) {
    require('fs').writeFileSync(p.path, Buffer.from(result.dataBase64, 'base64'));
    S.out(asJson, true, { result: { saved: p.path } });
    return true;
  }
  return false;
}

async function run(action, p, asJson) {
  const post = action === 'screenshot' ? screenshotPost : undefined;
  return S.exec(action, p, asJson, post);
}

module.exports = { ACTIONS, run };
