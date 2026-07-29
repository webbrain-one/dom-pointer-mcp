import path from 'path';
import os from 'os';

// Fixed base directory for all shared runtime files (state + screenshots).
// Anchored to the user home directory rather than os.tmpdir() so every
// server process resolves the same path regardless of the TMPDIR env var,
// which can differ between processes and split reads from writes.
// 统一收纳到 iramcli 的配置根下：
// mac/Linux: ~/.iramcli/dom-pointer
// Windows:   C:\Users\<user>\.iramcli\dom-pointer
export const BASE_DIR = path.join(os.homedir(), '.iramcli', 'dom-pointer');
