import fs from 'fs';
import path from 'path';
import os from 'os';

const IRAMCLI_DIR = path.join(os.homedir(), '.iramcli');
const LEGACY_DIR = path.join(IRAMCLI_DIR, 'dom-pointer');

// 数据根：~/.iramcli/pointed（存 shared-state.json、screenshots、daemon.log）。
// 一次性迁移：旧版目录 ~/.iramcli/dom-pointer 存在而新目录尚未建立时整体搬过来，
// 保住老用户的历史选区（best-effort，失败则回退用旧目录，绝不丢数据）。
function resolveBaseDir(): string {
  const target = path.join(IRAMCLI_DIR, 'pointed');
  try {
    if (!fs.existsSync(target) && fs.existsSync(LEGACY_DIR)) {
      fs.renameSync(LEGACY_DIR, target);
    }
  } catch (_) {
    if (fs.existsSync(LEGACY_DIR)) return LEGACY_DIR;
  }
  return target;
}

export const BASE_DIR = resolveBaseDir();
