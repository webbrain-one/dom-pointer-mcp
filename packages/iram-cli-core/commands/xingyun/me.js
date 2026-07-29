'use strict';

const S = require('./shared');

async function cmdMe(argv, cfg) {
  const { parsed, asJson, autoLogin, cookieRef } = await S.prep(argv);
  const app = parsed._[0];
  const userResult = await S.apiWithAuth(cookieRef, autoLogin, '/jdos/api/user');
  if (!userResult || userResult.code !== 200) return S.fail(asJson, 'network', '获取用户信息失败', null, 5);
  const user = (userResult.data && userResult.data.user) || {};
  const rows = [
    { field: '用户名', value: user.username || '' },
    { field: '姓名', value: user.fullname || '' },
    { field: '部门', value: user.orgName || '' },
  ];
  if (app) {
    const rolesResult = await S.apiWithAuth(cookieRef, autoLogin, `/jdos/api/apps/${app}/userRoles`);
    if (rolesResult && rolesResult.code === 200 && rolesResult.data) {
      rows.push({ field: `角色(${app})`, value: rolesResult.data.join(', ') });
    }
  }
  return S.emitRows(asJson, { columns: ['field', 'value'], rows });
}

module.exports = { run: cmdMe };
