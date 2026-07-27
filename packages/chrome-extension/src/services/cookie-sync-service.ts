import { SyncedCookie } from '@dom-pointer-mcp/shared/types';
import logger from '../utils/logger';
import { ElementSenderService } from './element-sender-service';

// Denoise gate only — NOT the security boundary. The server's syncDomains
// (read from ~/.jdtcli/config.json) is the authoritative whitelist. This list
// exists so onChanged for unrelated domains doesn't wake the worker / push.
// Keep in sync with jdtcli lib/config.js DEFAULT_SYNC_DOMAINS.
const SYNC_DOMAINS = [
  'mydb.jdfmgt.com',
  'xingyun.jd.com',
  'taishan.jd.com',
  'joyspace.jd.com',
  'es.tpaas.jd.com',
  'dongmonitor.jd.com',
];

const DEBOUNCE_MS = 1000;

function cookieAppliesToAnyTarget(cookieDomain: string): boolean {
  const bare = cookieDomain.replace(/^\./, '');
  return SYNC_DOMAINS.some(
    (target) => target === bare || target.endsWith(`.${bare}`),
  );
}

export class CookieSyncService {
  private sender: ElementSenderService;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  private getPort: () => number;

  constructor(getPort: () => number) {
    this.sender = new ElementSenderService();
    this.getPort = getPort;
  }

  // Register onChanged listener + push once at startup.
  public start(): void {
    chrome.cookies.onChanged.addListener((changeInfo) => {
      const domain = changeInfo.cookie?.domain;
      if (!domain || !cookieAppliesToAnyTarget(domain)) return; // first-layer denoise
      this.scheduleSync();
    });
    this.scheduleSync();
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
    const ack = await this.sender.syncCookies(cookies, this.getPort());
    if (ack.success) {
      logger.info(
        `🍪 Cookie sync ok: ${ack.syncedDomains.length ? ack.syncedDomains.join(', ') : 'no changes'}`,
      );
    } else {
      logger.warn(`Cookie sync rejected: ${ack.reason ?? 'unknown'}`);
    }
  }
}
