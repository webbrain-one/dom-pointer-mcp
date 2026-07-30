'use strict';

const config = require('../../lib/config');
const { renderDomainHelp } = require('../../lib/help');
const { VALID_TYPES } = require('./shared');
const { cmdLogin, cmdStatus } = require('./login');

// ===== 域入口 =====
const CMDS = {
  list: require('./list').run,
  view: require('./view').run,
  create: require('./create').run,
  write: require('./write').run,
  upload: require('./upload').run,
  export: require('./export').run,
  delete: require('./delete').run,
  purge: require('./purge').run,
  star: require('./star').run,
  copy: require('./copy').run,
  move: require('./move').run,
  search: require('./search').run,
  template: require('./template').run,
};

async function run(argv) {
  config.loadConfig();
  const action = argv[0];
  const rest = argv.slice(1);
  if (action === 'login') return cmdLogin(rest);
  if (action === 'status') return cmdStatus(rest);
  const handler = CMDS[action];
  if (handler) {
    const asJson = rest.includes('--json');
    try {
      return await handler(rest);
    } catch (e) {
      return require('./shared').failFromErr(asJson, e);
    }
  }
  process.stderr.write(
    renderDomainHelp({
      title: 'iramcli joyspace —— JoySpace 云文档（纯 API 命令集）',
      commands: [
        { usage: 'login', desc: '打开浏览器登录 JoySpace 并抓取 cookie' },
        { usage: 'status', desc: '查看登录态' },
        {
          usage: 'list <scope> [...]',
          desc: '列出内容。scope: spaces / space / folder / personal / trash',
          sub: [
            'list spaces',
            'list space --space-id <teamId|url> [--folder-id <id>] [--limit 50]',
            'list folder --folder-id <id|url> [--limit 50]',
            'list personal [--limit 50]',
            'list trash [--limit 50]                回收站列表（含 trashId，供 purge 用）',
            '（recent/created 依赖浏览器，请用 joytest MCP）',
          ],
        },
        {
          usage: 'view <doc-id> [--images] [--meta-only]',
          desc: '读文档：表格类（/table、/sheets）导出解析为行列；协作文档经浏览器抓正文',
          sub: [
            '表格类文档     自动导出解析为表格内容（--json 给结构化 rows）',
            '--images     额外拉正文图片落盘到 ~/.iramcli/tmp/joyspace-view（每次覆盖）',
            '--meta-only  只看元数据',
          ],
        },
        { usage: 'search <query> [--scope auto|related|all|team] [--team <name>] [--type doc] [--time week] [--limit 20]', desc: '搜索文档' },
        { usage: 'template [<分类|recent|recommend>] | template use <模板名> [--title 标题]', desc: '模板浏览/套用' },
        { usage: `create <type> [--title t] [--space <teamId|url>] [--folder-id <id>]`, desc: `新建内容。type: ${VALID_TYPES.join(' / ')}` },
        {
          usage: 'write <doc-id> (--content <md> | --file <path>) [--position end|start|<index>]',
          desc: '把 markdown 正文写入协作文档（经浏览器扩展注入 Slate，需浏览器已登录 JoySpace）',
          sub: [
            '--content <md>   直接给 markdown（字面 \\n 会还原为换行）',
            '--file <path>    从本地文件读 markdown',
            '--position       end(默认,末尾) / start(标题后) / 数字(插到该块索引前)',
          ],
        },
        { usage: 'upload <file> [--title t] [--space <teamId|url>] [--folder-id <id>]', desc: '上传本地 Office 文档（Word/Excel/PPT）为 JoySpace 在线文档' },
        { usage: 'copy <doc-id>', desc: '复制文档副本' },
        { usage: 'move <src[,src2]> --target <folderId> [--type auto|page|folder] [--team-id <id>]', desc: '移动文档/文件夹' },
        { usage: 'star <doc-id> [--action toggle|add|remove]', desc: '收藏/取消收藏' },
        { usage: 'delete <doc-id> [--execute]', desc: '删除（默认 dry-run，--execute 移入回收站）' },
        { usage: 'purge <trashId[,trashId2]> [--execute]', desc: '从回收站彻底删除（不可恢复，trashId 用 list trash 获取）' },
        { usage: 'export <sheet-id> [--output path] [--title t]', desc: '导出表格为 xlsx' },
      ],
      notes: [
        '认证与行云 SSO 互通，可复用行云登录态（先登行云则零登录成本）',
        'delete 默认 dry-run 预览，加 --execute 才移入回收站',
      ],
    })
  );
  return action ? 2 : 0;
}

const meta = {
  desc: 'JoySpace 云文档',
  core: ['list', 'search', 'view'],
  actions: {
    查询: ['list', 'view', 'search', 'export', 'star'],
    写操作: ['create', 'write', 'delete', 'purge', 'copy', 'move', 'template', 'upload'],
  },
};

module.exports = { run, meta };
