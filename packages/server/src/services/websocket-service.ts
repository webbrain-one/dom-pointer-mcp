import { WebSocketServer } from 'ws';
import { PointerMessage, PointerMessageType } from '@jd/iram-dom-pointer-shared/types';
import { config } from '../config';
import logger from '../logger';
import { sleep } from '../utils';
import parsePort from '../utils/port';

// WebSocket constants
const WEBSOCKET_RETRY_INTERVAL = 5000; // 5 seconds
const EXTENSION_KEEPALIVE_INTERVAL = 10000;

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

  private isLeader = false;

  private port: number;

  private messageHandler: MessageHandler | null = null;

  private connectionMessageHandler: ConnectionMessageHandler | null = null;

  private extensionSocket: any = null;

  private extensionSockets: Set<any> = new Set();

  private keepAliveTimer: NodeJS.Timeout | null = null;

  constructor(port: string | number = config.websocket.port) {
    this.port = parsePort(port);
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

  public async start(): Promise<void> {
    return this.campaignForLeadership();
  }

  private async campaignForLeadership(): Promise<void> {
    let announcedFollower = false;
    while (!this.isLeader) {
      try {
        this.wss = new WebSocketServer({ port: this.port });
        this.setupHandlers();
        await this.waitForListening();
        this.isLeader = true;
        if (announcedFollower) {
          logger.info(`🎯 Took over WebSocket server on :${this.port} (previous leader exited)`);
        } else {
          logger.info(`🎯 WebSocket server listening on :${this.port} (leader)`);
        }
      } catch (err) {
        // Clean up failed attempt
        this.stop();

        const error = err as NodeJS.ErrnoException;
        if (error.code === 'EADDRINUSE') {
          if (!announcedFollower) {
            logger.info(
              `ℹ️  Port ${this.port} is already used by another dom-pointer instance — `
              + 'this is fine. MCP requests will be answered from the shared state file. '
              + 'Will take over WebSocket if the current leader exits.',
            );
            announcedFollower = true;
          } else {
            logger.debug('Still follower; leader still holds the port');
          }
          await sleep(WEBSOCKET_RETRY_INTERVAL);
        } else {
          logger.error('Failed to start WebSocket server:', err);
          throw err;
        }
      }
    }
  }

  private setupHandlers(): void {
    if (!this.wss) return;

    this.wss.on('connection', this.handleConnection.bind(this));
  }

  private async waitForListening(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.wss!.on('listening', resolve);
      this.wss!.on('error', reject);
    });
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

  public isLeaderInstance(): boolean {
    return this.isLeader;
  }

  public stop(): void {
    this.stopExtensionKeepAlive();
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
    this.isLeader = false;
  }
}
