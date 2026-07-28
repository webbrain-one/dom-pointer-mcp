import logger from '../utils/logger';

const PROTOCOL = '1.3';

export default class DebuggerService {
  private attached = new Set<number>();

  private detachCbs: Array<(tabId: number) => void> = [];

  constructor() {
    chrome.debugger.onDetach.addListener((source, reason) => {
      const { tabId } = source;
      if (typeof tabId === 'number') {
        this.attached.delete(tabId);
        logger.info(`🔌 debugger detached from tab ${tabId}: ${reason}`);
        this.detachCbs.forEach((cb) => cb(tabId));
      }
    });
  }

  isAttached(tabId: number): boolean { return this.attached.has(tabId); }

  onDetached(cb: (tabId: number) => void): void { this.detachCbs.push(cb); }

  async attach(tabId: number): Promise<void> {
    if (this.attached.has(tabId)) return;
    await new Promise<void>((resolve, reject) => {
      chrome.debugger.attach({ tabId }, PROTOCOL, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        this.attached.add(tabId);
        resolve();
      });
    });
  }

  async detach(tabId: number): Promise<void> {
    if (!this.attached.has(tabId)) return;
    await new Promise<void>((resolve) => {
      chrome.debugger.detach({ tabId }, () => {
        if (chrome.runtime.lastError) {
          logger.info(`🔌 debugger detach from tab ${tabId} reported error: ${chrome.runtime.lastError.message}`);
        }
        this.attached.delete(tabId);
        resolve();
      });
    });
  }

  async send(tabId: number, method: string, params: object = {}): Promise<any> {
    return new Promise((resolve, reject) => {
      chrome.debugger.sendCommand({ tabId }, method, params, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(result);
      });
    });
  }
}
