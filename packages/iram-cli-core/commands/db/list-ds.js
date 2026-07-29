'use strict';

// iramcli db list-ds —— 列出 MyDB 数据源

const S = require('./shared');

async function run(argv) {
  const parsed = S.parseArgs(argv, { string: ['query'], boolean: ['json'] });
  const asJson = !!parsed.json;

  let cookieHeader;
  try {
    cookieHeader = await S.getCookieOrThrow(false);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }

  let list;
  try {
    list = await S.fetchDataSources(cookieHeader, parsed.query || '');
  } catch (e) {
    if (e instanceof S.http.AuthError) {
      e.message = S.auth.authErrorMessage({ platform: 'MyDB', loginUrl: S.MYDB_LOGIN_URL, loginCmd: 'iramcli db login', expired: true });
      e.errorType = 'auth';
    }
    return S.failFromErr(asJson, e);
  }

  list = list.slice().sort((a, b) => (a.dbName || '').localeCompare(b.dbName || ''));

  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: true, count: list.length, datasources: list }) + '\n');
    return 0;
  }
  const columns = [
    { name: 'schema' },
    { name: 'dbId' },
    { name: 'dbType' },
    { name: 'dbName' },
  ];
  const rows = list.map((d) => ({
    schema: S.schemaOf(d.dbName),
    dbId: d.id,
    dbType: S.dbTypeName(d.dbType, d.dbName),
    dbName: d.dbName,
  }));
  process.stdout.write(S.output.renderTable({ columns, rows }, { style: 'horizontal' }));
  process.stdout.write(`\n共 ${list.length} 个数据源\n`);
  return 0;
}

module.exports = { run };
