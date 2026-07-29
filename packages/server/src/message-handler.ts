import { createHash, randomUUID } from 'crypto';
import {
  PointerMessageType,
  type RawPointedSelection,
  type PointerHistoryClearRequest,
  type PointerHistoryGetRequest,
  type PointerHistoryRequest,
  type CookieSyncRequest,
  type CookieConfigRequest,
  type BrowserCommand,
  type BrowserResult,
  type BrowserEvent,
} from '@jd/iram-dom-pointer-shared/types';
import logger from './logger';
import ElementProcessor from './services/element-processor';
import SharedStateService from './services/shared-state-service';
import ScreenshotStorageService from './services/screenshot-storage-service';
import CookieWriterService from './services/cookie-writer-service';
import BrowserSessionService from './services/browser-session-service';
import { SharedState, SharedStateData, ProcessedPointedSelection } from './types';
import { formatLocalTimestamp } from './utils/time';

function buildMetadata(messageType: string) {
  const now = formatLocalTimestamp(new Date());
  return {
    receivedAt: now,
    messageType,
  };
}

function createSelectionId(requestId?: unknown): string {
  if (typeof requestId === 'string' && requestId.length > 0 && requestId.length <= 128) {
    const digest = createHash('sha256').update(requestId).digest('hex').slice(0, 16);
    return `sel_${digest}`;
  }
  return `sel_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
}

async function buildState(
  type: string,
  data: any,
  services: HandlerServices,
): Promise<SharedState> {
  const raw = data as RawPointedSelection;
  const selectionId = createSelectionId(raw.requestId);
  let screenshot: ProcessedPointedSelection['screenshot'];
  let referenceImages: ProcessedPointedSelection['referenceImages'];

  try {
    screenshot = await services.screenshotStorage.save(selectionId, raw.screenshot);
  } catch (err) {
    logger.warn(`Failed to save selection screenshot: ${(err as Error).message}`);
  }

  try {
    referenceImages = await services.screenshotStorage.saveReferenceImages(
      selectionId,
      raw.referenceImages,
    );
  } catch (err) {
    logger.warn(`Failed to save reference images: ${(err as Error).message}`);
  }

  const processed = services.elementProcessor.processBatchFromRaw(raw, {
    selectionId,
    screenshot,
    referenceImages,
  });

  const stateData: SharedStateData = {
    selectionId,
    rawPointedSelection: {
      ...raw,
      screenshot: undefined,
      referenceImages: undefined,
    },
    processedPointedSelection: processed,
    metadata: buildMetadata(type),
  };

  return { data: stateData };
}

async function buildStateFromMessage(
  type: string,
  data: any,
  services: HandlerServices,
): Promise<SharedState | null> {
  if (type === PointerMessageType.SELECTION_SENT) {
    return buildState(type, data, services);
  }

  if (type === PointerMessageType.DOM_ELEMENT_POINTED) {
    logger.warn(
      'Received legacy DOM_ELEMENT_POINTED message. '
      + 'Please upgrade the Chrome extension to a version that sends SELECTION_SENT.',
    );
    return null;
  }

  if (type === PointerMessageType.PING) {
    // 扩展心跳，仅用于保活 WS/service worker；无需应答。
    return null;
  }

  if (type === PointerMessageType.EXTENSION_HELLO) {
    return null;
  }

  logger.warn(`Received unknown message type: ${type}`);
  return null;
}

interface HandlerServices {
  sharedState: SharedStateService;
  elementProcessor: ElementProcessor;
  screenshotStorage: ScreenshotStorageService;
  cookieWriter: CookieWriterService;
}

type MessageResponder = (type: string, data: any) => void;

async function handleHistoryMessage(
  type: string,
  data: any,
  respond: MessageResponder,
  services: HandlerServices,
): Promise<boolean> {
  if (type === PointerMessageType.HISTORY_LIST_REQUEST) {
    const request = data as PointerHistoryRequest;
    const selections = await services.sharedState.listPointedSelections();
    respond(PointerMessageType.HISTORY_LIST_RESPONSE, {
      requestId: request?.requestId,
      selections,
    });
    return true;
  }

  if (type === PointerMessageType.HISTORY_GET_REQUEST) {
    const request = data as PointerHistoryGetRequest;
    const selection = request?.selectionId
      ? await services.sharedState.getPointedSelectionById(request.selectionId)
      : null;
    respond(PointerMessageType.HISTORY_GET_RESPONSE, {
      requestId: request?.requestId,
      selection,
    });
    return true;
  }

  if (type === PointerMessageType.HISTORY_CLEAR_REQUEST) {
    const request = data as PointerHistoryClearRequest;
    const removed = await services.sharedState.clearPointedSelections(request?.selectionId);
    respond(PointerMessageType.HISTORY_CLEAR_RESPONSE, {
      requestId: request?.requestId,
      removed,
    });
    return true;
  }

  return false;
}

const messageHandler = async (
  type: string,
  data: any,
  respond: MessageResponder,
  services: HandlerServices,
) => {
  if (type === PointerMessageType.COOKIE_SYNC) {
    const request = data as CookieSyncRequest;
    const ack = services.cookieWriter.sync(
      request?.requestId,
      request?.cookies ?? [],
      request?.cookiePath,
    );
    respond(PointerMessageType.COOKIE_SYNC_ACK, ack);
    return;
  }

  if (type === PointerMessageType.COOKIE_CONFIG_REQUEST) {
    const request = data as CookieConfigRequest;
    respond(PointerMessageType.COOKIE_CONFIG_RESPONSE, {
      requestId: request?.requestId,
      ...services.cookieWriter.getConfigInfo(),
    });
    return;
  }

  if (await handleHistoryMessage(type, data, respond, services)) {
    return;
  }

  const buildedState = await buildStateFromMessage(type, data, services);
  if (buildedState) {
    const requestId = (data as RawPointedSelection | undefined)?.requestId;
    try {
      await services.sharedState.saveState(buildedState);
    } catch (error) {
      if (!requestId) throw error;
      respond(PointerMessageType.SELECTION_ACK, {
        requestId,
        success: false,
        error: (error as Error).message,
      });
      return;
    }
    if (requestId) {
      respond(PointerMessageType.SELECTION_ACK, {
        requestId,
        success: true,
        selectionId: buildedState.data.selectionId,
      });
    }
  }
};

export default messageHandler;

interface BrowserCtx {
  replyToSender: (type: string, data: any) => void;
  sendToExtension: (type: string, data: any) => boolean;
  markExtension: () => void;
}

interface BrowserServices {
  session: BrowserSessionService;
  pending: Map<string, (type: string, data: any) => void>;
  ws: any;
}

export async function handleBrowserMessage(
  type: string,
  data: any,
  ctx: BrowserCtx,
  services: BrowserServices,
): Promise<void> {
  const T = PointerMessageType;

  // iramcli clients only ever send BROWSER_CMD; any other message on this
  // connection-level channel originates from the extension → mark its socket
  // so the server knows where to forward commands (spec §三.b).
  if (type !== T.BROWSER_CMD) {
    ctx.markExtension();
  }

  if (type === T.BROWSER_EVENT) {
    const ev = data as BrowserEvent;
    if (ev?.entry) services.session.recordNetwork(ev.tabId, ev.entry);
    return;
  }

  if (type === T.BROWSER_RESULT) {
    const res = data as BrowserResult;
    const reply = services.pending.get(res.requestId);
    if (reply) {
      services.pending.delete(res.requestId);
      reply(T.BROWSER_RESULT, res);
    }
    return;
  }

  if (type === T.BROWSER_CMD) {
    const cmd = data as BrowserCommand;
    const reply = (ok: boolean, extra: any = {}) => ctx.replyToSender(
      T.BROWSER_RESULT,
      { requestId: cmd.requestId, success: ok, ...extra },
    );

    if (cmd.action === 'status') {
      const s = services.session.getSession();
      reply(true, {
        result: {
          session: s,
          bufferSize: services.session.queryNetwork({ limit: 9999 }).length,
        },
      });
      return;
    }

    // For attach: resolve+validate tabId, but defer startSession until we've
    // actually forwarded to the extension (otherwise a failed attach leaves a
    // stale active session and status would lie).
    let attachTabId: number | undefined;
    if (cmd.action === 'attach') {
      const tabId = cmd.tabId ?? services.session.getSession()?.tabId;
      if (typeof tabId !== 'number') {
        reply(false, { error: 'no-tab' });
        return;
      }
      attachTabId = tabId;
      // Fall through to forward to extension
    }

    if (cmd.action === 'detach') {
      services.session.endSession();
      // Fall through to forward to extension
    }

    if (cmd.action === 'network') {
      reply(true, { result: services.session.queryNetwork(cmd.args || {}) });
      return;
    }

    if (cmd.action === 'network-get') {
      const entry = services.session.getEntry(cmd.args?.reqId);
      if (!entry) {
        reply(false, { error: 'req-not-found' });
        return;
      }
      if (!cmd.args?.body) {
        reply(true, { result: entry });
        return;
      }
      // 带 --body：转发拉响应体；请求体已内联则透传，否则让扩展经 CDP 补拉
      if (entry.requestBody) cmd.args.requestBody = entry.requestBody;
      else cmd.args.needRequestBody = !!entry.hasRequestBody;
      // Fall through to forward for body fetch
    }

    // Forward to extension
    const sent = ctx.sendToExtension(T.BROWSER_CMD, cmd);
    if (!sent) {
      reply(false, { error: 'extension-not-connected' });
      return;
    }
    // Only start the session once we know the command was actually forwarded
    if (cmd.action === 'attach' && typeof attachTabId === 'number') {
      services.session.startSession(attachTabId);
    }
    services.pending.set(cmd.requestId, ctx.replyToSender);
  }
}
