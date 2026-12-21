import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

async function createSamplePdf(filePath) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i++) {
    const page = doc.addPage([600, 800]);
    page.drawText(`Regression Test Page ${i}`, { x: 80, y: 700, size: 22, font, color: rgb(0, 0, 0) });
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
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Timed out waiting for: ${expression}`);
  }

  close() {
    this.ws.close();
  }
}

test('Reset All to 1 Rectangle keeps surviving box selected and single-box Delete Rectangle closes context menu', async (t) => {
  const chromeBin = await findChrome();
  if (!chromeBin) {
    t.skip('No Chrome/Chromium binary found (set CHROME_PATH to run browser test)');
    return;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'briss-reset-ctx-'));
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
      '--window-size=1280,800',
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

    await cdp.waitFor('document.readyState === "complete" && !!document.querySelector(\'input[type="file"]\')');

    // Load PDF and confirm the Exclude Pages pre-load modal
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
      document.querySelectorAll('.briss-crop-rect.selected').length === 1
    `);

    // 1. Add a second rectangle to the active cluster (selects the new 2nd rectangle)
    await cdp.evaluate(`document.querySelector('button[title="Add a new crop rectangle"]').click()`);
    await cdp.waitFor(`
      document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect').length === 2
    `);

    // 2. Open Crop Dialog and trigger Reset All to 1 Rectangle
    await cdp.evaluate(`document.querySelector('button[title="Crop and Save PDF"]').click()`);
    await cdp.waitFor(`!!document.querySelector('.btn-warn-reset')`);
    await cdp.evaluate(`document.querySelector('.btn-warn-reset').click()`);
    await cdp.waitFor(`!document.querySelector('.btn-warn-reset')`);
    await cdp.evaluate(`document.querySelector('.dialog-close-x').click()`);
    await cdp.waitFor(`!document.querySelector('.briss-dialog')`);

    // 3. Verify surviving rectangle is selected and responsive to ArrowRight and Split 2-Col
    const afterReset = await cdp.evaluate(`
      (() => {
        const rects = document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect');
        const selectedRects = document.querySelectorAll('.briss-crop-rect.selected');
        const splitBtn = document.querySelector('button[title^="Split selected rectangle"]');
        return {
          clusterRectCount: rects.length,
          selectedCount: selectedRects.length,
          splitDisabled: splitBtn ? splitBtn.disabled : null,
          leftBefore: selectedRects[0] ? parseFloat(selectedRects[0].style.left) : null,
        };
      })()
    `);
    assert.equal(afterReset.clusterRectCount, 1);
    assert.equal(afterReset.selectedCount, 1);
    assert.equal(afterReset.splitDisabled, false);
    assert.notEqual(afterReset.leftBefore, null);

    // Nudge with ArrowRight
    await cdp.evaluate(`
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    `);
    await cdp.waitFor(`
      (() => {
        const sel = document.querySelector('.briss-crop-rect.selected');
        return !!sel && parseFloat(sel.style.left) > ${afterReset.leftBefore};
      })()
    `);

    // Split 2-Col acts on the surviving rectangle
    await cdp.evaluate(`document.querySelector('button[title^="Split selected rectangle"]').click()`);
    await cdp.waitFor(`
      document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect').length === 2 &&
      document.querySelectorAll('.briss-crop-rect.selected').length === 1
    `);

    // 4. Multi-box deletion via context menu deletes target box, selects remaining box, and closes menu
    await cdp.evaluate(`
      (() => {
        const rects = document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect');
        const target = rects[1];
        const r = target.getBoundingClientRect();
        target.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: r.left + 20,
          clientY: r.top + 20,
        }));
      })()
    `);
    await cdp.waitFor(`!!document.querySelector('.briss-context-menu')`);

    const multiDeleteItemState = await cdp.evaluate(`
      (() => {
        const item = Array.from(document.querySelectorAll('.briss-context-menu .context-item'))
          .find((el) => el.textContent.includes('Delete Rectangle'));
        return {
          disabledClass: item.classList.contains('disabled'),
          ariaDisabled: item.getAttribute('aria-disabled'),
        };
      })()
    `);
    assert.equal(multiDeleteItemState.disabledClass, false);
    assert.equal(multiDeleteItemState.ariaDisabled, 'false');

    await cdp.evaluate(`
      Array.from(document.querySelectorAll('.briss-context-menu .context-item'))
        .find((el) => el.textContent.includes('Delete Rectangle'))
        .click();
    `);
    await cdp.waitFor(`
      !document.querySelector('.briss-context-menu') &&
      document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect').length === 1 &&
      document.querySelectorAll('.briss-crop-rect.selected').length === 1
    `);

    // 5. Multi-box deletion via inline delete button ('✕') still removes target box and selects remaining box
    await cdp.evaluate(`document.querySelector('button[title="Add a new crop rectangle"]').click()`);
    await cdp.waitFor(`
      document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect').length === 2
    `);
    await cdp.evaluate(`
      document.querySelectorAll('.briss-cluster-card:first-child .rect-btn-delete')[1].click();
    `);
    await cdp.waitFor(`
      document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect').length === 1 &&
      document.querySelectorAll('.briss-crop-rect.selected').length === 1
    `);

    // 6. Single-box context menu: Delete Rectangle is disabled and clicking it closes the menu
    await cdp.evaluate(`
      (() => {
        const rect = document.querySelector('.briss-cluster-card:first-child .briss-crop-rect');
        const r = rect.getBoundingClientRect();
        rect.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: r.left + 20,
          clientY: r.top + 20,
        }));
      })()
    `);
    await cdp.waitFor(`!!document.querySelector('.briss-context-menu')`);

    const singleDeleteItemState = await cdp.evaluate(`
      (() => {
        const item = Array.from(document.querySelectorAll('.briss-context-menu .context-item'))
          .find((el) => el.textContent.includes('Delete Rectangle'));
        return {
          disabledClass: item.classList.contains('disabled'),
          ariaDisabled: item.getAttribute('aria-disabled'),
        };
      })()
    `);
    assert.equal(singleDeleteItemState.disabledClass, true);
    assert.equal(singleDeleteItemState.ariaDisabled, 'true');

    await cdp.evaluate(`
      Array.from(document.querySelectorAll('.briss-context-menu .context-item'))
        .find((el) => el.textContent.includes('Delete Rectangle'))
        .click();
    `);
    await cdp.waitFor(`!document.querySelector('.briss-context-menu')`);

    const finalState = await cdp.evaluate(`
      ({
        clusterRectCount: document.querySelectorAll('.briss-cluster-card:first-child .briss-crop-rect').length,
        selectedCount: document.querySelectorAll('.briss-crop-rect.selected').length,
        contextMenuVisible: !!document.querySelector('.briss-context-menu'),
      })
    `);
    assert.equal(finalState.clusterRectCount, 1);
    assert.equal(finalState.selectedCount, 1);
    assert.equal(finalState.contextMenuVisible, false);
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
