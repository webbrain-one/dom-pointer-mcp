import BrowserSessionService, { MAX_NETWORK_ENTRIES } from '../../services/browser-session-service';

function entry(reqId: string, over: Partial<any> = {}) {
  return {
    reqId, url: `https://x/${reqId}`, method: 'GET', type: 'XHR', startedAt: 1, ...over,
  };
}

describe('BrowserSessionService', () => {
  let s: BrowserSessionService;
  beforeEach(() => { s = new BrowserSessionService(); });

  it('start/get/end session', () => {
    expect(s.getSession()).toBeNull();
    s.startSession(42);
    expect(s.getSession()?.tabId).toBe(42);
    s.endSession();
    expect(s.getSession()).toBeNull();
  });

  it('endSession 清空网络缓冲', () => {
    s.startSession(1); s.recordNetwork(1, entry('a'));
    s.endSession();
    expect(s.queryNetwork()).toEqual([]);
  });

  it('环形缓冲上限滚动', () => {
    s.startSession(1);
    for (let i = 0; i < MAX_NETWORK_ENTRIES + 10; i += 1) s.recordNetwork(1, entry(`r${i}`));
    const all = s.queryNetwork({ limit: 9999 });
    expect(all.length).toBe(MAX_NETWORK_ENTRIES);
    expect(all[0].reqId).toBe('r10'); // 最旧 r0..r9 被丢
  });

  it('按 filter/type/limit 查询 + getEntry', () => {
    s.startSession(1);
    s.recordNetwork(1, entry('a', { url: 'https://api.jd.com/x', type: 'XHR' }));
    s.recordNetwork(1, entry('b', { url: 'https://img.jd.com/y.png', type: 'Image' }));
    expect(s.queryNetwork({ filter: 'api.jd' }).map((e) => e.reqId)).toEqual(['a']);
    expect(s.queryNetwork({ type: 'Image' }).map((e) => e.reqId)).toEqual(['b']);
    expect(s.queryNetwork({ limit: 1 }).length).toBe(1);
    expect(s.getEntry('b')?.url).toContain('img.jd');
  });
});
