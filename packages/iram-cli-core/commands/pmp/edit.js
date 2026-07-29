'use strict';

const S = require('./shared');

// 编辑工作项卡片属性。默认预览，加 --confirm 执行。
async function cmdEdit(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    if (!parsed.space) throw S.errArgs('缺少 --space 空间 id。');
    if (!parsed.card) throw S.errArgs('缺少 --card 卡片 id。');
    if (!parsed.props) throw S.errArgs('缺少 --props 属性 JSON（如 {"cardStatusId":13}）。');
    let properties;
    try {
      properties = JSON.parse(String(parsed.props));
    } catch (e) {
      throw S.errArgs('--props 不是合法 JSON：' + String(parsed.props));
    }
    const payload = { cardId: Number(parsed.card), spaceId: Number(parsed.space), properties };

    if (!parsed.confirm) {
      return S.emitFields(asJson, [
        { field: '_preview', value: '未提交（加 --confirm 才编辑）' },
        { field: 'PUT', value: '/jacp/api/v1/bizSpaceCard/editCardProperties' },
        { field: 'body', value: JSON.stringify(payload) },
      ]);
    }
    const resp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/editCardProperties`, {
      method: 'PUT', appId: 'jacp', body: payload,
    });
    if (!resp || resp.code !== 200) throw S.errBiz(`编辑失败：${(resp && (resp.msg || resp.message)) || '未知错误'}`);
    return S.emitFields(asJson, [
      { field: 'status', value: '编辑成功' },
      { field: 'cardId', value: Number(parsed.card) },
      { field: 'props', value: JSON.stringify(properties) },
    ]);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdEdit };
