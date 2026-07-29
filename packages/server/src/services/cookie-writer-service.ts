import fs from 'fs';
import os from 'os';
import path from 'path';
import { SyncedCookie, CookieSyncAck, CookieConfigResponse } from '@jd/iram-dom-pointer-shared/types';
import logger from '../logger';

// Writes iramcli's ~/.iramcli/cookies.json from cookies pushed by the browser extension.
// Domain matching mirrors iramcli's CDP capture (lib/chrome-cdp.js): for each target
// domain (a iramcli store key), collect every cookie whose domain applies to it —
// i.e. the target domain equals, or is a subdomain of, the cookie's domain.
// See docs/superpowers/specs/2026-07-28-扩展自动同步cookie-design.md

const IRAMCLI_DIR = path.join(os.homedir(), '.iramcli');
const CONFIG_PATH = path.join(IRAMCLI_DIR, 'config.json');
const DEFAULT_COOKIES_PATH = path.join(IRAMCLI_DIR, 'cookies.json');

const DEFAULT_SYNC_DOMAINS = [
  'mydb.jdfmgt.com',
  'xingyun.jd.com',
  'taishan.jd.com',
  'joyspace.jd.com',
  'es.tpaas.jd.com',
  'dongmonitor.jd.com',
  'schedule.jd.com',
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

  private loadStore(cookiesPath: string): CookieStore {
    try {
      return JSON.parse(fs.readFileSync(cookiesPath, 'utf8')) as CookieStore;
    } catch (_) {
      return {};
    }
  }

  private saveStore(cookiesPath: string, store: CookieStore): void {
    fs.writeFileSync(cookiesPath, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  }

  // Config for the extension's cookie-sync options page.
  public getConfigInfo(): Omit<CookieConfigResponse, 'requestId'> {
    return {
      defaultCookiePath: DEFAULT_COOKIES_PATH,
      syncDomains: this.loadSyncDomains(),
      iramcliInstalled: fs.existsSync(IRAMCLI_DIR),
    };
  }

  // Returns the ack payload; never throws (best-effort background sync).
  // cookiePath: absolute target path; empty/omitted → default ~/.iramcli/cookies.json.
  public sync(requestId: string, cookies: SyncedCookie[], cookiePath?: string): CookieSyncAck {
    const emptyAck = (success: boolean, reason?: string): CookieSyncAck => ({
      requestId,
      success,
      reason,
      syncedDomains: [],
      counts: {},
    });

    const targetPath = cookiePath && cookiePath.trim() ? cookiePath.trim() : DEFAULT_COOKIES_PATH;

    // Guard the default (~/.iramcli): don't create it if iramcli isn't installed.
    // For a custom path, ensure its parent dir exists.
    if (targetPath === DEFAULT_COOKIES_PATH) {
      if (!fs.existsSync(IRAMCLI_DIR)) {
        return emptyAck(false, 'iramcli-not-installed');
      }
    } else {
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        try {
          fs.mkdirSync(dir, { recursive: true });
        } catch (err) {
          logger.error('Failed to create cookie dir:', (err as Error).message);
          return emptyAck(false, 'mkdir-failed');
        }
      }
    }

    if (!Array.isArray(cookies) || cookies.length === 0) {
      return emptyAck(true);
    }

    const syncDomains = this.loadSyncDomains();
    const store = this.loadStore(targetPath);
    const syncedDomains: string[] = [];
    const counts: Record<string, number> = {};
    let changed = false;

    syncDomains.forEach((target) => {
      const applicable = cookies.filter(
        (c) => c.domain && CookieWriterService.cookieAppliesTo(target, c.domain),
      );
      if (applicable.length === 0) return;

      const cookieHeader = applicable.map((c) => `${c.name}=${c.value}`).join('; ');
      const existing = store[target];

      // Idempotent: skip domains whose header is unchanged (don't touch capturedAt).
      if (existing && existing.cookieHeader === cookieHeader) return;

      store[target] = {
        ...existing, // preserve extra fields (e.g. logbook `erp`)
        cookieHeader,
        capturedAt: Date.now(),
        cookies: applicable,
      };
      syncedDomains.push(target);
      counts[target] = applicable.length;
      changed = true;
    });

    if (changed) {
      try {
        this.saveStore(targetPath, store);
      } catch (err) {
        logger.error('Failed to write cookies file:', (err as Error).message);
        return emptyAck(false, 'write-failed');
      }
    }

    // Log domain names + counts only — never cookie values.
    logger.info(`🍪 Cookie sync: ${syncedDomains.length ? syncedDomains.join(', ') : 'no changes'}`);
    return {
      requestId, success: true, syncedDomains, counts,
    };
  }
}
