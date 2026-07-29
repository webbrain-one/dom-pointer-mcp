export enum TextDetailLevel {
  NONE = 0,
  VISIBLE = 1,
  FULL = 2,
}

export enum CSSDetailLevel {
  NONE = 0,
  BASIC = 1,
  BOX_MODEL = 2,
  FULL = 3,
}

export const DEFAULT_TEXT_DETAIL: TextDetailLevel = TextDetailLevel.FULL;

export const DEFAULT_CSS_LEVEL: CSSDetailLevel = CSSDetailLevel.BASIC;

export interface TextSnapshots {
  visible: string;
  full: string;
}

export interface ElementPosition {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScreenshotBounds extends ElementPosition {
  devicePixelRatio?: number;
}

export interface RawSelectionScreenshot {
  dataUrl: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  bounds?: ScreenshotBounds;
  capturedAt: number;
}

export interface SavedSelectionScreenshot {
  path: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  bounds?: ScreenshotBounds;
  capturedAt: string;
}

export type ReferenceImageMimeType = 'image/png' | 'image/jpeg';

// A reference image the user pasted into the note panel from an external source.
// Independent from the selection screenshot; its intended use lives in userNote.
export interface RawReferenceImage {
  dataUrl: string;
  mimeType: ReferenceImageMimeType;
  width: number;
  height: number;
  capturedAt: number;
}

export interface SavedReferenceImage {
  path: string;
  mimeType: ReferenceImageMimeType;
  width: number;
  height: number;
  capturedAt: string;
}

export interface PointerHistorySummary {
  selectionId: string;
  url: string;
  timestamp: string;
  userNotePreview: string;
  elementCount: number;
  screenshotPath?: string;
  referenceImageCount?: number;
}

export interface PointerHistoryRequest {
  requestId: string;
}

export interface PointerHistoryGetRequest extends PointerHistoryRequest {
  selectionId: string;
}

export interface PointerHistoryClearRequest extends PointerHistoryRequest {
  selectionId?: string;
}

export interface PointerHistoryListResponse extends PointerHistoryRequest {
  selections: PointerHistorySummary[];
}

export interface PointerHistoryGetResponse extends PointerHistoryRequest {
  selection: any | null;
}

export interface PointerHistoryClearResponse extends PointerHistoryRequest {
  removed: number;
}

export type CSSProperties = Record<string, string>;

export interface ComponentInfo {
  name?: string;
  sourceFile?: string;
  framework?: 'react' | 'vue' | 'angular' | 'svelte';
  ancestors?: ComponentAncestor[];
}

export interface ComponentAncestor {
  name: string;
  sourceFile?: string;
}

export interface TargetedElement {
  selector: string;
  tagName: string;
  id?: string;
  classes: string[];
  innerText?: string;
  textContent?: string;
  textDetail?: TextDetailLevel;
  textVariants?: TextSnapshots;
  attributes: Record<string, string>;
  position: ElementPosition;
  cssLevel?: CSSDetailLevel;
  cssProperties?: CSSProperties;
  cssComputed?: Record<string, string>;
  componentInfo?: ComponentInfo;
  timestamp: number;
  url: string;
  tabId?: number;
}

// Raw data from browser (minimal, fail-safe)
export interface RawPointedDOMElement {
  // Core data (mandatory)
  outerHTML: string;
  url: string;
  timestamp: number;
  selector?: string;

  // Position data (optional but highly recommended)
  boundingClientRect?: DOMRect;

  // Optional enhanced data
  textSnapshots?: TextSnapshots;
  computedStyles?: Record<string, string>;
  componentInfo?: ComponentInfo;
}

// Selection batch wire format: multiple elements + shared user note
export interface RawPointedSelection {
  url: string;
  timestamp: number;
  userNote: string;
  elements: RawPointedDOMElement[];
  screenshot?: RawSelectionScreenshot;
  referenceImages?: RawReferenceImage[];
  requestId?: string;
}

export interface PointerSelectionAck {
  requestId: string;
  success: boolean;
  selectionId?: string;
  error?: string;
}

// Pointer message types between extension and MCP server
export enum PointerMessageType {
  LEGACY_ELEMENT_SELECTED = 'element-selected',
  DOM_ELEMENT_POINTED = 'dom-element-pointed',
  SELECTION_SENT = 'selection-sent',
  SELECTION_ACK = 'selection-ack',
  HISTORY_LIST_REQUEST = 'history-list-request',
  HISTORY_LIST_RESPONSE = 'history-list-response',
  HISTORY_GET_REQUEST = 'history-get-request',
  HISTORY_GET_RESPONSE = 'history-get-response',
  HISTORY_CLEAR_REQUEST = 'history-clear-request',
  HISTORY_CLEAR_RESPONSE = 'history-clear-response',
  COOKIE_SYNC = 'cookie-sync',
  COOKIE_SYNC_ACK = 'cookie-sync-ack',
  COOKIE_CONFIG_REQUEST = 'cookie-config-request',
  COOKIE_CONFIG_RESPONSE = 'cookie-config-response',
  BROWSER_CMD = 'browser-cmd',
  BROWSER_RESULT = 'browser-result',
  BROWSER_EVENT = 'browser-event',
  PING = 'ping',
  EXTENSION_HELLO = 'extension-hello',
}

export interface PointerMessage {
  type: PointerMessageType;
  data?: any;
  timestamp: number;
}

// Cookie sync between extension and MCP server (writes iramcli ~/.iramcli/cookies.json)
export interface SyncedCookie {
  name: string;
  value: string;
  domain: string;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  expirationDate?: number;
}

export interface CookieSyncRequest {
  requestId: string;
  cookies: SyncedCookie[];
  // Absolute path to write to; empty/omitted → server default (~/.iramcli/cookies.json).
  cookiePath?: string;
}

export interface CookieSyncAck {
  requestId: string;
  success: boolean;
  reason?: string;
  syncedDomains: string[];
  counts: Record<string, number>;
}

export interface CookieConfigRequest {
  requestId: string;
}

export interface CookieConfigResponse {
  requestId: string;
  // Absolute default cookie path (server-resolved ~/.iramcli/cookies.json).
  defaultCookiePath: string;
  // syncDomains read live from iramcli config (or server built-in defaults).
  syncDomains: string[];
  // Whether ~/.iramcli exists (iramcli installed).
  iramcliInstalled: boolean;
}

export interface BrowserCommand {
  requestId: string;
  action: string;
  tabId?: number;
  args?: Record<string, any>;
}

export interface BrowserResult {
  requestId: string;
  success: boolean;
  result?: any;
  error?: string;
}

export interface NetworkEntry {
  reqId: string;
  url?: string;
  method?: string;
  status?: number;
  type?: string; // CDP resourceType: XHR/Fetch/Document/...
  mimeType?: string;
  requestBody?: string; // 请求体（requestWillBeSent 内联的 postData；大 body 经 --body 补拉）
  hasRequestBody?: boolean; // 有请求体但未内联，需 --body 时经 getRequestPostData 补拉
  startedAt?: number; // ms epoch（仅 requestWillBeSent 提供，后续事件合并时保留）
  finishedAt?: number;
}

export interface BrowserEvent {
  tabId: number;
  kind: 'network';
  entry: NetworkEntry;
}

// Connection status for ElementSenderService
export enum ConnectionStatus {
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  SENDING = 'sending',
  SENT = 'sent',
  ERROR = 'error',
}
