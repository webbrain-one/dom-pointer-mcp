import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocketServer } from 'ws';
import { PointerMessage, PointerMessageType } from '@jd/iram-dom-pointer-shared/types';
import logger from '../logger';

const EXTENSION_KEEPALIVE_INTERVAL = 10000;

// WS 只接受扩展（chrome-extension://）与本机 iramcli（无 Origin 头）的连入，
// 拒绝网页发起的 ws 连接——浏览器不对 WebSocket 做 CORS，恶意页面可连 ws://
// 冒充扩展，故在 upgrade 前按 Origin 校验（与 HTTP 侧 CSRF 防护一致）。
function verifyWsOrigin(req: IncomingMessage): boolean {
  const { origin } = req.headers;
  if (!origin) return true;
  const value = Array.isArray(origin) ? origin[0] : origin;
  return typeof value === 'string' && value.startsWith('chrome-extension://');
}

type MessageResponder = (type: string, data: any) => void;
type MessageHandler = (
  type: string,
  data: any,
  respond: MessageResponder,
) => void | Promise<void>;

export interface ConnectionMessageContext {
  replyToSender: (type: string, data: any) => void;
  sendToExtension: (type: string, data: any) => boolean;
  markExtension: () => void;
}

type ConnectionMessageHandler = (
  type: string,
  data: any,
  ctx: ConnectionMessageContext,
) => void | Promise<void>;

export default class WebSocketService {
  private wss: WebSocketServer | null = null;

  private httpServer: HttpServer;

  private messageHandler: MessageHandler | null = null;

  private connectionMessageHandler: ConnectionMessageHandler | null = null;

  private extensionSocket: any = null;

  private extensionSockets: Set<any> = new Set();

  private keepAliveTimer: NodeJS.Timeout | null = null;

  constructor(httpServer: HttpServer) {
    this.httpServer = httpServer;
  }

  public hasExtension(): boolean {
    return this.pickLiveExtensionSocket() !== null;
  }

  public registerMessageHandler(handler: MessageHandler): void {
    this.messageHandler = handler;
  }

  public registerConnectionMessageHandler(handler: ConnectionMessageHandler): void {
    this.connectionMessageHandler = handler;
  }

  public markExtensionSocket(ws: any): void {
    this.extensionSocket = ws;
    this.extensionSockets.add(ws);
    this.startExtensionKeepAlive();
  }

  public clearExtensionSocket(ws: any): void {
    this.extensionSockets.delete(ws);
    if (this.extensionSocket === ws) {
      this.extensionSocket = this.pickLiveExtensionSocket();
    }
    if (!this.extensionSocket) this.stopExtensionKeepAlive();
  }

  private pickLiveExtensionSocket(): any {
    return Array.from(this.extensionSockets).find((ws) => ws && ws.readyState === 1) || null;
  }

  private startExtensionKeepAlive(): void {
    if (this.keepAliveTimer) return;
    this.keepAliveTimer = setInterval(() => {
      if (!this.extensionSocket || this.extensionSocket.readyState !== 1) {
        this.extensionSocket = this.pickLiveExtensionSocket();
      }
      if (!this.extensionSocket) {
        this.stopExtensionKeepAlive();
        return;
      }
      this.extensionSocket.send(JSON.stringify({
        type: PointerMessageType.PING,
        data: {},
        timestamp: Date.now(),
      }));
    }, EXTENSION_KEEPALIVE_INTERVAL);
    this.keepAliveTimer.unref?.();
  }

  private stopExtensionKeepAlive(): void {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  public sendToExtension(type: string, data: any): boolean {
    if (!this.extensionSocket || this.extensionSocket.readyState !== 1) {
      this.extensionSocket = this.pickLiveExtensionSocket();
    }
    if (!this.extensionSocket || this.extensionSocket.readyState !== 1) return false;
    this.extensionSocket.send(JSON.stringify({ type, data, timestamp: Date.now() }));
    return true;
  }

  public start(): void {
    this.wss = new WebSocketServer({
      server: this.httpServer,
      path: '/ws',
      verifyClient: (info: { req: IncomingMessage }) => verifyWsOrigin(info.req),
    });
    this.wss.on('connection', this.handleConnection.bind(this));
  }

  private handleConnection(ws: any): void {
    logger.info('👆 Browser extension connected to WebSocket server');

    ws.on('message', (data: any) => this.handleWebSocketMessage(ws, data));
    ws.on('close', () => {
      this.clearExtensionSocket(ws);
      this.handleWebSocketClose();
    });
  }

  private async handleWebSocketMessage(ws: any, data: any): Promise<void> {
    try {
      const message: PointerMessage = JSON.parse(data.toString());
      logger.info('📨 Received message from browser:', message.type);

      if (this.messageHandler) {
        const respond: MessageResponder = (type, responseData) => {
          ws.send(JSON.stringify({
            type,
            data: responseData,
            timestamp: Date.now(),
          }));
        };
        await this.messageHandler(message.type, message.data, respond);
      }

      if (this.connectionMessageHandler) {
        const ctx: ConnectionMessageContext = {
          replyToSender: (type, d) => ws.send(JSON.stringify({
            type,
            data: d,
            timestamp: Date.now(),
          })),
          sendToExtension: (type, d) => this.sendToExtension(type, d),
          markExtension: () => this.markExtensionSocket(ws),
        };
        await this.connectionMessageHandler(message.type, message.data, ctx);
      }
    } catch (error) {
      logger.error('Failed to parse message:', error);
    }
  }

  private handleWebSocketClose(): void {
    logger.info('👆 Browser extension disconnected from WebSocket server');
  }

  public stop(): void {
    this.stopExtensionKeepAlive();
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
  }
}
