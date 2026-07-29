import { NetworkEntry } from '@jd/iram-dom-pointer-shared/types';
import DebuggerService from './debugger-service';

type DebuggerEventHandler = (source: any, method: string, params: any) => void;

export default class NetworkCapture {
  private listeners = new Map<number, DebuggerEventHandler>();

  constructor(private dbg: DebuggerService) {}

  async enable(tabId: number, onEntry: (e: NetworkEntry) => void): Promise<void> {
    await this.dbg.send(tabId, 'Network.enable');
    const handler = (source: any, method: string, params: any) => {
      if (source.tabId !== tabId) return;
      if (method === 'Network.requestWillBeSent') {
        onEntry({
          reqId: params.requestId,
          url: params.request.url,
          method: params.request.method,
          type: params.type,
          requestBody: params.request.postData,
          hasRequestBody: !!params.request.hasPostData,
          startedAt: Date.now(),
        });
      } else if (method === 'Network.responseReceived') {
        // 只上报本事件带来的字段，避免用空 url/method 覆盖 requestWillBeSent 记录的值，
        // 也不重发 startedAt，保留请求真正的起始时间
        onEntry({
          reqId: params.requestId,
          url: params.response.url,
          status: params.response.status,
          type: params.type,
          mimeType: params.response.mimeType,
        });
      } else if (method === 'Network.loadingFinished') {
        onEntry({ reqId: params.requestId, finishedAt: Date.now() });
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

  // 请求体：requestWillBeSent 未内联 postData（大 body）时经 CDP 补拉
  async getRequestBody(tabId: number, reqId: string): Promise<{ requestBody: string }> {
    const r = await this.dbg.send(tabId, 'Network.getRequestPostData', { requestId: reqId });
    return { requestBody: r?.postData ?? '' };
  }
}
