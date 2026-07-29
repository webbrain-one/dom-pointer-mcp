import { SyncedCookie } from '@jd/iram-dom-pointer-shared/types';
import logger from '../utils/logger';
import { ElementSenderService } from './element-sender-service';

// Denoise gate only — NOT the security boundary. The server's syncDomains
// (read from ~/.iramcli/config.json) is the authoritative whitelist. This list
// exists so onChanged for unrelated domains doesn't wake the worker / push.
// Keep in sync with iramcli lib/config.js DEFAULT_SYNC_DOMAINS.
const SYNC_DOMAINS = [
  'mydb.jdfmgt.com',
  'xingyun.jd.com',
  'taishan.jd.com',
  'joyspace.jd.com',
  'es.tpaas.jd.com',
  'dongmonitor.jd.com',
  'schedule.jd.com',
];

const DEBOUNCE_MS = 1000;

function cookieAppliesToAnyTarget(cookieDomain: string): boolean {
  const bare = cookieDomain.replace(/^\./, '');
  return SYNC_DOMAINS.some(
    (target) => target === bare || target.endsWith(`.${bare}`),
  );
}

interface CookieSyncSettings {
  enabled: boolean;
  cookiePath: string;
  port: number;
}

export class CookieSyncService {
  private sender: ElementSenderService;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  private getSettings: () => CookieSyncSettings;

  private listener: ((c: chrome.cookies.CookieChangeInfo) => void) | null = null;

  constructor(getSettings: () => CookieSyncSettings) {
    this.sender = new ElementSenderService();
    this.getSettings = getSettings;
  }

  // Called on startup and whenever config changes. Registers/unregisters the
  // onChanged listener based on the current enabled flag, and pushes once when
  // transitioning to enabled.
  public sync(): void {
    const { enabled } = this.getSettings();
    if (enabled) {
      this.enable();
    } else {
      this.disable();
    }
  }

  private enable(): void {
    if (!this.listener) {
      this.listener = (changeInfo) => {
        const domain = changeInfo.cookie?.domain;
        if (!domain || !cookieAppliesToAnyTarget(domain)) return; // first-layer denoise
        this.scheduleSync();
      };
      chrome.cookies.onChanged.addListener(this.listener);
    }
    this.scheduleSync(); // push once now
  }

  private disable(): void {
    if (this.listener) {
      chrome.cookies.onChanged.removeListener(this.listener);
      this.listener = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private scheduleSync(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.pushNow().catch((err) => {
        logger.warn('Cookie sync failed:', (err as Error).message);
      });
    }, DEBOUNCE_MS);
  }

  private async pushNow(): Promise<void> {
    const { enabled, cookiePath, port } = this.getSettings();
    if (!enabled) return; // guard against a queued push after disable
    const all = await chrome.cookies.getAll({});
    const cookies: SyncedCookie[] = all.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      httpOnly: c.httpOnly,
      secure: c.secure,
      expirationDate: c.expirationDate,
    }));
    if (cookies.length === 0) return;
    const ack = await this.sender.syncCookies(cookies, port, cookiePath);
    if (ack.success) {
      logger.info(
        `🍪 Cookie sync ok: ${ack.syncedDomains.length ? ack.syncedDomains.join(', ') : 'no changes'}`,
      );
    } else {
      logger.warn(`Cookie sync rejected: ${ack.reason ?? 'unknown'}`);
    }
  }
}
