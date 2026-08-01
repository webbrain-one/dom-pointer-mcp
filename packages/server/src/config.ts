import fs from 'fs';
import os from 'os';
import path from 'path';

// 端口单一真源：~/.iramcli/config.json 的 websocketPort（与 iramcli
// browser-bridge、扩展默认值保持一致）。读不到则回退到 DEFAULT_PORT。
export const DEFAULT_PORT = 17007;

const IRAMCLI_CONFIG_PATH = path.join(os.homedir(), '.iramcli', 'config.json');

function readConfiguredPort(): number {
  try {
    const raw = JSON.parse(fs.readFileSync(IRAMCLI_CONFIG_PATH, 'utf8'));
    const port = Number(raw?.websocketPort);
    if (Number.isInteger(port) && port > 0 && port < 65536) return port;
  } catch (_) {
    // missing/corrupt config → fall back to default
  }
  return DEFAULT_PORT;
}

export interface DaemonConfig {
  websocket: {
    port: number;
  };
}

export const config: DaemonConfig = {
  websocket: {
    port: readConfiguredPort(),
  },
};
