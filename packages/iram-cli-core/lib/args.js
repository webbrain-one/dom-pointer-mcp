'use strict';

// 极简零依赖参数解析。
// 用法：parseArgs(argv, { string: ['ds','sql'], boolean: ['json','auto-login'] })
// 返回 { _: [位置参数], <flag>: value }
// 支持：--key value / --key=value / --flag(布尔) / -x(单字符别名不处理，保持简单)
function parseArgs(argv, opts = {}) {
  const stringFlags = new Set(opts.string || []);
  const boolFlags = new Set(opts.boolean || []);
  const aliases = opts.alias || {}; // { short: 'long' }
  const out = { _: [] };

  const resolve = (name) => aliases[name] || name;

  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--') {
      // 其余全部当位置参数
      for (let j = i + 1; j < argv.length; j++) out._.push(argv[j]);
      break;
    }
    if (tok.startsWith('--')) {
      let key = tok.slice(2);
      let val;
      const eq = key.indexOf('=');
      if (eq >= 0) {
        val = key.slice(eq + 1);
        key = key.slice(0, eq);
      }
      key = resolve(key);
      if (val !== undefined) {
        out[key] = val;
      } else if (boolFlags.has(key)) {
        out[key] = true;
      } else if (stringFlags.has(key)) {
        // 取下一个 token 作为值
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out[key] = next;
          i++;
        } else {
          out[key] = '';
        }
      } else {
        // 未声明的 flag：若下一个不是 flag 则当值，否则当布尔
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out[key] = next;
          i++;
        } else {
          out[key] = true;
        }
      }
    } else if (tok.startsWith('-') && tok.length > 1) {
      const key = resolve(tok.slice(1));
      const next = argv[i + 1];
      if (boolFlags.has(key)) {
        out[key] = true;
      } else if (next !== undefined && !next.startsWith('-')) {
        out[key] = next;
        i++;
      } else {
        out[key] = true;
      }
    } else {
      out._.push(tok);
    }
  }
  return out;
}

module.exports = { parseArgs };
