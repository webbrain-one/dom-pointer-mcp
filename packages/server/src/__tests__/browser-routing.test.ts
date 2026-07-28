import { handleBrowserMessage } from '../message-handler';
import BrowserSessionService from '../services/browser-session-service';

function makeCtx() {
  const replied: any[] = []; const toExt: any[] = [];
  const ctx: any = {
    replied,
    toExt,
    markedCount: 0,
    replyToSender: (t: string, d: any) => replied.push({ t, d }),
    sendToExtension: (t: string, d: any) => { toExt.push({ t, d }); return true; },
    markExtension: () => { ctx.markedCount += 1; },
  };
  return ctx;
}

describe('handleBrowserMessage', () => {
  it('status/network/attach/detach 在本地处理，不发扩展', async () => {
    const session = new BrowserSessionService();
    const ctx = makeCtx();
    await handleBrowserMessage(
      'browser-cmd',
      { requestId: 'r1', action: 'status' },
      ctx,
      { session, pending: new Map(), ws: null },
    );
    expect(ctx.replied[0].d).toMatchObject({ requestId: 'r1', success: true });
    expect(ctx.toExt).toHaveLength(0);
  });

  it('attach 起会话；navigate 转发扩展并登记 pending', async () => {
    const session = new BrowserSessionService();
    const pending = new Map<string, any>();
    const ctx = makeCtx();
    await handleBrowserMessage(
      'browser-cmd',
      { requestId: 'a1', action: 'attach', tabId: 7 },
      ctx,
      { session, pending, ws: null },
    );
    expect(session.getSession()?.tabId).toBe(7);

    await handleBrowserMessage(
      'browser-cmd',
      {
        requestId: 'n1', action: 'navigate', tabId: 7, args: { url: 'https://x' },
      },
      ctx,
      { session, pending, ws: null },
    );
    expect(ctx.toExt.find((m: any) => m.d.requestId === 'n1')).toBeTruthy();
    expect(pending.has('n1')).toBe(true);
  });

  it('browser-result 按 requestId 回原发起方并出队 pending', async () => {
    const pending = new Map<string, any>();
    const replies: any[] = [];
    pending.set('n1', (_t: string, d: any) => replies.push(d));
    const ctx = makeCtx();
    await handleBrowserMessage(
      'browser-result',
      { requestId: 'n1', success: true, result: { ok: 1 } },
      ctx,
      { session: new BrowserSessionService(), pending, ws: null },
    );
    expect(replies[0]).toMatchObject({ requestId: 'n1', success: true });
    expect(pending.has('n1')).toBe(false);
  });

  it('browser-event 累加进网络缓冲', async () => {
    const session = new BrowserSessionService(); session.startSession(7);
    const ctx = makeCtx();
    await handleBrowserMessage(
      'browser-event',
      {
        tabId: 7,
        kind: 'network',
        entry: {
          reqId: 'e1', url: 'https://x', method: 'GET', startedAt: 1,
        },
      },
      ctx,
      { session, pending: new Map(), ws: null },
    );
    expect(session.queryNetwork().map((e) => e.reqId)).toEqual(['e1']);
  });

  it('转发命令但无扩展连接 → 立即失败', async () => {
    const ctx = { ...makeCtx(), sendToExtension: () => false };
    await handleBrowserMessage(
      'browser-cmd',
      { requestId: 'x', action: 'click', args: {} },
      ctx,
      { session: new BrowserSessionService(), pending: new Map(), ws: null },
    );
    expect(ctx.replied[0].d).toMatchObject({ success: false, error: 'extension-not-connected' });
  });

  it('非 browser-cmd 消息（如 cookie-sync）即视为扩展来源，标记 socket', async () => {
    const ctx = makeCtx();
    await handleBrowserMessage(
      'cookie-sync',
      { requestId: 'cs1', cookies: [] },
      ctx,
      { session: new BrowserSessionService(), pending: new Map(), ws: null },
    );
    expect(ctx.markedCount).toBe(1);
  });

  it('browser-cmd 不会标记扩展 socket', async () => {
    const ctx = makeCtx();
    await handleBrowserMessage(
      'browser-cmd',
      { requestId: 'r1', action: 'status' },
      ctx,
      { session: new BrowserSessionService(), pending: new Map(), ws: null },
    );
    expect(ctx.markedCount).toBe(0);
  });
});
