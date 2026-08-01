'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const POINTED_DIR = path.join(os.homedir(), '.iramcli', 'pointed');
const STATE_PATH = path.join(POINTED_DIR, 'shared-state.json');

const DEFAULT_TEXT_DETAIL = 2; // FULL
const DEFAULT_CSS_LEVEL = 1; // BASIC

const CSS_LEVEL_1_FIELDS = [
  'display', 'position', 'font-size', 'color', 'background-color',
];
const CSS_LEVEL_2_FIELDS = [
  ...CSS_LEVEL_1_FIELDS,
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'line-height', 'text-align', 'font-weight', 'font-family',
  'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height',
  'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-radius', 'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-right-radius', 'border-bottom-left-radius',
  'box-sizing', 'flex-direction', 'justify-content', 'align-items', 'gap',
  'overflow', 'overflow-x', 'overflow-y',
];
// cssLevel: 0 无 / 1 基础 / 2 盒模型 / 3 完整（不裁剪）
const CSS_LEVEL_FIELD_MAP = { 1: CSS_LEVEL_1_FIELDS, 2: CSS_LEVEL_2_FIELDS };

function clampInt(value, lo, hi, fallback) {
  const n = Number(value);
  if (Number.isInteger(n) && n >= lo && n <= hi) return n;
  return fallback;
}

function normalizeDetail(textDetail, cssLevel) {
  return {
    textDetail: clampInt(textDetail, 0, 2, DEFAULT_TEXT_DETAIL),
    cssLevel: clampInt(cssLevel, 0, 3, DEFAULT_CSS_LEVEL),
  };
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch (_) {
    return null;
  }
}

function historyData(state) {
  const list = state.history || (state.data ? [state.data] : []);
  return list.filter(Boolean).map((item, i) => (
    item.selectionId ? item : { ...item, selectionId: i === 0 ? 'latest' : `legacy-${i}` }
  ));
}

function buildCss(cssComputed, cssLevel) {
  if (!cssComputed || cssLevel === 0) return undefined;
  if (cssLevel === 3) return { ...cssComputed };
  const fields = CSS_LEVEL_FIELD_MAP[cssLevel] || CSS_LEVEL_1_FIELDS;
  const out = {};
  fields.forEach((f) => { if (cssComputed[f] !== undefined) out[f] = cssComputed[f]; });
  return Object.keys(out).length > 0 ? out : undefined;
}

function serializeElement(el, textDetail, cssLevel) {
  const shaped = {
    selector: el.selector,
    tagName: el.tagName,
    id: el.id,
    classes: [...(el.classes || [])],
    attributes: { ...(el.attributes || {}) },
    position: el.position ? { ...el.position } : undefined,
    componentInfo: el.componentInfo ? { ...el.componentInfo } : undefined,
    url: el.url,
    warnings: el.warnings,
  };
  if (textDetail !== 0 && el.innerText) shaped.innerText = el.innerText;
  if (textDetail === 2 && el.textContent) shaped.textContent = el.textContent;
  const css = buildCss(el.cssComputed, cssLevel);
  if (css) shaped.cssProperties = css;
  return shaped;
}

function serializeSelection(sel, textDetail, cssLevel) {
  return {
    selectionId: sel.selectionId,
    userNote: sel.userNote,
    url: sel.url,
    timestamp: sel.timestamp,
    screenshot: sel.screenshot,
    referenceImages: sel.referenceImages,
    elements: (sel.elements || []).map((el) => serializeElement(el, textDetail, cssLevel)),
  };
}

module.exports = {
  POINTED_DIR,
  STATE_PATH,
  DEFAULT_TEXT_DETAIL,
  DEFAULT_CSS_LEVEL,
  normalizeDetail,
  readState,
  historyData,
  serializeSelection,
};
