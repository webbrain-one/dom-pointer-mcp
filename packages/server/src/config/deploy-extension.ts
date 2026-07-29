import fs from 'fs';
import path from 'path';
import os from 'os';

// 扩展铺设目标：统一收纳到 iramcli 配置根下。
export const EXTENSION_TARGET_DIR = path.join(os.homedir(), '.iramcli', 'extension');

/**
 * 定位随 server 包一起分发的扩展 dist 目录。
 * 运行时入口是打包后的 dist/cli.cjs，扩展位于包根的 extension/（dist 的同级）。
 * 用入口脚本路径（process.argv[1]）推导，避免依赖 import.meta（jest CJS 编译不支持）。
 * @author zgx
 */
export function resolveBundledExtensionDir(): string | null {
  const entry = process.argv[1] || process.cwd();
  const entryDir = path.dirname(entry);
  const candidates = [
    path.resolve(entryDir, '../extension'), // dist/cli.cjs → 包根/extension
    path.resolve(entryDir, '../../extension'),
    path.resolve(process.cwd(), 'extension'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'manifest.json'))) ?? null;
}

export interface DeployExtensionResult {
  deployed: boolean;
  targetDir: string;
  sourceDir: string | null;
  message: string;
}

/**
 * 把内置扩展 dist 拷贝到 ~/.iramcli/extension，供用户在 Chrome 里 Load unpacked。
 * @author zgx
 */
export function deployExtension(): DeployExtensionResult {
  const sourceDir = resolveBundledExtensionDir();
  if (!sourceDir) {
    return {
      deployed: false,
      targetDir: EXTENSION_TARGET_DIR,
      sourceDir: null,
      message: '未找到随包分发的扩展 dist（跳过铺设）。',
    };
  }
  fs.rmSync(EXTENSION_TARGET_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(EXTENSION_TARGET_DIR), { recursive: true });
  fs.cpSync(sourceDir, EXTENSION_TARGET_DIR, { recursive: true });
  return {
    deployed: true,
    targetDir: EXTENSION_TARGET_DIR,
    sourceDir,
    message: `扩展已铺设到 ${EXTENSION_TARGET_DIR}`,
  };
}
