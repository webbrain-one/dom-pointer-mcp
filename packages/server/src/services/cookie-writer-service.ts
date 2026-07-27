import fs from 'fs';
import os from 'os';
import path from 'path';
import { SyncedCookie, CookieSyncAck } from '@dom-pointer-mcp/shared/types';
import logger from '../logger';

// Writes jdtcli's ~/.jdtcli/cookies.json from cookies pushed by the browser extension.
// Domain matching mirrors jdtcli's CDP capture (lib/chrome-cdp.js): for each target
// domain (a jdtcli store key), collect every cookie whose domain applies to it —
// i.e. the target domain equals, or is a subdomain of, the cookie's domain.
// See docs/superpowers/specs/2026-07-28-扩展自动同步cookie-design.md

const JDTCLI_DIR = path.join(os.homedir(), '.jdtcli');
const CONFIG_PATH = path.join(JDTCLI_DIR, 'config.json');
const COOKIES_PATH = path.join(JDTCLI_DIR, 'cookies.json');

const DEFAULT_SYNC_DOMAINS = [
  'mydb.jdfmgt.com',
  'xingyun.jd.com',
  'taishan.jd.com',
  'joyspace.jd.com',
  'es.tpaas.jd.com',
  'dongmonitor.jd.com',
];

interface CookieStoreEntry {
  cookieHeader: string;
  capturedAt: number;
  cookies?: SyncedCookie[];
  [k: string]: unknown; // preserve extra fields like logbook's `erp`
}

type CookieStore = Record<string, CookieStoreEntry>;

export default class CookieWriterService {
  // A cookie whose domain is `cookieDomain` applies to `targetDomain` when the
  // target equals the cookie domain (ignoring a leading dot) or is a subdomain of it.
  private static cookieAppliesTo(targetDomain: string, cookieDomain: string): boolean {
    const bare = cookieDomain.replace(/^\./, '');
    return targetDomain === bare || targetDomain.endsWith(`.${bare}`);
  }

  private loadSyncDomains(): string[] {
    try {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      if (Array.isArray(raw?.syncDomains) && raw.syncDomains.length > 0) {
        return raw.syncDomains.filter((d: unknown) => typeof d === 'string');
      }
    } catch (_) {
      // missing/corrupt config → fall back to built-in defaults
    }
    return DEFAULT_SYNC_DOMAINS;
  }

  private loadStore(): CookieStore {
    try {
      return JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf8')) as CookieStore;
    } catch (_) {
      return {};
    }
  }

  private saveStore(store: CookieStore): void {
    fs.writeFileSync(COOKIES_PATH, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  }

  // Returns the ack payload; never throws (best-effort background sync).
  public sync(requestId: string, cookies: SyncedCookie[]): CookieSyncAck {
    const emptyAck = (success: boolean, reason?: string): CookieSyncAck => ({
      requestId,
      success,
      reason,
      syncedDomains: [],
      counts: {},
    });

    // Do not create ~/.jdtcli if jdtcli isn't installed.
    if (!fs.existsSync(JDTCLI_DIR)) {
      return emptyAck(false, 'jdtcli-not-installed');
    }

    if (!Array.isArray(cookies) || cookies.length === 0) {
      return emptyAck(true);
    }

    const syncDomains = this.loadSyncDomains();
    const store = this.loadStore();
    const syncedDomains: string[] = [];
    const counts: Record<string, number> = {};
    let changed = false;

    for (const target of syncDomains) {
      const applicable = cookies.filter(
        (c) => c.domain && CookieWriterService.cookieAppliesTo(target, c.domain),
      );
      if (applicable.length === 0) continue;

      const cookieHeader = applicable.map((c) => `${c.name}=${c.value}`).join('; ');
      const existing = store[target];

      // Idempotent: skip domains whose header is unchanged (don't touch capturedAt).
      if (existing && existing.cookieHeader === cookieHeader) continue;

      store[target] = {
        ...existing, // preserve extra fields (e.g. logbook `erp`)
        cookieHeader,
        capturedAt: Date.now(),
        cookies: applicable,
      };
      syncedDomains.push(target);
      counts[target] = applicable.length;
      changed = true;
    }

    if (changed) {
      try {
        this.saveStore(store);
      } catch (err) {
        logger.error('Failed to write jdtcli cookies.json:', (err as Error).message);
        return emptyAck(false, 'write-failed');
      }
    }

    // Log domain names + counts only — never cookie values.
    logger.info(`🍪 Cookie sync: ${syncedDomains.length ? syncedDomains.join(', ') : 'no changes'}`);
    return { requestId, success: true, syncedDomains, counts };
  }
}
