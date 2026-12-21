import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  CONTEXT_MENU_MARGIN,
  clampContextMenuPosition,
} from './src/utils/contextMenuPosition.js';

test('clampContextMenuPosition keeps interior clicks unchanged', () => {
  const pos = clampContextMenuPosition({
    x: 320,
    y: 240,
    menuWidth: 200,
    menuHeight: 160,
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.deepEqual(pos, { left: 320, top: 240 });
});

test('clampContextMenuPosition clamps right-edge overflow with 8px margin', () => {
  const pos = clampContextMenuPosition({
    x: 1180,
    y: 200,
    menuWidth: 200,
    menuHeight: 150,
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.deepEqual(pos, { left: 1280 - 200 - CONTEXT_MENU_MARGIN, top: 200 });
});

test('clampContextMenuPosition clamps bottom-edge overflow with 8px margin', () => {
  const pos = clampContextMenuPosition({
    x: 400,
    y: 660,
    menuWidth: 200,
    menuHeight: 150,
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.deepEqual(pos, { left: 400, top: 720 - 150 - CONTEXT_MENU_MARGIN });
});

test('clampContextMenuPosition clamps bottom-right corner overflow', () => {
  const pos = clampContextMenuPosition({
    x: 1250,
    y: 700,
    menuWidth: 210,
    menuHeight: 180,
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.deepEqual(pos, {
    left: 1280 - 210 - CONTEXT_MENU_MARGIN,
    top: 720 - 180 - CONTEXT_MENU_MARGIN,
  });
});

test('clampContextMenuPosition clamps negative coordinates to leading margin', () => {
  const pos = clampContextMenuPosition({
    x: -50,
    y: -12,
    menuWidth: 180,
    menuHeight: 140,
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.deepEqual(pos, { left: CONTEXT_MENU_MARGIN, top: CONTEXT_MENU_MARGIN });
});

test('clampContextMenuPosition pins safely on tiny viewports smaller than menu', () => {
  const pos = clampContextMenuPosition({
    x: 140,
    y: 90,
    menuWidth: 220,
    menuHeight: 180,
    viewportWidth: 160,
    viewportHeight: 100,
  });
  assert.deepEqual(pos, { left: CONTEXT_MENU_MARGIN, top: CONTEXT_MENU_MARGIN });

  const ultraTiny = clampContextMenuPosition({
    x: 50,
    y: 50,
    menuWidth: 180,
    menuHeight: 180,
    viewportWidth: 10,
    viewportHeight: 12,
  });
  assert.deepEqual(ultraTiny, { left: 5, top: 6 });
});

async function createSamplePdf(filePath) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 4; i++) {
    const page = doc.addPage([600, 800]);
    page.drawText(`Context Menu Viewport Test Page ${i}`, {
      x: 80,
      y: 700,
      size: 20,
      font,
      color: rgb(0, 0, 0),
    });
    page.drawRectangle({
      x: 60,
      y: 80,
      width: 480,
      height: 600,
      borderColor: rgb(0.2, 0.2, 0.2),
      borderWidth: 1,
    });
  }
  await fs.writeFile(filePath, await doc.save());
}

async function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      await fs.access(bin);
      return bin;
    } catch {
      // try next candidate
    }
  }
  return null;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  async connect() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  }

  async waitFor(expression, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await this.evaluate(expression);
      if (value) return value;
      await new Promise((r) => setTimeout(r, 80));
    }
    throw new Error(`Timed out waiting for: ${expression}`);
  }

  close() {
    this.ws.close();
  }
}

test('context menu clamps to viewport at 1280x720 (75% & 105% zoom) and closes on scroll, resize, and zoom', async (t) => {
  const chromeBin = await findChrome();
  if (!chromeBin) {
    t.skip('No Chrome/Chromium binary found (set CHROME_PATH to run browser test)');
    return;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'briss-ctx-clamp-'));
  const samplePdf = path.join(tmpDir, 'sample.pdf');
  await createSamplePdf(samplePdf);

  const server = await createServer({
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    logLevel: 'silent',
  });
  await server.listen();
  const port = server.httpServer.address().port;
  const appUrl = `http://127.0.0.1:${port}/`;

  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--window-size=1280,720',
      '--remote-debugging-port=0',
      `--user-data-dir=${path.join(tmpDir, 'profile')}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let cdp;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let stderr = '';
      const timer = setTimeout(() => reject(new Error(`Chrome startup timeout: ${stderr}`)), 10000);
      chrome.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
        const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      chrome.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited early (${code}): ${stderr}`));
      });
    });

    const browserWs = new CdpClient(wsUrl);
    await browserWs.connect();
    const { targetId } = await browserWs.send('Target.createTarget', { url: appUrl });
    const browserHost = new URL(wsUrl).host;
    const targets = await fetch(`http://${browserHost}/json/list`).then((r) => r.json());
    const pageTarget = targets.find((item) => item.id === targetId);
    browserWs.close();

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.waitFor('document.readyState === "complete" && !!document.querySelector(\'input[type="file"]\')');

    // Load PDF and confirm pre-load modal
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: 'input[type="file"]',
    });
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [samplePdf] });
    await cdp.waitFor(`
      Array.from(document.querySelectorAll('button')).some(
        (b) => b.textContent.includes('Load & Render Clusters')
      )
    `);
    await cdp.evaluate(`
      Array.from(document.querySelectorAll('button'))
        .find((b) => b.textContent.includes('Load & Render Clusters'))
        .click();
    `);
    await cdp.waitFor(`
      !!document.querySelector('.briss-overlay-canvas') &&
      document.querySelectorAll('.briss-crop-rect').length >= 2
    `);

    const openMenuNearBottomRight = async (rectIndex, x, y) => {
      await cdp.evaluate(`
        (() => {
          const rects = document.querySelectorAll('.briss-crop-rect');
          const target = rects[${rectIndex}];
          target.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: ${x},
            clientY: ${y},
          }));
        })()
      `);
      await cdp.waitFor(`!!document.querySelector('.briss-context-menu')`);
      return cdp.evaluate(`
        (() => {
          const menu = document.querySelector('.briss-context-menu');
          const r = menu.getBoundingClientRect();
          const items = Array.from(menu.querySelectorAll('.context-item')).map((el) => {
            const ir = el.getBoundingClientRect();
            return {
              text: el.textContent.trim(),
              left: ir.left,
              top: ir.top,
              right: ir.right,
              bottom: ir.bottom,
            };
          });
          return {
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
            items,
          };
        })()
      `);
    };

    // 1. At 75% zoom, right-click near bottom-right corner (1250, 700)
    const menu75 = await openMenuNearBottomRight(1, 1250, 700);
    assert.ok(menu75.left >= CONTEXT_MENU_MARGIN, `Expected left >= 8, got ${menu75.left}`);
    assert.ok(menu75.top >= CONTEXT_MENU_MARGIN, `Expected top >= 8, got ${menu75.top}`);
    assert.ok(menu75.right <= menu75.viewportWidth - CONTEXT_MENU_MARGIN + 0.5, `Expected right <= ${menu75.viewportWidth - 8}, got ${menu75.right}`);
    assert.ok(menu75.bottom <= menu75.viewportHeight - CONTEXT_MENU_MARGIN + 0.5, `Expected bottom <= ${menu75.viewportHeight - 8}, got ${menu75.bottom}`);
    assert.equal(menu75.items.length, 4);
    for (const item of menu75.items) {
      assert.ok(item.right <= menu75.viewportWidth - CONTEXT_MENU_MARGIN + 0.5, `Item "${item.text}" overflows right`);
      assert.ok(item.bottom <= menu75.viewportHeight - CONTEXT_MENU_MARGIN + 0.5, `Item "${item.text}" overflows bottom`);
    }

    // 2. Right-clicking a second crop box while menu is already open updates position and clamps immediately
    const menuSecondBox = await openMenuNearBottomRight(0, 1270, 300);
    assert.ok(menuSecondBox.left >= CONTEXT_MENU_MARGIN);
    assert.ok(menuSecondBox.right <= menuSecondBox.viewportWidth - CONTEXT_MENU_MARGIN + 0.5);
    assert.ok(Math.abs(menuSecondBox.top - 300) <= 1, `Expected top near 300, got ${menuSecondBox.top}`);

    // 3. Clicking an action (Split Vertically) still works
    await cdp.evaluate(`
      Array.from(document.querySelectorAll('.briss-context-menu .context-item'))
        .find((el) => el.textContent.includes('Split Vertically'))
        .click();
    `);
    await cdp.waitFor(`
      !document.querySelector('.briss-context-menu') &&
      document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect').length === 2
    `);

    // 4. Zoom to 105% (three '+' presses from 75%) and verify clamping + workspace scroll dismissal
    for (let i = 0; i < 3; i++) {
      await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));`);
    }
    await cdp.waitFor(`document.querySelector('.toolbar-zoom-text')?.textContent.includes('105%')`);

    const menu105 = await openMenuNearBottomRight(0, 1265, 705);
    assert.ok(menu105.left >= CONTEXT_MENU_MARGIN);
    assert.ok(menu105.top >= CONTEXT_MENU_MARGIN);
    assert.ok(menu105.right <= menu105.viewportWidth - CONTEXT_MENU_MARGIN + 0.5);
    assert.ok(menu105.bottom <= menu105.viewportHeight - CONTEXT_MENU_MARGIN + 0.5);

    // Scrolling .briss-workspace-area closes the context menu
    await cdp.evaluate(`
      (() => {
        const ws = document.querySelector('.briss-workspace-area');
        ws.scrollTop = 120;
        ws.scrollLeft = 60;
      })()
    `);
    await cdp.waitFor(`!document.querySelector('.briss-context-menu')`);

    // 5. Zoom change closes the context menu
    await openMenuNearBottomRight(0, 500, 300);
    await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true }));`);
    await cdp.waitFor(`!document.querySelector('.briss-context-menu')`);

    // 6. Window resize closes the context menu
    await openMenuNearBottomRight(0, 500, 300);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1100,
      height: 640,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.waitFor(`!document.querySelector('.briss-context-menu')`);

    // 7. Tiny viewport: menu stays inside viewport with overflow-y: auto and internal scroll does NOT close it
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 190,
      height: 110,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const tinyMenu = await openMenuNearBottomRight(0, 180, 100);
    assert.ok(tinyMenu.left >= CONTEXT_MENU_MARGIN - 0.5, `Tiny left: ${tinyMenu.left}`);
    assert.ok(tinyMenu.top >= CONTEXT_MENU_MARGIN - 0.5, `Tiny top: ${tinyMenu.top}`);
    assert.ok(tinyMenu.right <= tinyMenu.viewportWidth - CONTEXT_MENU_MARGIN + 0.5, `Tiny right: ${tinyMenu.right}`);
    assert.ok(tinyMenu.bottom <= tinyMenu.viewportHeight - CONTEXT_MENU_MARGIN + 0.5, `Tiny bottom: ${tinyMenu.bottom}`);

    const afterInternalScroll = await cdp.evaluate(`
      (() => {
        const menu = document.querySelector('.briss-context-menu');
        menu.scrollTop = 24;
        menu.dispatchEvent(new Event('scroll'));
        return {
          stillOpen: !!document.querySelector('.briss-context-menu'),
          scrollTop: menu.scrollTop,
          scrollHeight: menu.scrollHeight,
          clientHeight: menu.clientHeight,
        };
      })()
    `);
    assert.equal(afterInternalScroll.stillOpen, true);
    assert.ok(afterInternalScroll.scrollHeight > afterInternalScroll.clientHeight, 'Expected menu to be scrollable on tiny viewport');
  } finally {
    if (cdp) cdp.close();
    if (chrome.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          chrome.kill('SIGKILL');
          resolve();
        }, 3000);
        chrome.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        chrome.kill('SIGTERM');
      });
    }
    await server.close();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5 });
  }
});
