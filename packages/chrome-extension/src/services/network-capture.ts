import DebuggerService from './debugger-service';
import { NetworkEntry } from '@dom-pointer-mcp/shared/types';

export default class NetworkCapture {
  private listeners = new Map<number, (source: any, method: string, params: any) => void>();

  constructor(private dbg: DebuggerService) {}

  async enable(tabId: number, onEntry: (e: NetworkEntry) => void): Promise<void> {
    await this.dbg.send(tabId, 'Network.enable');
    const handler = (source: any, method: string, params: any) => {
      if (source.tabId !== tabId) return;
      if (method === 'Network.requestWillBeSent') {
        onEntry({ reqId: params.requestId, url: params.request.url, method: params.request.method,
          type: params.type, startedAt: Date.now() });
      } else if (method === 'Network.responseReceived') {
        onEntry({ reqId: params.requestId, url: params.response.url, method: '',
          status: params.response.status, type: params.type, mimeType: params.response.mimeType, startedAt: Date.now() });
      } else if (method === 'Network.loadingFinished') {
        onEntry({ reqId: params.requestId, url: '', method: '', startedAt: Date.now(), finishedAt: Date.now() });
      }
    };
    this.listeners.set(tabId, handler);
    chrome.debugger.onEvent.addListener(handler);
  }

  async disable(tabId: number): Promise<void> {
    const h = this.listeners.get(tabId);
    if (h) { chrome.debugger.onEvent.removeListener(h); this.listeners.delete(tabId); }
    if (this.dbg.isAttached(tabId)) await this.dbg.send(tabId, 'Network.disable').catch(() => {});
  }

  async getBody(tabId: number, reqId: string): Promise<{ body: string; base64: boolean }> {
    const r = await this.dbg.send(tabId, 'Network.getResponseBody', { requestId: reqId });
    return { body: r?.body ?? '', base64: !!r?.base64Encoded };
  }
}
