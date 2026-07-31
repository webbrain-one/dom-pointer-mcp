import { execFile } from 'node:child_process';
import logger from './logger';
import { getLang } from './config/i18n';

// 精准杀掉正在运行的 MCP server 进程（以 `dom-pointer start` 启动），
// 让 config 变更后重启的 server 能加载新版本。
// 只匹配 'dom-pointer start'，不会误伤正在执行 `dom-pointer config` 的当前进程。
export default function killRunningServers(): Promise<void> {
  const zh = getLang() === 'zh';
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      // Windows 无 pkill，跳过（用户手动重启）。
      resolve();
      return;
    }
    execFile('pkill', ['-f', 'dom-pointer start'], (error) => {
      // pkill 退出码：0=杀掉了进程，1=没有匹配进程，其它=出错。1 属正常（本就没在跑）。
      if (!error) {
        logger.info(zh ? '🔄 已停止运行中的 dom-pointer server，AI 工具会在下次调用时以新版本重启。' : '🔄 Stopped running dom-pointer server(s); your AI tool will relaunch the new version on next use.');
      }
      resolve();
    });
  });
}
