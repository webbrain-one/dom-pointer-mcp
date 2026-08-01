import { LogLevel } from '@jd/iram-dom-pointer-shared/logger';
import { Locale } from '../i18n/types';

export type ModifierKey = 'Alt' | 'Ctrl' | 'Meta';
export type { Locale } from '../i18n/types';

export interface ExtensionConfig {
  enabled: boolean;
  locale: Locale;
  websocket: {
    port: number;
  };
  logger: {
    enabled: boolean;
    level: LogLevel;
  };
  behavior: {
    clearAfterSend: boolean;
    captureScreenshot: boolean;
    showHistoryDrawer: boolean;
  };
  trigger: {
    modifierKey: ModifierKey;
  };
  cookieSync: {
    enabled: boolean;
    // Absolute path the server writes cookies to. Empty = server default (~/.iramcli/cookies.json).
    cookiePath: string;
  };
  // 浏览器自动化保活开关。开启后使用 chrome.alarms + WS keep-alive 常驻连接，
  // 让 server 能随时下发 BROWSER_CMD；关闭（默认）时走原来的 10s idle 断开机制。
  browserAutomation: {
    enabled: boolean;
  };
}

const config: ExtensionConfig = {
  enabled: true,
  locale: 'zh',
  websocket: {
    port: 17007,
  },
  logger: {
    enabled: IS_DEV,
    level: LogLevel.DEBUG,
  },
  behavior: {
    clearAfterSend: true,
    captureScreenshot: false,
    showHistoryDrawer: false,
  },
  trigger: {
    modifierKey: 'Alt',
  },
  cookieSync: {
    enabled: false,
    cookiePath: '',
  },
  browserAutomation: {
    enabled: false,
  },
};

export default config;
