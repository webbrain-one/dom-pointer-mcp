import { CookieConfigResponse } from '@jd/iram-dom-pointer-shared/types';
import { setLocale, t } from './i18n';
import ConfigStorageService from './services/config-storage-service';
import { ElementSenderService } from './services/element-sender-service';
import logger from './utils/logger';

// Cookie sync config page: shows the default cookie path (editable) and the
// live syncDomains (read-only, from iramcli config via the MCP server).

let defaultCookiePath = '~/.iramcli/cookies.json';

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function showStatus(message: string, kind: 'success' | 'error'): void {
  const status = el('status');
  status.textContent = message;
  status.className = `status ${kind} visible`;
  setTimeout(() => { status.className = 'status'; }, 2500);
}

function renderDomains(domains: string[]): void {
  const list = el<HTMLUListElement>('domains');
  list.innerHTML = '';
  list.classList.remove('cs-empty');
  if (!domains.length) {
    list.classList.add('cs-empty');
    const li = document.createElement('li');
    li.textContent = '—';
    list.appendChild(li);
    return;
  }
  domains.forEach((d) => {
    const li = document.createElement('li');
    li.textContent = d;
    list.appendChild(li);
  });
}

function updatePathWarning(): void {
  const input = el<HTMLInputElement>('cookiePath');
  const warning = el('pathWarning');
  const current = input.value.trim();
  // Warn when the effective path differs from iramcli's read path (the default).
  const isDefault = current === '' || current === defaultCookiePath;
  warning.hidden = isDefault;
}

function applyLocaleToUI(): void {
  el('title').textContent = t('cookieSync.title');
  el('intro').textContent = t('cookieSync.intro');
  el('pathLabel').textContent = t('cookieSync.pathLabel');
  el('pathHint').textContent = t('cookieSync.pathHint');
  el('pathWarning').textContent = t('cookieSync.pathWarning');
  el('domainsLabel').textContent = t('cookieSync.domainsLabel');
  el('saveBtn').textContent = t('cookieSync.save');
  el('resetBtn').textContent = t('cookieSync.reset');
}

function showBanner(message: string): void {
  const banner = el('banner');
  banner.textContent = message;
  banner.hidden = false;
}

async function save(): Promise<void> {
  try {
    const pathInput = el<HTMLInputElement>('cookiePath');
    const raw = pathInput.value.trim();
    // Store empty when it equals the default, so it tracks server default changes.
    const cookiePath = raw === defaultCookiePath ? '' : raw;
    await ConfigStorageService.update({
      cookieSync: {
        enabled: true,
        cookiePath,
      },
    });
    showStatus(t('cookieSync.saved'), 'success');
  } catch (err) {
    logger.error('Save cookie sync config failed:', err);
    showStatus(t('cookieSync.saveError'), 'error');
  }
}

async function init(): Promise<void> {
  const config = await ConfigStorageService.load();
  setLocale(config.locale);
  applyLocaleToUI();

  const pathInput = el<HTMLInputElement>('cookiePath');
  pathInput.value = config.cookieSync.cookiePath || '';
  pathInput.placeholder = defaultCookiePath;
  pathInput.addEventListener('input', updatePathWarning);

  // Fetch defaults + live syncDomains from the server.
  const sender = new ElementSenderService();
  const { port } = config.websocket;
  try {
    const info: CookieConfigResponse = await sender.requestCookieConfig(port);
    defaultCookiePath = info.defaultCookiePath || defaultCookiePath;
    pathInput.placeholder = defaultCookiePath;
    if (!pathInput.value) pathInput.value = defaultCookiePath;
    renderDomains(info.syncDomains);
    if (!info.iramcliInstalled) {
      showBanner(t('cookieSync.iramcliMissing'));
    }
  } catch (err) {
    logger.warn('Cookie config request failed:', (err as Error).message);
    showBanner(t('cookieSync.serverUnreachable', { port }));
    if (!pathInput.value) pathInput.value = defaultCookiePath;
    renderDomains([]);
  }
  updatePathWarning();

  el('saveBtn').addEventListener('click', () => {
    save().catch((err) => logger.error('Save cookie sync config failed:', err));
  });
  el('resetBtn').addEventListener('click', () => {
    pathInput.value = defaultCookiePath;
    updatePathWarning();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  init().catch((err) => logger.error('Cookie sync init failed:', err));
});
