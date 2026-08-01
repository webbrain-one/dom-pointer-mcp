import type { Server as HttpServer } from 'http';
import { createDaemonHttpServer } from './services/daemon-http';
import WebSocketService from './services/websocket-service';
import SharedStateService from './services/shared-state-service';
import ElementProcessor from './services/element-processor';
import ScreenshotStorageService from './services/screenshot-storage-service';
import CookieWriterService from './services/cookie-writer-service';
import BrowserSessionService from './services/browser-session-service';
import logger from './logger';
import messageHandler, { handleBrowserMessage } from './message-handler';

let sharedState: SharedStateService;
let wsService: WebSocketService;
let httpServer: HttpServer;
let elementProcessor: ElementProcessor;
let screenshotStorage: ScreenshotStorageService;
let cookieWriter: CookieWriterService;
let browserSession: BrowserSessionService;
const pendingBrowserCmds: Map<string, (type: string, data: any) => void> = new Map();

function gracefulShutdown(): void {
  logger.info('👆 Shutting down DOM Pointer daemon...');
  process.exit(0);
}

function initializeServices(): void {
  sharedState = new SharedStateService();
  httpServer = createDaemonHttpServer({
    hasExtension: () => wsService.hasExtension(),
    onShutdown: () => gracefulShutdown(),
  });
  wsService = new WebSocketService(httpServer);
  elementProcessor = new ElementProcessor();
  screenshotStorage = new ScreenshotStorageService();
  cookieWriter = new CookieWriterService();
  browserSession = new BrowserSessionService();
}

function setupMessageHandler(): void {
  wsService.registerMessageHandler(
    (type, data, respond) => messageHandler(type, data, respond, {
      sharedState,
      elementProcessor,
      screenshotStorage,
      cookieWriter,
    }),
  );
  wsService.registerConnectionMessageHandler((type, data, ctx) => handleBrowserMessage(
    type,
    data,
    ctx,
    { session: browserSession, pending: pendingBrowserCmds, ws: null },
  ));
}

function performCleanup(): void {
  if (wsService) wsService.stop();
  if (httpServer) httpServer.close();
}

function setupProcessHandlers(): void {
  process.on('exit', performCleanup);
  process.on('SIGTERM', gracefulShutdown);
  process.on('SIGINT', gracefulShutdown);
  process.on('SIGHUP', gracefulShutdown);
}

async function start(options: { port: number }): Promise<void> {
  initializeServices();
  setupMessageHandler();
  setupProcessHandlers();
  wsService.start();

  // 端口占用即退出：daemon 是单例，不再做 leader/follower 竞选。
  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      logger.error(`Port ${options.port} already in use — another daemon is running. Exiting.`);
      process.exit(3);
    }
    logger.error('Daemon server error (fatal):', err);
    process.exit(1);
  });

  httpServer.listen(options.port, '127.0.0.1', () => {
    logger.info(`👆 DOM Pointer daemon on http://127.0.0.1:${options.port} (ws: /ws)`);
  });
}

export default start;
