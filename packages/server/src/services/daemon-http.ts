import {
  createServer, type Server as HttpServer, type IncomingMessage, type ServerResponse,
} from 'http';
import logger from '../logger';
import serverVersion from '../version';

// HTTP 侧只服务 iramcli 的探活/生命周期（/status /ping /shutdown）；WS（/ws）另挂。
// CSRF 纵深防御（daemon 绑 loopback，但网页 JS 仍能 fetch localhost）：
//   1. Origin 校验：非 chrome-extension:// 的带 Origin 请求一律拒绝（CLI 无 Origin 头放行）
//   2. 自定义头 X-Iram：/status /shutdown 必带（浏览器 simple request 发不出该头，
//      且我们不回 CORS 预检放行头，故网页 fetch 被挡）
//   3. /ping 仅对 chrome-extension:// 放行，供扩展静默探活（避免 ERR_CONNECTION_REFUSED）
const CUSTOM_HEADER = 'x-iram';

export interface DaemonHttpDeps {
  hasExtension: () => boolean;
  onShutdown: () => void;
}

function json(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function handle(req: IncomingMessage, res: ServerResponse, deps: DaemonHttpDeps): void {
  const { origin } = req.headers;
  const fromExtension = typeof origin === 'string' && origin.startsWith('chrome-extension://');

  if (origin && !fromExtension) {
    json(res, 403, { ok: false, error: 'cross-origin blocked' });
    return;
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const pathname = (req.url ?? '/').split('?')[0];

  if (req.method === 'GET' && pathname === '/ping') {
    const cors = fromExtension ? { 'Access-Control-Allow-Origin': origin as string } : undefined;
    json(res, 200, { ok: true }, cors);
    return;
  }

  if (!req.headers[CUSTOM_HEADER]) {
    json(res, 403, { ok: false, error: 'missing X-Iram header' });
    return;
  }

  if (req.method === 'GET' && pathname === '/status') {
    json(res, 200, {
      ok: true,
      pid: process.pid,
      version: serverVersion,
      extensionConnected: deps.hasExtension(),
      uptime: process.uptime(),
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/shutdown') {
    json(res, 200, { ok: true });
    setTimeout(() => deps.onShutdown(), 50);
    return;
  }

  json(res, 404, { ok: false, error: 'not found' });
}

export function createDaemonHttpServer(deps: DaemonHttpDeps): HttpServer {
  const server = createServer((req, res) => {
    try {
      handle(req, res, deps);
    } catch (err) {
      logger.error('HTTP handler error:', err);
      try { res.writeHead(500); res.end(); } catch (_) { /* already sent */ }
    }
  });
  return server;
}
