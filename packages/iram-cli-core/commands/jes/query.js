'use strict';

// iramcli jes query —— 在 JES（泰山 tpaas ES）集群上执行 _search DSL

const S = require('./shared');
const http = require('../../lib/http');

async function run(argv) {
  const parsed = S.parseArgs(argv, {
    string: ['cluster', 'cluster-id', 'index', 'query', 'node', 'env'],
    boolean: ['json', 'auto-login'],
  });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const env = parsed.env || 'prod';

  try {
    const index = String(parsed.index ?? '').trim();
    if (!index) throw S.errArgs('缺少 --index（索引名，如 index_swechat_record_pre_202607）');

    // query：--query 或 stdin
    let queryRaw = parsed.query;
    if (queryRaw === undefined && !process.stdin.isTTY) {
      queryRaw = await S.readStdin();
    }
    queryRaw = String(queryRaw ?? '').trim();
    if (!queryRaw) throw S.errArgs('缺少 --query（ES 查询 DSL JSON），或从 stdin 传入');
    // 校验合法 JSON，规整为紧凑字符串
    let queryJson;
    try {
      queryJson = JSON.stringify(JSON.parse(queryRaw));
    } catch (e) {
      throw S.errArgs('--query 不是合法 JSON', e.message);
    }

    const cookieRef = { value: await S.getCookieOrThrow(autoLogin) };

    const exec = async () => {
      // 1) 解析 clusterId：优先 --cluster-id，否则按 --cluster 名称查列表
      let clusterId = String(parsed['cluster-id'] ?? '').trim();
      if (!clusterId) {
        const clusters = await S.fetchClusterList(cookieRef.value, env);
        const cluster = S.findCluster(clusters, parsed.cluster);
        clusterId = String(cluster.id ?? cluster.clusterId);
      }
      // 2) 解析节点：优先 --node，否则查集群节点取第一个
      let hostPort = String(parsed.node ?? '').trim();
      if (!hostPort) {
        const nodes = await S.fetchClusterNodes(cookieRef.value, clusterId, env);
        hostPort = S.pickFirstNode(nodes);
      }
      // 3) 执行查询
      const nodeUrl = S.buildNodeSearchUrl(hostPort, index);
      const content = await S.execEsCommand(cookieRef.value, clusterId, nodeUrl, queryJson, env);
      return { clusterId, nodeUrl, content };
    };

    let result;
    try {
      result = await exec();
    } catch (e) {
      if (e instanceof http.AuthError) {
        cookieRef.value = await S.reloginOrThrow(autoLogin);
        result = await exec();
      } else {
        throw e;
      }
    }

    return emitResult(asJson, result);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

// ===== 输出 =====
function emitResult(asJson, { clusterId, nodeUrl, content }) {
  if (asJson) {
    // content 即 ES 原生 _search 响应体
    process.stdout.write(JSON.stringify({ ok: true, clusterId, nodeUrl, result: content }) + '\n');
    return 0;
  }
  const hits = content?.hits?.hits;
  const total = content?.hits?.total;
  const totalVal = total && typeof total === 'object' ? total.value : total;
  if (Array.isArray(hits) && hits.length) {
    const rows = hits.map((h) => flatten(h._source ?? h));
    const cols = collectColumns(rows).map((name) => ({ name }));
    process.stdout.write(S.output.renderTable({ columns: cols, rows }, { style: 'auto' }));
    process.stdout.write(`\n\n共 ${totalVal ?? hits.length} 条命中，返回 ${hits.length} 条（集群 ${clusterId}）\n`);
    return 0;
  }
  // 无 hits（聚合 / _cat / count 等）：直接打印原始 JSON
  process.stdout.write(JSON.stringify(content, null, 2) + '\n');
  return 0;
}

function flatten(src) {
  const out = {};
  for (const [k, v] of Object.entries(src || {})) {
    out[k] = v && typeof v === 'object' ? JSON.stringify(v) : v;
  }
  return out;
}

function collectColumns(rows) {
  const seen = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.includes(k)) seen.push(k);
  return seen;
}

module.exports = { run };
