import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

async function createSamplePdf(filePath, label) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i++) {
    const page = doc.addPage([600, 800]);
    page.drawText(`${label} Page ${i}`, { x: 80, y: 700, size: 22, font, color: rgb(0, 0, 0) });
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

test('CropDialog syncs default output filename across loads, edits, and reopens', async (t) => {
  const chromeBin = await findChrome();
  if (!chromeBin) {
    t.skip('No Chrome/Chromium binary found (set CHROME_PATH to run browser test)');
    return;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'briss-crop-dialog-'));
  const firstPdf = path.join(tmpDir, 'standard_book.pdf');
  const secondPdf = path.join(tmpDir, 'SECOND_DOC.PDF');
  const noExtPdf = path.join(tmpDir, 'notes_scan');
  await Promise.all([
    createSamplePdf(firstPdf, 'Standard Book'),
    createSamplePdf(secondPdf, 'Second Doc'),
    createSamplePdf(noExtPdf, 'Notes Scan'),
  ]);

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

    // Intercept anchor downloads so we can assert the exact filename passed to link.download
    await cdp.evaluate(`
      window.__downloads = [];
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function (...args) {
        if (this.download) {
          window.__downloads.push(this.download);
          return;
        }
        return origClick.apply(this, args);
      };
    `);

    async function loadPdf(pdfPath) {
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: 'input[type="file"]',
      });
      await cdp.send('DOM.setFileInputFiles', { nodeId, files: [pdfPath] });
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
        (() => {
          const btn = document.querySelector('button[title="Crop and Save PDF"]');
          return !!btn && !btn.disabled;
        })()
      `);
    }

    async function openCropDialog() {
      await cdp.evaluate(`document.querySelector('button[title="Crop and Save PDF"]').click()`);
      await cdp.waitFor(`!!document.querySelector('.briss-dialog input.dialog-input')`);
    }

    async function getDialogFilename() {
      return cdp.evaluate(`document.querySelector('.briss-dialog input.dialog-input').value`);
    }

    async function setDialogFilename(value) {
      await cdp.evaluate(`
        (() => {
          const input = document.querySelector('.briss-dialog input.dialog-input');
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(value)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
        })()
      `);
    }

    async function confirmCropAndGetDownload() {
      const before = await cdp.evaluate(`window.__downloads.length`);
      await cdp.evaluate(`document.querySelector('.briss-dialog button.btn-primary').click()`);
      await cdp.waitFor(`window.__downloads.length > ${before}`);
      return cdp.evaluate(`window.__downloads[window.__downloads.length - 1]`);
    }

    // 1. Load standard_book.pdf and open CropDialog -> shows standard_book_cropped.pdf
    await loadPdf(firstPdf);
    await openCropDialog();
    assert.equal(await getDialogFilename(), 'standard_book_cropped.pdf');
    assert.equal(await confirmCropAndGetDownload(), 'standard_book_cropped.pdf');

    // 2. Reopen dialog, manually edit output filename, and export -> preserves manual edit
    await openCropDialog();
    assert.equal(await getDialogFilename(), 'standard_book_cropped.pdf');
    await setDialogFilename('custom_book_export.pdf');
    assert.equal(await getDialogFilename(), 'custom_book_export.pdf');
    assert.equal(await confirmCropAndGetDownload(), 'custom_book_export.pdf');

    // 3. Reopen dialog -> resets to active file default; clearing input falls back to default
    await openCropDialog();
    assert.equal(await getDialogFilename(), 'standard_book_cropped.pdf');
    await setDialogFilename('   ');
    assert.equal(await confirmCropAndGetDownload(), 'standard_book_cropped.pdf');

    // 4. Switch to a second PDF with uppercase .PDF extension -> strips .PDF cleanly
    await loadPdf(secondPdf);
    await openCropDialog();
    assert.equal(await getDialogFilename(), 'SECOND_DOC_cropped.pdf');
    assert.equal(await confirmCropAndGetDownload(), 'SECOND_DOC_cropped.pdf');

    // 5. Switch to a PDF without .pdf extension -> appends _cropped.pdf without error
    await loadPdf(noExtPdf);
    await openCropDialog();
    assert.equal(await getDialogFilename(), 'notes_scan_cropped.pdf');
    assert.equal(await confirmCropAndGetDownload(), 'notes_scan_cropped.pdf');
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
