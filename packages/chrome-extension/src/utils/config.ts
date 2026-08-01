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
  // 浏览器自动化保活：默认常开（chrome.alarms + WS keep-alive 常驻连接），
  // 让 server 能随时下发 BROWSER_CMD。字段保留以便将来需要时可再加回开关。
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
    enabled: true,
    cookiePath: '',
  },
  browserAutomation: {
    enabled: true,
  },
};

export default config;
