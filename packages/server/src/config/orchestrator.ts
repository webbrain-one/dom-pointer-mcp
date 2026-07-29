import logger from '../logger';
import { listAdapters } from './adapters/index';
import {
  selectAgents, selectScope, confirmSlash, confirmUninstall,
} from './prompts';
import { t } from './i18n';
import type {
  OperationResult, Scope, LaunchMode, ToolAdapter,
} from './types';
import { resolveDisplayName } from './types';
import { deployExtension } from './deploy-extension';

export interface RunOptions {
  mode: 'install' | 'uninstall';
  scope: Scope;
  port?: number; // install only
  withSlash?: boolean; // install only
  launchMode?: LaunchMode; // install only
}

export interface RunSummary {
  exitCode: 0 | 1;
}

function iconFor(status: OperationResult['status']): string {
  if (status === 'success') return '✅';
  if (status === 'degraded') return '⚠️';
  if (status === 'skipped') return '⏭';
  return '❌';
}

function printResult(adapter: ToolAdapter, label: string, r: OperationResult): void {
  const where = r.path ? ` (${r.path})` : '';
  logger.info(`  ${iconFor(r.status)} ${resolveDisplayName(adapter)} · ${label}: ${r.message}${where}`);
}

export async function executeForAgents(
  adapters: ToolAdapter[],
  opts: RunOptions,
): Promise<RunSummary> {
  const results: OperationResult[] = [];

  await adapters.reduce(async (previous, adapter) => {
    await previous;

    if (opts.mode === 'install') {
      const mcp = await adapter.registerMcp(opts.scope, opts.port ?? 7007, opts.launchMode);
      printResult(adapter, 'MCP server', mcp);
      results.push(mcp);

      if (adapter.installSkill) {
        const sk = await adapter.installSkill(opts.scope);
        printResult(adapter, 'Skill', sk);
        results.push(sk);
      }

      if (opts.withSlash && adapter.installCommand) {
        const cmd = await adapter.installCommand(opts.scope);
        printResult(adapter, 'Slash command', cmd);
        results.push(cmd);
      }
    } else {
      const mcp = await adapter.unregisterMcp(opts.scope);
      printResult(adapter, 'MCP server', mcp);
      results.push(mcp);

      if (adapter.uninstallSkill) {
        const sk = await adapter.uninstallSkill(opts.scope);
        printResult(adapter, 'Skill', sk);
        results.push(sk);
      }

      if (adapter.uninstallCommand) {
        const cmd = await adapter.uninstallCommand(opts.scope);
        printResult(adapter, 'Slash command', cmd);
        results.push(cmd);
      }
    }
  }, Promise.resolve());

  if (opts.mode === 'install') {
    const ext = deployExtension();
    logger.info('');
    if (ext.deployed) {
      logger.info(`🧩 Chrome 扩展已铺设：${ext.targetDir}`);
      logger.info('   请在浏览器里加载（一次即可）：');
      logger.info('   1. 打开 chrome://extensions');
      logger.info('   2. 右上角开启「开发者模式」');
      logger.info(`   3. 点「加载已解压的扩展程序」，选择目录：${ext.targetDir}`);
      logger.info('   更新方式：npm i -g @jd/iramcli@latest 后重新执行本 config，再在扩展页点「重新加载」。');
    } else {
      logger.info(`🧩 ${ext.message}`);
      logger.info('   如需浏览器能力，请手动加载扩展 dist 目录。');
    }
  }

  const exitCode: 0 | 1 = results.some((r) => r.status === 'failed') ? 1 : 0;
  return { exitCode };
}

export async function runInteractiveInstall(port: number): Promise<RunSummary> {
  const adapters = await selectAgents(listAdapters(), t('selectAgents') as string);
  const scope = await selectScope();
  // 内网分发：恒用本地已安装的 dom-pointer 二进制，不再询问 npx / global。
  const launchMode: LaunchMode = 'global';
  const withSlash = await confirmSlash();
  logger.info('');
  logger.info(`🔧 Installing for ${adapters.map(resolveDisplayName).join(', ')} (${scope} scope)...`);
  return executeForAgents(adapters, {
    mode: 'install', scope, port, withSlash, launchMode,
  });
}

export async function runInteractiveUninstall(): Promise<RunSummary> {
  const adapters = await selectAgents(listAdapters(), t('selectAgentsUninstall') as string);
  const ok = await confirmUninstall(adapters.map(resolveDisplayName));
  if (!ok) {
    logger.info('Cancelled.');
    return { exitCode: 0 };
  }
  logger.info('');
  logger.info(`🗑  Uninstalling from ${adapters.map(resolveDisplayName).join(', ')} (user scope)...`);
  const summary = await executeForAgents(adapters, { mode: 'uninstall', scope: 'user' });
  logger.info('');
  logger.info('💡 To remove project-scope installs, cd into the project and run:');
  logger.info('   dom-pointer config --uninstall <tool> --scope project');
  return summary;
}

export async function runNonInteractiveUninstall(
  toolId: string,
  scope: Scope,
): Promise<RunSummary> {
  const adapter = listAdapters().find((a) => a.toolId === toolId);
  if (!adapter) {
    logger.error(`❌ Unsupported tool: ${toolId}`);
    return { exitCode: 1 };
  }
  logger.info(`🗑  Uninstalling DOM Pointer MCP from ${resolveDisplayName(adapter)} (${scope} scope)...`);
  return executeForAgents([adapter], { mode: 'uninstall', scope });
}
