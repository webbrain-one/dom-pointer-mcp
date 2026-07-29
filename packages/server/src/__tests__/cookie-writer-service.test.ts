import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('../logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));

// Point ~/.iramcli at a temp dir BEFORE the service module resolves its paths.
const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'iramcli-test-'));
jest.spyOn(os, 'homedir').mockReturnValue(TMP_HOME);

// eslint-disable-next-line import/first, @typescript-eslint/no-var-requires
const CookieWriterService = require('../services/cookie-writer-service').default;

const IRAMCLI_DIR = path.join(TMP_HOME, '.iramcli');
const CONFIG_PATH = path.join(IRAMCLI_DIR, 'config.json');
const COOKIES_PATH = path.join(IRAMCLI_DIR, 'cookies.json');

function cookie(name: string, value: string, domain: string) {
  return {
    name, value, domain, path: '/', httpOnly: true, secure: true,
  };
}

function readStore(): Record<string, any> {
  return JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf8'));
}

describe('CookieWriterService', () => {
  let svc: any;

  beforeEach(() => {
    fs.rmSync(IRAMCLI_DIR, { recursive: true, force: true });
    svc = new CookieWriterService();
  });

  it('no-ops when ~/.iramcli does not exist (does not create it)', () => {
    const ack = svc.sync('r1', [cookie('a', '1', '.jd.com')]);
    expect(ack.success).toBe(false);
    expect(ack.reason).toBe('iramcli-not-installed');
    expect(fs.existsSync(IRAMCLI_DIR)).toBe(false);
  });

  it('collects parent-domain cookies for a target (CDP-style matching)', () => {
    fs.mkdirSync(IRAMCLI_DIR, { recursive: true });
    // No config → built-in default syncDomains (includes xingyun.jd.com).
    const ack = svc.sync('r2', [
      cookie('sso', 'TOKEN', '.jd.com'), // parent domain → applies to xingyun.jd.com
      cookie('junk', 'x', 'ads.example.com'), // unrelated → dropped
    ]);
    expect(ack.success).toBe(true);
    expect(ack.syncedDomains).toContain('xingyun.jd.com');
    const store = readStore();
    expect(store['xingyun.jd.com'].cookieHeader).toBe('sso=TOKEN');
    // unrelated domain never written
    expect(Object.keys(store)).not.toContain('ads.example.com');
  });

  it('respects syncDomains whitelist from config', () => {
    fs.mkdirSync(IRAMCLI_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ syncDomains: ['mydb.jdfmgt.com'] }));
    const ack = svc.sync('r3', [
      cookie('rememberMe', 'RM', 'mydb.jdfmgt.com'),
      cookie('sso', 'T', '.jd.com'), // not in whitelist now
    ]);
    expect(ack.syncedDomains).toEqual(['mydb.jdfmgt.com']);
    expect(Object.keys(readStore())).toEqual(['mydb.jdfmgt.com']);
  });

  it('is idempotent: unchanged header does not bump capturedAt', () => {
    fs.mkdirSync(IRAMCLI_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ syncDomains: ['xingyun.jd.com'] }));
    svc.sync('r4', [cookie('sso', 'TOKEN', '.jd.com')]);
    const first = readStore()['xingyun.jd.com'].capturedAt;
    const ack2 = svc.sync('r5', [cookie('sso', 'TOKEN', '.jd.com')]);
    expect(ack2.syncedDomains).toEqual([]); // skipped
    expect(readStore()['xingyun.jd.com'].capturedAt).toBe(first);
  });

  it('preserves extra entry fields like logbook erp on merge', () => {
    fs.mkdirSync(IRAMCLI_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ syncDomains: ['dongmonitor.jd.com'] }));
    fs.writeFileSync(COOKIES_PATH, JSON.stringify({
      'dongmonitor.jd.com': { cookieHeader: 'old=1', capturedAt: 1, erp: 'zhangsan' },
    }));
    svc.sync('r6', [cookie('sid', 'NEW', 'dongmonitor.jd.com')]);
    const entry = readStore()['dongmonitor.jd.com'];
    expect(entry.cookieHeader).toBe('sid=NEW');
    expect(entry.erp).toBe('zhangsan'); // preserved
  });

  it('does not clobber unrelated domains already in the store', () => {
    fs.mkdirSync(IRAMCLI_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ syncDomains: ['xingyun.jd.com'] }));
    fs.writeFileSync(COOKIES_PATH, JSON.stringify({
      'mydb.jdfmgt.com': { cookieHeader: 'rememberMe=keep', capturedAt: 1 },
    }));
    svc.sync('r7', [cookie('sso', 'T', '.jd.com')]);
    const store = readStore();
    expect(store['mydb.jdfmgt.com'].cookieHeader).toBe('rememberMe=keep');
    expect(store['xingyun.jd.com'].cookieHeader).toBe('sso=T');
  });

  it('writes to a custom path and creates its parent dir', () => {
    fs.mkdirSync(IRAMCLI_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ syncDomains: ['xingyun.jd.com'] }));
    const customDir = path.join(TMP_HOME, 'custom', 'nested');
    const customPath = path.join(customDir, 'ck.json');
    const ack = svc.sync('r8', [cookie('sso', 'T', '.jd.com')], customPath);
    expect(ack.success).toBe(true);
    expect(fs.existsSync(customPath)).toBe(true);
    const store = JSON.parse(fs.readFileSync(customPath, 'utf8'));
    expect(store['xingyun.jd.com'].cookieHeader).toBe('sso=T');
    // default cookies.json untouched
    expect(fs.existsSync(COOKIES_PATH)).toBe(false);
  });

  it('custom path works even when ~/.iramcli is absent', () => {
    // no IRAMCLI_DIR created
    const customPath = path.join(TMP_HOME, 'elsewhere', 'ck.json');
    const ack = svc.sync('r9', [cookie('sso', 'T', '.jd.com')], customPath);
    expect(ack.success).toBe(true);
    expect(fs.existsSync(customPath)).toBe(true);
  });

  describe('getConfigInfo', () => {
    it('reports default path, live syncDomains, and iramcli presence', () => {
      fs.mkdirSync(IRAMCLI_DIR, { recursive: true });
      fs.writeFileSync(CONFIG_PATH, JSON.stringify({ syncDomains: ['a.jd.com', 'b.jd.com'] }));
      const info = svc.getConfigInfo();
      expect(info.defaultCookiePath).toBe(COOKIES_PATH);
      expect(info.syncDomains).toEqual(['a.jd.com', 'b.jd.com']);
      expect(info.iramcliInstalled).toBe(true);
    });

    it('falls back to built-in domains and reports iramcli missing', () => {
      // no IRAMCLI_DIR
      const info = svc.getConfigInfo();
      expect(info.iramcliInstalled).toBe(false);
      expect(info.syncDomains).toContain('xingyun.jd.com');
    });
  });
});
