'use strict';

const S = require('./shared');

async function cmdApps(argv) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  try {
    const fp = await S.getFp(cookieRef, autoLogin);
    const json = await S.apiWithAuth(cookieRef, autoLogin, '/user/app/list/v2', { method: 'POST', body: {}, fp });
    let apps = Array.isArray(json.data) ? json.data : [];
    const keyword = (parsed._[0] || '').toLowerCase();
    if (keyword) apps = apps.filter((a) => String(a.appId || '').toLowerCase().includes(keyword));
    const rows = apps.map((a) => ({
      appId: a.appId,
      online: a.online ? '在线' : '离线',
      clientNum: a.clientNum,
      aliveClientNum: a.aliveClientNum,
      successNum: a.successNum,
      failedNum: a.failedNum,
      organization: a.organization || '',
    }));
    return S.emitRows(asJson, { columns: ['appId', 'online', 'clientNum', 'aliveClientNum', 'successNum', 'failedNum', 'organization'], rows }, 'horizontal');
  } catch (e) {
    return S.failFromErr(asJson, e);
  }
}

module.exports = { run: cmdApps };
