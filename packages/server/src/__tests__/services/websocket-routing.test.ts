import type { Server as HttpServer } from 'http';
import WebSocketService from '../../services/websocket-service';

// 用假 socket 验证路由逻辑（不起真 WSS/HTTP）
const dummyHttp = {} as HttpServer;

function fakeSocket() {
  const sent: any[] = [];
  return {
    sent, send: (s: string) => sent.push(JSON.parse(s)), on: () => {}, readyState: 1,
  };
}

describe('WebSocketService routing', () => {
  it('sendToExtension 发给已标记的扩展连接，未标记时返回 false', () => {
    const svc: any = new WebSocketService(dummyHttp);
    const ext = fakeSocket();
    // 未标记时
    expect(svc.sendToExtension('browser-cmd', { requestId: 'r1' })).toBe(false);
    // 标记后
    svc.markExtensionSocket(ext);
    expect(svc.sendToExtension('browser-cmd', { requestId: 'r1' })).toBe(true);
    expect(ext.sent[0]).toMatchObject({ type: 'browser-cmd', data: { requestId: 'r1' } });
  });

  it('扩展断开后 sendToExtension 归 false', () => {
    const svc: any = new WebSocketService(dummyHttp);
    const ext = fakeSocket();
    svc.markExtensionSocket(ext);
    svc.clearExtensionSocket(ext);
    expect(svc.sendToExtension('x', {})).toBe(false);
  });
});
