import { ConnectionStatus, PointerMessageType } from '@jd/iram-dom-pointer-shared/types';
import logger from './utils/logger';
import { ElementSenderService } from './services/element-sender-service';
import { CookieSyncService } from './services/cookie-sync-service';
import { ExtensionConfig } from './utils/config';
import ConfigStorageService from './services/config-storage-service';
import DebuggerService from './services/debugger-service';
import BrowserActionRunner from './services/browser-action-runner';
import NetworkCapture from './services/network-capture';

let elementSender: ElementSenderService;
let cookieSync: CookieSyncService;
let currentConfig: ExtensionConfig;

// MV3 心跳：Chrome 会在空闲时回收 service worker，连带销毁 WS。alarms 是官方的周期
// 唤醒机制——每次触发都唤醒 SW 并（重新）建连，让 server 始终能下发 BROWSER_CMD。
// 仅在浏览器自动化开启时创建 alarm；关闭时移除，让连接回到 idle 断开模式。
const KEEPALIVE_ALARM = 'dpm-keepalive';

function applyBrowserAutomationMode(enabled: boolean): void {
  if (enabled) {
    // 常驻保活：单发命令（navigate/click/screenshot/tabs 等无会话）也需要 WS 一直挂着，
    // 让 server 能随时下发 BROWSER_CMD；MV3 SW 被彻底回收时 alarm 会在下次唤醒后重连。
    chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
    elementSender.keepAlive(true);
    // 主动建连，让 server 记住扩展 socket，才能主动下发 BROWSER_CMD
    elementSender.connect(currentConfig.websocket.port).catch((err) => {
      logger.warn('initial ws connect failed:', err);
    });
  } else {
    chrome.alarms.clear(KEEPALIVE_ALARM).catch(() => { /* alarm 不存在时忽略 */ });
    elementSender.keepAlive(false);
  }
}

// Initialize when service worker starts
async function initialize() {
  currentConfig = await ConfigStorageService.load();

  // Create the service (no connection on startup)
  elementSender = new ElementSenderService();

  // Auto-sync jd cookies to iramcli via the MCP server (only when enabled).
  cookieSync = new CookieSyncService(() => ({
    enabled: currentConfig.cookieSync.enabled,
    cookiePath: currentConfig.cookieSync.cookiePath,
    port: currentConfig.websocket.port,
  }));
  cookieSync.sync();

  // 浏览器自动化装配
  const dbg = new DebuggerService();
  const netCapture = new NetworkCapture(dbg);
  const sessionTabs = new Set<number>();
  const runner = new BrowserActionRunner(dbg, { isSessionTab: (id) => sessionTabs.has(id) });
  runner.netCapture = netCapture;
  runner.pushEvent = (tabId, entry) => {
    elementSender.sendBrowserEvent(
      { tabId, kind: 'network', entry },
      currentConfig.websocket.port,
    ).catch((err) => logger.warn('sendBrowserEvent failed:', err));
  };

  elementSender.onBrowserCommand(async (cmd) => {
    const { port } = currentConfig.websocket;
    // Add to sessionTabs BEFORE run so withTab's `persistent` capture sees it
    // (attach's dbg.attach happens inside withTab; without pre-add, withTab
    // would auto-detach right after). If attach ultimately fails, remove it
    // again so subsequent single-shot commands don't hit "Debugger not attached".
    if (cmd?.action === 'attach' && typeof cmd.tabId === 'number') {
      sessionTabs.add(cmd.tabId);
    }
    const res = await runner.run(cmd);
    if (cmd?.action === 'attach' && typeof cmd.tabId === 'number' && !res.success) {
      sessionTabs.delete(cmd.tabId);
    }
    if (cmd?.action === 'detach' && typeof cmd.tabId === 'number') {
      sessionTabs.delete(cmd.tabId);
    }
    try {
      await elementSender.sendBrowserResult({ requestId: cmd?.requestId, ...res }, port);
    } catch (err) {
      logger.warn('sendBrowserResult failed:', err);
    }
  });

  dbg.onDetached((tabId) => {
    sessionTabs.delete(tabId);
  });

  // 按开关决定连接模式：开启浏览器自动化才常驻保活并主动建连，否则走 idle 断开。
  applyBrowserAutomationMode(currentConfig.browserAutomation.enabled);

  logger.info('🚀 DOM Pointer MCP background script loaded', {
    enabled: currentConfig.enabled,
    port: currentConfig.websocket.port,
    browserAutomation: currentConfig.browserAutomation.enabled,
  });
}

const ready = initialize();

// alarm 监听器注册在顶层，SW 每次重启都会重新登记；触发时再校验开关，避免关闭后残留
// alarm 仍触发建连（clear 通常已生效，此处是双保险）。
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== KEEPALIVE_ALARM) return;
  ready
    .then(() => {
      if (!currentConfig.browserAutomation.enabled) return undefined;
      return elementSender.connect(currentConfig.websocket.port);
    })
    .catch((err) => logger.warn('keepalive reconnect failed:', err));
});

// Listen for config changes
ConfigStorageService.onChange((newConfig: ExtensionConfig) => {
  logger.info('⚙️ Config changed:', newConfig);

  const prevBrowserAutomation = currentConfig.browserAutomation.enabled;

  // Simply update the config - ElementSenderService handles port changes automatically
  currentConfig = newConfig;

  if (newConfig.enabled) {
    logger.info('✅ Extension enabled');
  } else {
    logger.info('❌ Extension disabled');
  }

  // 浏览器自动化开关变化时切换连接模式（保活常驻 ↔ idle 断开）。
  if (newConfig.browserAutomation.enabled !== prevBrowserAutomation) {
    applyBrowserAutomationMode(newConfig.browserAutomation.enabled);
  }

  // Start/stop cookie sync to match the (possibly toggled) cookieSync.enabled flag.
  cookieSync?.sync();
});

// Listen for messages from content script
chrome.runtime.onMessage
  .addListener((request: any, sender: any, sendResponse: (response: any) => void) => {
    if (request.type === 'CAPTURE_VISIBLE_TAB_SCREENSHOT') {
      ready.then(() => {
        const windowId = sender.tab?.windowId;
        chrome.tabs.captureVisibleTab(
          windowId,
          { format: 'png' },
          (dataUrl) => {
            if (chrome.runtime.lastError || !dataUrl) {
              sendResponse({
                success: false,
                error: chrome.runtime.lastError?.message ?? 'Unable to capture visible tab',
              });
              return;
            }
            sendResponse({ success: true, dataUrl });
          },
        );
      }).catch((error) => {
        sendResponse({ success: false, error: (error as Error).message });
      });
      return true;
    }

    if (request.type === 'GET_AUTOMATION_STATUS') {
      ready.then(() => {
        sendResponse({
          enabled: currentConfig.browserAutomation.enabled,
          connected: elementSender.connected,
        });
      }).catch(() => sendResponse({ enabled: false, connected: false }));
      return true;
    }

    if (request.type === 'RECONNECT_AUTOMATION') {
      ready.then(async () => {
        if (currentConfig.browserAutomation.enabled) {
          elementSender.keepAlive(true);
          await elementSender.connect(currentConfig.websocket.port);
        }
        sendResponse({ connected: elementSender.connected });
      }).catch(() => sendResponse({ connected: false }));
      return true;
    }

    if (request.type === 'SELECTION_SENT' && request.data) {
      ready.then(() => elementSender.sendSelection(
        request.data,
        currentConfig.websocket.port,
        (status, error) => {
          switch (status) {
            case ConnectionStatus.CONNECTING:
              logger.info('🔄 Connecting to WebSocket...');
              break;
            case ConnectionStatus.CONNECTED:
              logger.info('✅ Connected');
              break;
            case ConnectionStatus.SENDING:
              logger.info('📤 Sending selection...');
              break;
            case ConnectionStatus.SENT:
              logger.info('✓ Selection sent successfully');
              break;
            case ConnectionStatus.ERROR:
              logger.error('❌ Failed:', error);
              break;
            default:
              break;
          }
        },
      )).then((ack) => {
        sendResponse({ success: true, data: ack });
      }).catch((error) => {
        logger.error('❌ Failed to send selection:', error);
        sendResponse({ success: false, error: (error as Error).message });
      });
      return true;
    }

    if (request.type === PointerMessageType.HISTORY_LIST_REQUEST) {
      ready.then(() => elementSender.listHistory(currentConfig.websocket.port))
        .then((data) => {
          sendResponse({ success: true, data });
        })
        .catch((error) => {
          logger.error('❌ Failed to list history:', error);
          sendResponse({ success: false, error: (error as Error).message });
        });
      return true;
    }

    if (request.type === PointerMessageType.HISTORY_GET_REQUEST && request.selectionId) {
      ready.then(() => elementSender.getHistorySelection(
        request.selectionId,
        currentConfig.websocket.port,
      ))
        .then((data) => {
          sendResponse({ success: true, data });
        })
        .catch((error) => {
          logger.error('❌ Failed to get history selection:', error);
          sendResponse({ success: false, error: (error as Error).message });
        });
      return true;
    }

    if (request.type === PointerMessageType.HISTORY_CLEAR_REQUEST) {
      ready.then(() => elementSender.clearHistory(
        request.selectionId,
        currentConfig.websocket.port,
      ))
        .then((data) => {
          sendResponse({ success: true, data });
        })
        .catch((error) => {
          logger.error('❌ Failed to clear history:', error);
          sendResponse({ success: false, error: (error as Error).message });
        });
      return true;
    }

    return true; // Keep message channel open for async response
  });
