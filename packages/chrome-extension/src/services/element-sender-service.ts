import ReconnectingWebSocket from 'reconnecting-websocket';
import {
  RawPointedSelection,
  PointerMessage,
  PointerMessageType,
  ConnectionStatus,
  PointerHistoryListResponse,
  PointerHistoryGetResponse,
  PointerHistoryClearResponse,
  PointerSelectionAck,
  SyncedCookie as CookieSyncPayload,
  CookieSyncAck,
  CookieConfigResponse,
} from '@jd/iram-dom-pointer-shared/types';
import logger from '../utils/logger';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

export type StatusCallback = (status: ConnectionStatus, error?: string) => void;

interface RequestOptions {
  requestId?: string;
  statusCallback?: StatusCallback;
  timeoutMessage?: string;
}

export class ElementSenderService {
  private ws: ReconnectingWebSocket | null = null;

  private currentPort: number | null = null;

  private idleTimeout: NodeJS.Timeout | null = null;

  private readonly IDLE_DURATION = 10000; // 10 seconds of inactivity

  private readonly CONNECTION_TIMEOUT = 10000; // 5 seconds to wait for connection

  private readonly MAX_RECONNECTION_DELAY = 10000; // 10 seconds max delay

  private readonly MIN_RECONNECTION_DELAY = 1000; // 1 second min delay

  private readonly RECONNECTION_DELAY_GROW_FACTOR = 1.5; // Exponential backoff factor

  private readonly MAX_RETRIES = 10; // Maximum connection retry attempts

  private readonly SEND_RETRY_MAX_ATTEMPTS = 5;

  private readonly SEND_RETRY_INTERVAL = 1000; // 1s between attempts

  private readonly REQUEST_TIMEOUT = 5000;

  private browserCmdHandler: ((cmd: any) => void) | null = null;

  private keepAliveOn = false;

  private heartbeatTimer: NodeJS.Timeout | null = null;

  // Chrome (>=116) resets the ~30s service-worker eviction timer on any WS
  // activity. A sub-30s ping keeps the SW — and thus the WS — alive so the
  // server can push BROWSER_CMD at any time. The chrome.alarms in background
  // is only a backstop for hard evictions (e.g. system sleep).
  private readonly HEARTBEAT_INTERVAL = 10000;

  public onBrowserCommand(cb: (cmd: any) => void): void {
    this.browserCmdHandler = cb;
  }

  public keepAlive(on: boolean): void {
    this.keepAliveOn = on;
    if (on) {
      this.clearIdleTimer();
      this.startHeartbeat();
    } else {
      this.stopHeartbeat();
    }
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      if (this.isConnected) {
        this.ws?.send(JSON.stringify({
          type: PointerMessageType.PING,
          data: {},
          timestamp: Date.now(),
        }));
      }
    }, this.HEARTBEAT_INTERVAL);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  public async connect(port: number): Promise<boolean> {
    return this.ensureConnection(port);
  }

  async sendBrowserResult(result: any, port: number): Promise<void> {
    await this.ensureConnection(port);
    this.ws?.send(JSON.stringify({
      type: PointerMessageType.BROWSER_RESULT,
      data: result,
      timestamp: Date.now(),
    }));
  }

  async sendBrowserEvent(event: any, port: number): Promise<void> {
    await this.ensureConnection(port);
    this.ws?.send(JSON.stringify({
      type: PointerMessageType.BROWSER_EVENT,
      data: event,
      timestamp: Date.now(),
    }));
  }

  async sendSelection(
    selection: RawPointedSelection,
    port: number,
    statusCallback?: StatusCallback,
  ): Promise<PointerSelectionAck> {
    this.clearIdleTimer();
    const requestId = this.createRequestId();
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < this.SEND_RETRY_MAX_ATTEMPTS; attempt += 1) {
      if (attempt > 0) {
        this.disconnect();
        statusCallback?.(ConnectionStatus.CONNECTING);
        await sleep(this.SEND_RETRY_INTERVAL);
      }

      try {
        const ack = await this.sendRequest<PointerSelectionAck>(
          PointerMessageType.SELECTION_SENT,
          PointerMessageType.SELECTION_ACK,
          selection,
          port,
          {
            requestId,
            statusCallback,
            timeoutMessage: 'Selection acknowledgment timeout',
          },
        );
        if (!ack.success || !ack.selectionId) {
          throw new Error(ack.error ?? 'Server failed to persist selection');
        }
        statusCallback?.(ConnectionStatus.SENT);
        return ack;
      } catch (error) {
        lastError = error as Error;
        logger.warn(`Selection send attempt ${attempt + 1} failed:`, lastError);
      }
    }

    const error = new Error(`Failed to send after ${this.SEND_RETRY_MAX_ATTEMPTS} attempts: ${lastError?.message ?? 'unknown error'}`);
    statusCallback?.(
      ConnectionStatus.ERROR,
      error.message,
    );
    this.disconnect();
    throw error;
  }

  async listHistory(port: number): Promise<PointerHistoryListResponse> {
    return this.sendRequest<PointerHistoryListResponse>(
      PointerMessageType.HISTORY_LIST_REQUEST,
      PointerMessageType.HISTORY_LIST_RESPONSE,
      {},
      port,
    );
  }

  async getHistorySelection(
    selectionId: string,
    port: number,
  ): Promise<PointerHistoryGetResponse> {
    return this.sendRequest<PointerHistoryGetResponse>(
      PointerMessageType.HISTORY_GET_REQUEST,
      PointerMessageType.HISTORY_GET_RESPONSE,
      { selectionId },
      port,
    );
  }

  async clearHistory(
    selectionId: string | undefined,
    port: number,
  ): Promise<PointerHistoryClearResponse> {
    return this.sendRequest<PointerHistoryClearResponse>(
      PointerMessageType.HISTORY_CLEAR_REQUEST,
      PointerMessageType.HISTORY_CLEAR_RESPONSE,
      selectionId ? { selectionId } : {},
      port,
    );
  }

  async syncCookies(
    cookies: CookieSyncPayload[],
    port: number,
    cookiePath?: string,
  ): Promise<CookieSyncAck> {
    return this.sendRequest<CookieSyncAck>(
      PointerMessageType.COOKIE_SYNC,
      PointerMessageType.COOKIE_SYNC_ACK,
      { cookies, cookiePath },
      port,
      { timeoutMessage: 'Cookie sync acknowledgment timeout' },
    );
  }

  async requestCookieConfig(port: number): Promise<CookieConfigResponse> {
    return this.sendRequest<CookieConfigResponse>(
      PointerMessageType.COOKIE_CONFIG_REQUEST,
      PointerMessageType.COOKIE_CONFIG_RESPONSE,
      {},
      port,
      { timeoutMessage: 'Cookie config request timeout' },
    );
  }

  private async sendRequest<T extends { requestId: string }>(
    requestType: PointerMessageType,
    responseType: PointerMessageType,
    data: Record<string, any>,
    port: number,
    options: RequestOptions = {},
  ): Promise<T> {
    this.clearIdleTimer();
    const connected = await this.ensureConnection(port, options.statusCallback);
    if (!connected) {
      throw new Error('Connection timeout');
    }

    const requestId = options.requestId ?? this.createRequestId();
    options.statusCallback?.(ConnectionStatus.SENDING);
    try {
      return await new Promise<T>((resolve, reject) => {
        if (!this.ws) {
          reject(new Error('WebSocket is not connected'));
          return;
        }

        const { ws } = this;
        let timer: ReturnType<typeof setTimeout> | undefined;

        function onClose() {
          if (timer) clearTimeout(timer);
          // eslint-disable-next-line @typescript-eslint/no-use-before-define
          ws.removeEventListener('message', onMessage);
          // eslint-disable-next-line @typescript-eslint/no-use-before-define
          ws.removeEventListener('error', onError);
          reject(new Error('WebSocket closed'));
        }

        function onError() {
          if (timer) clearTimeout(timer);
          // eslint-disable-next-line @typescript-eslint/no-use-before-define
          ws.removeEventListener('message', onMessage);
          ws.removeEventListener('close', onClose);
          reject(new Error('WebSocket error'));
        }

        function onMessage(event: MessageEvent) {
          try {
            const message: PointerMessage = JSON.parse(String(event.data));
            if (message.type !== responseType || message.data?.requestId !== requestId) {
              return;
            }
            if (timer) clearTimeout(timer);
            ws.removeEventListener('message', onMessage);
            ws.removeEventListener('close', onClose);
            ws.removeEventListener('error', onError);
            resolve(message.data as T);
          } catch (error) {
            if (timer) clearTimeout(timer);
            ws.removeEventListener('message', onMessage);
            ws.removeEventListener('close', onClose);
            ws.removeEventListener('error', onError);
            reject(error);
          }
        }

        ws.addEventListener('message', onMessage);
        ws.addEventListener('close', onClose);
        ws.addEventListener('error', onError);

        timer = setTimeout(() => {
          // eslint-disable-next-line @typescript-eslint/no-use-before-define
          ws.removeEventListener('message', onMessage);
          ws.removeEventListener('close', onClose);
          ws.removeEventListener('error', onError);
          reject(new Error(options.timeoutMessage ?? 'History request timeout'));
        }, this.REQUEST_TIMEOUT);

        const message: PointerMessage = {
          type: requestType,
          data: { ...data, requestId },
          timestamp: Date.now(),
        };
        try {
          ws.send(JSON.stringify(message));
        } catch (error) {
          if (timer) clearTimeout(timer);
          ws.removeEventListener('message', onMessage);
          ws.removeEventListener('close', onClose);
          ws.removeEventListener('error', onError);
          reject(error);
        }
      });
    } finally {
      if (this.isConnected) {
        this.startIdleTimer();
      } else {
        this.disconnect();
      }
    }
  }

  private createRequestId(): string {
    return globalThis.crypto?.randomUUID?.()
      ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  private handlePortChange(port: number, statusCallback?: StatusCallback): boolean {
    if (!port || port <= 0 || port > 65535) {
      statusCallback?.(ConnectionStatus.ERROR, 'Invalid port number');
      return false;
    }

    const portInitialization = this.currentPort === null;

    if (portInitialization) {
      this.currentPort = port;
      return true;
    }

    const portChanged = this.currentPort !== port;

    // Check if port changed - if so, disconnect old connection
    if (portChanged) {
      logger.info(`Port changed from ${this.currentPort} to ${port}, reconnecting...`);
      this.disconnect();
      this.currentPort = port;
    }

    return true;
  }

  private async ensureConnection(port: number, statusCallback?: StatusCallback): Promise<boolean> {
    // Handle port change or initialization
    const portHandled = this.handlePortChange(port, statusCallback);
    if (!portHandled) return false;

    // Create connection if needed
    if (!this.isConnected) {
      statusCallback?.(ConnectionStatus.CONNECTING);

      // Create ReconnectingWebSocket with options
      this.ws = new ReconnectingWebSocket(`ws://localhost:${port}/ws`, [], {
        maxReconnectionDelay: this.MAX_RECONNECTION_DELAY,
        minReconnectionDelay: this.MIN_RECONNECTION_DELAY,
        reconnectionDelayGrowFactor: this.RECONNECTION_DELAY_GROW_FACTOR,
        connectionTimeout: this.CONNECTION_TIMEOUT,
        maxRetries: this.MAX_RETRIES,
      });

      this.setupHandlers();

      // Wait for connection to open
      const connected = await this.waitForConnection();
      if (!connected) {
        statusCallback?.(ConnectionStatus.ERROR, 'Connection timeout');
        this.disconnect();
        return false;
      }
    }

    // Connection established
    statusCallback?.(ConnectionStatus.CONNECTED);

    return true;
  }

  private waitForConnection(): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.ws) {
        resolve(false);
        return;
      }

      if (this.ws.readyState === WebSocket.OPEN) {
        resolve(true);
        return;
      }

      const timeout = setTimeout(() => {
        resolve(false);
      }, this.CONNECTION_TIMEOUT);

      const handleOpen = () => {
        clearTimeout(timeout);
        resolve(true);
      };

      this.ws.addEventListener('open', handleOpen);
    });
  }

  private setupHandlers(): void {
    if (!this.ws) return;

    this.ws.addEventListener('open', () => {
      logger.info('✅ WebSocket connected');
      this.ws?.send(JSON.stringify({
        type: PointerMessageType.EXTENSION_HELLO,
        data: {},
        timestamp: Date.now(),
      }));
    });

    this.ws.addEventListener('close', () => {
      logger.info('WebSocket closed');
    });

    this.ws.addEventListener('error', (error) => {
      logger.error('WebSocket error:', error);
    });

    this.ws.addEventListener('message', (event) => {
      logger.debug('Received:', event.data);
      try {
        const msg = JSON.parse(String(event.data));
        if (msg?.type === PointerMessageType.BROWSER_CMD && this.browserCmdHandler) {
          this.browserCmdHandler(msg.data);
        }
      } catch (_) { /* 非 JSON 忽略 */ }
    });
  }

  private startIdleTimer(): void {
    if (this.keepAliveOn) return;
    this.idleTimeout = setTimeout(() => {
      this.disconnect();
      logger.info('🔌 Connection idle, disconnecting');
    }, this.IDLE_DURATION);
  }

  private clearIdleTimer(): void {
    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
      this.idleTimeout = null;
    }
  }

  private disconnect(): void {
    this.clearIdleTimer();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    logger.debug('🔌 WS client disconnected');
  }

  private get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  public get connected(): boolean {
    return this.isConnected;
  }
}
