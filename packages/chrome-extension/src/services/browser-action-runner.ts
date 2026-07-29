import { BrowserCommand } from '@jd/iram-dom-pointer-shared/types';
import DebuggerService from './debugger-service';

export default class BrowserActionRunner {
  netCapture: any; // 注入（Task 8）

  pushEvent: (tabId: number, entry: any) => void = () => {};

  constructor(
    private dbg: DebuggerService,
    private opts: { isSessionTab: (tabId: number) => boolean },
  ) {}

  private async resolveTabId(cmd: BrowserCommand): Promise<number> {
    if (typeof cmd.tabId === 'number') return cmd.tabId;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('no-active-tab');
    return tab.id;
  }

  private async withTab<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
    const persistent = this.opts.isSessionTab(tabId) || this.dbg.isAttached(tabId);
    if (!persistent) await this.dbg.attach(tabId);
    try { return await fn(); } finally { if (!persistent) await this.dbg.detach(tabId); }
  }

  async run(cmd: BrowserCommand): Promise<{ success: boolean; result?: any; error?: string }> {
    try {
      const a = cmd.args || {};
      // 不需 attach 的管理动作（Task 7 补全其余）
      if (cmd.action === 'tabs') {
        const tabs = await chrome.tabs.query({});
        return {
          success: true,
          result: tabs.map((t) => ({
            id: t.id, url: t.url, title: t.title, active: t.active,
          })),
        };
      }
      if (cmd.action === 'newtab') {
        const t = await chrome.tabs.create({ url: a.url });
        return { success: true, result: { id: t.id, url: t.url } };
      }
      if (cmd.action === 'closetab') {
        await chrome.tabs.remove(a.id ?? cmd.tabId);
        return { success: true, result: { closed: a.id ?? cmd.tabId } };
      }

      const tabId = await this.resolveTabId(cmd);
      const result = await this.withTab(tabId, async () => {
        switch (cmd.action) {
          case 'navigate':
            await this.dbg.send(tabId, 'Page.enable');
            await this.dbg.send(tabId, 'Page.navigate', { url: a.url });
            return { url: a.url };
          case 'evaluate': {
            const r = await this.dbg.send(
              tabId,
              'Runtime.evaluate',
              { expression: a.expression, returnByValue: true, awaitPromise: true },
            );
            return r?.result?.value ?? null;
          }
          case 'content': {
            const expr = a.html ? 'document.documentElement.outerHTML'
              : 'document.body ? document.body.innerText : ""';
            const r = await this.dbg.send(tabId, 'Runtime.evaluate', { expression: expr, returnByValue: true });
            return r?.result?.value ?? '';
          }
          case 'click': return this.clickSelector(tabId, a.selector);
          case 'type': return this.typeSelector(tabId, a.selector, a.text);
          case 'press':
            await this.dbg.send(tabId, 'Input.dispatchKeyEvent', { type: 'keyDown', key: a.key });
            await this.dbg.send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: a.key });
            return { key: a.key };
          case 'hover': return this.hoverSelector(tabId, a.selector);
          case 'scroll':
            await this.dbg.send(
              tabId,
              'Input.dispatchMouseEvent',
              {
                type: 'mouseWheel', x: 10, y: 10, deltaX: a.dx || 0, deltaY: a.dy ?? 600,
              },
            );
            return { dy: a.dy ?? 600 };
          case 'screenshot': {
            const r = await this.dbg.send(tabId, 'Page.captureScreenshot', { format: 'png' });
            return { dataBase64: r?.data };
          }
          case 'snapshot':
            await this.dbg.send(tabId, 'DOM.enable');
            return (await this.dbg.send(tabId, 'DOM.getDocument', { depth: -1, pierce: true }))?.root ?? null;
          case 'waitfor': return this.waitFor(tabId, a);
          case 'upload': {
            await this.dbg.send(tabId, 'DOM.enable');
            const doc = await this.dbg.send(tabId, 'DOM.getDocument', {});
            const node = await this.dbg.send(tabId, 'DOM.querySelector', { nodeId: doc.root.nodeId, selector: a.selector });
            await this.dbg.send(
              tabId,
              'DOM.setFileInputFiles',
              { nodeId: node.nodeId, files: Array.isArray(a.files) ? a.files : [a.file] },
            );
            return { uploaded: a.files || a.file };
          }
          case 'emulate':
            if (a.reset) { await this.dbg.send(tabId, 'Emulation.clearDeviceMetricsOverride'); return { reset: true }; }
            await this.dbg.send(
              tabId,
              'Emulation.setDeviceMetricsOverride',
              {
                width: a.width, height: a.height, deviceScaleFactor: a.dsf || 0, mobile: !!a.mobile,
              },
            );
            return { width: a.width, height: a.height };
          case 'reload':
            await this.dbg.send(tabId, 'Page.enable');
            await this.dbg.send(tabId, 'Page.reload', {});
            return { reloaded: tabId };
          case 'back': await chrome.tabs.goBack(tabId); return { back: tabId };
          case 'forward': await chrome.tabs.goForward(tabId); return { forward: tabId };
          case 'dialog':
            await this.dbg.send(tabId, 'Page.enable');
            await this.dbg.send(
              tabId,
              'Page.handleJavaScriptDialog',
              { accept: a.accept !== false, promptText: a.text },
            );
            return { dialog: a.accept !== false ? 'accept' : 'dismiss' };
          case 'attach':
            await this.dbg.attach(tabId);
            await this.netCapture.enable(tabId, (entry: any) => this.pushEvent(tabId, entry));
            return { attached: tabId };
          case 'detach':
            await this.netCapture.disable(tabId);
            await this.dbg.detach(tabId);
            return { detached: tabId };
          case 'network-get': {
            const { body, base64 } = await this.netCapture.getBody(tabId, a.reqId);
            const netResult: any = { body, base64 };
            // 请求体：已内联则透传，否则未内联时经 CDP 补拉
            if (a.requestBody) {
              netResult.requestBody = a.requestBody;
            } else if (a.needRequestBody) {
              try {
                const { requestBody } = await this.netCapture.getRequestBody(tabId, a.reqId);
                if (requestBody) netResult.requestBody = requestBody;
              } catch (_) { /* 无请求体或不可取，忽略 */ }
            }
            return netResult;
          }
          default: throw new Error(`unknown-action: ${cmd.action}`);
        }
      });
      return { success: true, result };
    } catch (e) {
      return { success: false, error: (e as Error).message };
    }
  }

  private async nodeCenter(tabId: number, selector: string): Promise<{ x: number; y: number }> {
    await this.dbg.send(tabId, 'DOM.enable');
    const doc = await this.dbg.send(tabId, 'DOM.getDocument', {});
    const node = await this.dbg.send(tabId, 'DOM.querySelector', { nodeId: doc.root.nodeId, selector });
    if (!node?.nodeId) throw new Error(`element not found: ${selector}`);
    await this.dbg.send(tabId, 'DOM.scrollIntoViewIfNeeded', { nodeId: node.nodeId });
    const box = await this.dbg.send(tabId, 'DOM.getContentQuads', { nodeId: node.nodeId });
    const q = box?.quads?.[0];
    if (!q) throw new Error(`element not visible: ${selector}`);
    return { x: (q[0] + q[4]) / 2, y: (q[1] + q[5]) / 2 };
  }

  private async clickSelector(tabId: number, selector: string) {
    const { x, y } = await this.nodeCenter(tabId, selector);
    await this.dbg.send(tabId, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', clickCount: 1,
    });
    await this.dbg.send(tabId, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', clickCount: 1,
    });
    return { clicked: selector };
  }

  private async hoverSelector(tabId: number, selector: string) {
    const { x, y } = await this.nodeCenter(tabId, selector);
    await this.dbg.send(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    return { hovered: selector };
  }

  private async typeSelector(tabId: number, selector: string, text: string) {
    await this.clickSelector(tabId, selector);
    await this.dbg.send(tabId, 'Input.insertText', { text });
    return { typed: selector };
  }

  private async waitFor(tabId: number, a: any) {
    const deadline = Date.now() + (a.timeoutMs || 10000);
    while (Date.now() < deadline) {
      const r = await this.dbg.send(
        tabId,
        'Runtime.evaluate',
        { expression: `!!document.querySelector(${JSON.stringify(a.selector)})`, returnByValue: true },
      );
      if (r?.result?.value) return { found: a.selector };
      await new Promise((res) => { setTimeout(res, 300); });
    }
    throw new Error(`waitfor timeout: ${a.selector}`);
  }
}
