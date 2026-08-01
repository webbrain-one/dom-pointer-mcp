'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { SKILL_NAME, buildSkillFile } = require('./skill-content');

const HOME = os.homedir();
const MCP_NAME = 'dom-pointer';
const EXTENSION_TARGET = path.join(HOME, '.iramcli', 'extension');

// 定位随包分发的扩展 dist：兼容 vendor 打平（发布）与 monorepo dev 两种布局。
function resolveBundledExtensionDir() {
  const candidates = [
    path.resolve(__dirname, '../../../dom-pointer/extension'),
    path.resolve(__dirname, '../../../server/extension'),
  ];
  return candidates.find((d) => fs.existsSync(path.join(d, 'manifest.json'))) || null;
}

// 把内置扩展 dist 拷到 ~/.iramcli/extension，供用户在 Chrome 里 Load unpacked。
function deployExtension() {
  const src = resolveBundledExtensionDir();
  if (!src) return { deployed: false, target: EXTENSION_TARGET };
  fs.rmSync(EXTENSION_TARGET, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(EXTENSION_TARGET), { recursive: true });
  fs.cpSync(src, EXTENSION_TARGET, { recursive: true });
  return { deployed: true, target: EXTENSION_TARGET };
}

// 各 agent 的 user-scope skill 目录（写 <dir>/pointed/SKILL.md）与旧 MCP 配置位置。
// mcpJson: 需从 mcpServers 里删除 dom-pointer 条目的 JSON 配置文件；
// mcpCli: 用命令行卸载 MCP（claude）；skillSupported=false 的 agent 仅提示手动。
const AGENTS = [
  { id: 'claude', name: 'Claude Code', skillDir: path.join(HOME, '.claude', 'skills'), mcpCli: 'claude mcp remove dom-pointer -s user' },
  { id: 'cursor', name: 'Cursor', skillDir: path.join(HOME, '.cursor', 'skills'), mcpJson: path.join(HOME, '.cursor', 'mcp.json') },
  { id: 'windsurf', name: 'Windsurf', skillDir: path.join(HOME, '.codeium', 'windsurf', 'skills'), mcpJson: path.join(HOME, '.codeium', 'windsurf', 'mcp_config.json') },
  { id: 'opencode', name: 'opencode', skillDir: path.join(HOME, '.config', 'opencode', 'skills'), mcpJson: path.join(HOME, '.config', 'opencode', 'opencode.json') },
  { id: 'codex', name: 'Codex', skillDir: path.join(HOME, '.codex', 'skills'), skillSupported: false },
  { id: 'joycode', name: 'JoyCode', skillDir: path.join(HOME, '.joycode', 'skills'), mcpJson: path.join(HOME, '.joycode', 'mcp.json') },
  { id: 'generic', name: '通用(~/.agents)', skillDir: path.join(HOME, '.agents', 'skills') },
];

function writeSkill(skillDir) {
  const file = path.join(skillDir, SKILL_NAME, 'SKILL.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buildSkillFile());
  return file;
}

function removeMcpFromJson(jsonPath) {
  if (!fs.existsSync(jsonPath)) return false;
  try {
    const obj = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const servers = obj.mcpServers || obj.mcp;
    if (servers && servers[MCP_NAME]) {
      delete servers[MCP_NAME];
      fs.writeFileSync(jsonPath, `${JSON.stringify(obj, null, 2)}\n`);
      return true;
    }
  } catch (_) { /* corrupt/无 mcp 段，忽略 */ }
  return false;
}

function cleanupMcp(agent) {
  if (agent.mcpCli) {
    try { execSync(agent.mcpCli, { stdio: 'pipe' }); return true; } catch (_) { return false; }
  }
  if (agent.mcpJson) return removeMcpFromJson(agent.mcpJson);
  return false;
}

function runInstall(asJson) {
  const ext = deployExtension();
  const results = AGENTS.map((agent) => {
    const r = { agent: agent.id, name: agent.name };
    if (agent.skillSupported === false) {
      r.skill = 'manual';
      r.hint = `${agent.name} 无 skill 机制，需手动触发：让 AI 执行 iramcli pointed get`;
    } else {
      try { r.skill = writeSkill(agent.skillDir); } catch (e) { r.skill = 'failed'; r.error = e.message; }
    }
    r.mcpCleaned = cleanupMcp(agent);
    return r;
  });

  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: true, extension: ext, results })}\n`);
    return 0;
  }
  if (ext.deployed) {
    process.stdout.write(`Chrome 扩展已铺设到 ${ext.target}（在 chrome://extensions 加载已解压的扩展程序）\n`);
  }
  process.stdout.write('已为各 agent 铺设 /pointed skill 并清理旧 dom-pointer MCP 配置：\n');
  results.forEach((r) => {
    const skillMsg = r.skill === 'manual' ? '需手动触发' : (r.skill === 'failed' ? `失败(${r.error})` : '已铺 skill');
    const mcpMsg = r.mcpCleaned ? '，已清旧 MCP' : '';
    process.stdout.write(`  ${r.name}: ${skillMsg}${mcpMsg}\n`);
    if (r.hint) process.stdout.write(`    ${r.hint}\n`);
  });
  process.stdout.write('\n提示：装完重启对应 AI 工具即可用 /pointed。\n');
  return 0;
}

module.exports = { runInstall };
