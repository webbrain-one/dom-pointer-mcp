'use strict';

const S = require('./shared');

// 创建工作项/任务/迭代。--type card(默认)|task|sprint。card/sprint 默认预览需 --confirm；task 直接创建。
async function cmdCreate(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const type = String(parsed.type || 'card');

    if (type === 'task') {
      if (!parsed.card) throw S.errArgs('创建任务需要 --card 参数。next: iramcli pmp list cards --space <id>');
      if (!parsed.content) throw S.errArgs('创建任务需要 --content 参数。');
      let erp = parsed.erp ? String(parsed.erp) : '';
      if (!erp) erp = (await S.getMe(cookieRef, autoLogin)).erp || '';
      const resp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours`, {
        method: 'POST', appId: 'jacp',
        body: { content: String(parsed.content), erp, startDate: parsed.start || '', deadline: parsed.end || '', status: 1, cardId: Number(parsed.card) },
      });
      if (!resp || resp.code !== 200) throw S.errBiz(`创建任务失败：${(resp && resp.message) || '未知错误'}`);
      return S.emitFields(asJson, [{ field: 'status', value: '任务已创建' }, { field: 'taskId', value: resp.data && resp.data.id }]);
    }

    if (type === 'sprint') {
      if (!parsed.space) throw S.errArgs('创建迭代需要 --space 参数。next: iramcli pmp list spaces');
      if (!parsed.name) throw S.errArgs('创建迭代需要 --name 参数。');
      if (!parsed.start || !parsed.end) throw S.errArgs('创建迭代需要 --start 和 --end 参数。');
      if (!parsed.confirm) {
        return S.emitFields(asJson, [
          { field: '_preview', value: '未提交（加 --confirm 才创建）' },
          { field: '迭代名', value: String(parsed.name) },
          { field: '空间', value: String(parsed.space) },
          { field: '起止', value: `${parsed.start} ~ ${parsed.end}` },
        ]);
      }
      const resp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceSprint`, {
        method: 'POST', appId: 'jacp',
        body: { name: String(parsed.name), startDate: String(parsed.start), endDate: String(parsed.end), spaceId: Number(parsed.space) },
      });
      if (!resp || resp.code !== 200) throw S.errBiz(`创建迭代失败：${(resp && resp.message) || '未知错误'}`);
      return S.emitFields(asJson, [{ field: 'status', value: '迭代已创建' }, { field: 'sprintId', value: (resp.data && resp.data.id) || resp.data }]);
    }

    // 默认 card（工作项/需求）
    if (!parsed.space) throw S.errArgs('创建工作项需要 --space 参数。next: iramcli pmp list spaces');
    if (!parsed.name) throw S.errArgs('创建工作项需要 --name 参数。');
    if (!parsed.confirm) {
      return S.emitFields(asJson, [
        { field: '_preview', value: '未提交（加 --confirm 才创建）' },
        { field: '名称', value: String(parsed.name) },
        { field: '空间', value: String(parsed.space) },
      ]);
    }
    const me = await S.getMe(cookieRef, autoLogin);
    const erp = me.erp || '';
    const resp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard`, {
      method: 'POST', appId: 'jacp',
      body: {
        name: String(parsed.name), workitemTypeCode: '22_00094706', spaceId: Number(parsed.space),
        priorityId: 2, sprintId: -1, statusId: 20, demandSourceId: 2, multilingual: 0,
        demanders: [{ erp, name: me.name || erp }], followers: [], attachments: [], tags: [], products: [],
        description: '', richText: '', urgent: false, confidential: false, spaceExtendedFields: {}, orgExtendedFields: { enum_663397: 'fengkong_2' },
      },
    });
    if (!resp || resp.code !== 200) throw S.errBiz(`创建工作项失败：${(resp && resp.message) || '未知错误'}`);
    return S.emitFields(asJson, [{ field: 'status', value: '工作项已创建' }, { field: 'cardId', value: resp.data && resp.data.id }]);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdCreate };
