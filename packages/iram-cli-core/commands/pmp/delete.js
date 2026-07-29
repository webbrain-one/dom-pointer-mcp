'use strict';

const S = require('./shared');

// 删除工作项(--card + --space)或任务(--task)。默认预览，加 --confirm 执行。
async function cmdDelete(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    if (!parsed.card && !parsed.task) throw S.errArgs('请指定 --card 或 --task 来删除对应对象。');

    if (parsed.task) {
      const taskId = Number(parsed.task);
      if (!parsed.confirm) {
        return S.emitFields(asJson, [
          { field: '_preview', value: '未删除（加 --confirm 才执行）' },
          { field: 'DELETE', value: `/jacp/api/v1/bizSpaceCard/personHours?id=${taskId}` },
        ]);
      }
      const resp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/personHours?id=${taskId}`, {
        method: 'DELETE', appId: 'jacp',
      });
      if (!resp || resp.code !== 200) throw S.errBiz(`删除任务失败：${(resp && resp.message) || '未知错误'}`);
      return S.emitFields(asJson, [{ field: 'status', value: '任务已删除' }, { field: 'taskId', value: taskId }]);
    }

    // 删工作项
    const cardId = Number(parsed.card);
    if (!parsed.space) throw S.errArgs('删除工作项需要 --space 参数。next: iramcli pmp list spaces');
    if (!parsed.confirm) {
      return S.emitFields(asJson, [
        { field: '_preview', value: '未删除（加 --confirm 才执行）' },
        { field: 'cardId', value: cardId },
        { field: 'space', value: String(parsed.space) },
      ]);
    }
    const resp = await S.apiWithAuth(cookieRef, autoLogin, `${S.XINGYUN_BASE}/jacp/api/v1/bizSpaceCard/${cardId}?spaceId=${encodeURIComponent(String(parsed.space))}`, {
      method: 'DELETE', appId: 'jacp',
    });
    if (!resp || resp.code !== 200) throw S.errBiz(`删除工作项失败：${(resp && resp.message) || '未知错误'}`);
    return S.emitFields(asJson, [{ field: 'status', value: '工作项已删除' }, { field: 'cardId', value: cardId }]);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdDelete };
