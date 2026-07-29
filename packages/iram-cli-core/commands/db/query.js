'use strict';

// iramcli db query —— 执行 MyDB SQL

const S = require('./shared');

async function run(argv, cfg) {
  const parsed = S.parseArgs(argv, {
    string: ['ds', 'db-id', 'sql', 'file', 'limit', 'offset', 'style'],
    boolean: ['json', 'auto-login'],
  });
  const asJson = !!parsed.json;
  const autoLogin = !!parsed['auto-login'];

  const sql = await S.readSqlInput(parsed);
  if (!sql) {
    return S.fail(asJson, 'args', '缺少 SQL。用 --sql "..."、--file x.sql 或标准输入管道传入。', null, 2);
  }
  if (!parsed.ds && !parsed['db-id']) {
    return S.fail(asJson, 'args', '缺少数据源。用 --ds <名字> 或 --db-id <id> 指定。', null, 2);
  }

  const limit = parseInt(parsed.limit, 10) || cfg.db.defaultLimit;
  const offset = parseInt(parsed.offset, 10) || 0;
  const page = Math.floor(offset / limit) + 1;

  let cookieHeader;
  try {
    cookieHeader = await S.getCookieOrThrow(autoLogin);
  } catch (e) {
    return S.failFromErr(asJson, e);
  }

  // 解析数据源
  let ds;
  try {
    ds = await resolveAndAuth(cookieHeader, parsed, autoLogin, (ch) => (cookieHeader = ch));
  } catch (e) {
    return S.failFromErr(asJson, e);
  }

  // 执行 SQL（403 自愈一次）
  let json;
  try {
    json = await S.commitSql(cookieHeader, { sql, dbId: ds.dbId, page, start: offset, limit });
  } catch (e) {
    if (e instanceof S.http.AuthError) {
      try {
        cookieHeader = await S.reloginOrThrow(autoLogin);
        json = await S.commitSql(cookieHeader, { sql, dbId: ds.dbId, page, start: offset, limit });
      } catch (e2) {
        return S.failFromErr(asJson, e2);
      }
    } else {
      return S.failFromErr(asJson, e);
    }
  }

  // 平台业务错误
  if (json && json.errMsg) {
    return S.fail(asJson, 'sql', json.errMsg, { errorCode: json.errorCode, errMsg: json.errMsg }, 4);
  }
  const ri = (json && json.resultInfo) || {};
  const types = ri.types || {};
  const dataRows = ri.data || [];
  const columns = Object.keys(types).map((name) => ({ name, type: types[name] }));
  // 若无 types（如 DDL/无结果集），从首行推列
  if (columns.length === 0 && dataRows.length > 0) {
    Object.keys(dataRows[0]).forEach((name) => columns.push({ name, type: '' }));
  }

  const result = {
    ok: true,
    datasource: ds,
    duration: ri.duration != null ? ri.duration : 0,
    rowCount: dataRows.length,
    columns,
    rows: dataRows,
  };

  if (asJson) {
    process.stdout.write(JSON.stringify(result) + '\n');
  } else {
    const style = parsed.style || cfg.db.tableStyle;
    process.stdout.write(S.output.renderTable(result, { style, wideThreshold: cfg.db.wideThreshold }));
    process.stdout.write(S.output.renderSummary(result) + '\n');
  }
  return 0;
}

// 解析数据源，若列表接口返回 403 则自愈
async function resolveAndAuth(cookieHeader, parsed, autoLogin, onCookie) {
  if (parsed['db-id']) {
    // 直传 dbId：仍取一次列表拿 dbName（尽力，失败则只回显 dbId）
    let list = [];
    try {
      list = await S.fetchDataSources(cookieHeader);
    } catch (e) {
      if (e instanceof S.http.AuthError) {
        cookieHeader = await S.reloginOrThrow(autoLogin);
        onCookie(cookieHeader);
        list = await S.fetchDataSources(cookieHeader);
      }
    }
    const hit = list.find((d) => String(d.id) === String(parsed['db-id']));
    return {
      ds: hit ? S.schemaOf(hit.dbName) : String(parsed['db-id']),
      dbId: parseInt(parsed['db-id'], 10),
      dbName: hit ? hit.dbName : null,
    };
  }
  let list;
  try {
    list = await S.fetchDataSources(cookieHeader);
  } catch (e) {
    if (e instanceof S.http.AuthError) {
      cookieHeader = await S.reloginOrThrow(autoLogin);
      onCookie(cookieHeader);
      list = await S.fetchDataSources(cookieHeader);
    } else {
      throw e;
    }
  }
  const d = S.resolveDataSource(list, parsed.ds);
  return { ds: parsed.ds, dbId: d.id, dbName: d.dbName };
}

module.exports = { run };
