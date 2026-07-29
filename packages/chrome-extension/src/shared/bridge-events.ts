import type { ComponentInfo } from '@jd/iram-dom-pointer-shared/types';

export const EXTRACT_REQUEST_EVENT = 'dom-pointer:extract-request';
export const EXTRACT_RESPONSE_EVENT = 'dom-pointer:extract-response';
export const EXTRACT_ID_ATTR = 'data-dom-pointer-extract-id';
export const DEFAULT_TIMEOUT_MS = 100;

export interface ExtractRequestDetail {
  requestId: string;
}

export interface ExtractResponseDetail {
  requestId: string;
  componentInfo?: ComponentInfo;
}
