import { NetworkEntry } from '@jd/iram-dom-pointer-shared/types';

export const MAX_NETWORK_ENTRIES = 500;

interface Session { tabId: number; attachedAt: number }

export default class BrowserSessionService {
  private session: Session | null = null;

  private entries: NetworkEntry[] = [];

  startSession(tabId: number): void {
    this.session = { tabId, attachedAt: Date.now() };
    this.entries = [];
  }

  endSession(): void {
    this.session = null;
    this.entries = [];
  }

  getSession(): Session | null { return this.session; }

  recordNetwork(_tabId: number, entry: NetworkEntry): void {
    // 同 reqId 更新（responseReceived/loadingFinished 补字段），否则追加
    const idx = this.entries.findIndex((e) => e.reqId === entry.reqId);
    if (idx >= 0) { this.entries[idx] = { ...this.entries[idx], ...entry }; return; }
    this.entries.push(entry);
    if (this.entries.length > MAX_NETWORK_ENTRIES) this.entries.shift();
  }

  queryNetwork(opts: { filter?: string; type?: string; limit?: number } = {}): NetworkEntry[] {
    let out = this.entries;
    if (opts.filter) out = out.filter((e) => (e.url || '').includes(opts.filter!));
    if (opts.type) out = out.filter((e) => (e.type || '').toLowerCase() === opts.type!.toLowerCase());
    if (opts.limit && opts.limit > 0) out = out.slice(-opts.limit);
    return [...out];
  }

  getEntry(reqId: string): NetworkEntry | undefined {
    return this.entries.find((e) => e.reqId === reqId);
  }
}
