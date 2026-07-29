'use strict';

// iramcli jes template-detail —— 查看单个索引模板详情（settings + mappings）
// tpaas openApi describeIndexTemplate，UAS 鉴权；result 是 JSON 字符串需二次解析。

const S = require('./shared');

async function run(argv) {
  const parsed = S.parseArgs(argv, {
    string: ['instance-id', 'cluster', 'env', 'region-id', 'template', 'template-name'],
    boolean: ['json', 'auto-login'],
  });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];
  const regionId = parsed['region-id'] || S.DEFAULT_REGION_ID;

  try {
    const templateName = String(parsed.template ?? parsed['template-name'] ?? '').trim();
    if (!templateName) throw S.errArgs('缺少 --template（模板名，如 index_swechat_record_pre）');

    const cookieRef = { value: await S.tpaasGetCookieOrThrow(autoLogin) };
    const instanceId = await S.resolveInstanceIdAsync(parsed, cookieRef, autoLogin);
    const params = { instanceId, templateName };

    const json = await S.openApiWithAuth(cookieRef, autoLogin, 'describeIndexTemplate', params, regionId, '获取索引模板详情');

    // result 为 JSON 字符串，二次 parse
    let detail = json.result;
    if (typeof detail === 'string') {
      try {
        detail = JSON.parse(detail);
      } catch (_) {
        // 保底：解析失败原样返回
      }
    }

    if (asJson) {
      process.stdout.write(JSON.stringify({ ok: true, instanceId, templateName, template: detail }) + '\n');
      return 0;
    }
    // 人读：直接美化打印模板 JSON（settings/mappings 结构较深，表格不合适）
    process.stdout.write(`索引模板：${templateName}（实例 ${instanceId}）\n\n`);
    process.stdout.write(JSON.stringify(detail, null, 2) + '\n');
    return 0;
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run };
