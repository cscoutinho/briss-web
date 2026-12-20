import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import pdfjsPkg from 'pdfjs-dist/legacy/build/pdf.js';
import { exportCroppedPdf } from './src/utils/pdfEngine.js';

const PDF_PADDING = Buffer.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41,
  0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

function rc4(key, data) {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const out = Buffer.alloc(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

function md5(buf) {
  return crypto.createHash('md5').update(buf).digest();
}

function padPassword(pw) {
  const b = Buffer.from(pw, 'latin1');
  if (b.length >= 32) return b.subarray(0, 32);
  return Buffer.concat([b, PDF_PADDING.subarray(0, 32 - b.length)]);
}

/**
 * Creates a valid RC4-40 permissions-encrypted PDF (empty user password, owner password set).
 * Draws dark rectangles and text on both left and right halves so single-box and 2-col splits
 * both contain verifiable ink.
 */
function createRc4EncryptedPdf({
  pages = [
    { width: 600, height: 800, rotate: 0, text: 'Hello Encrypted World' },
    { width: 600, height: 800, rotate: 90, text: 'Rotated Encrypted Page' },
  ],
  ownerPassword = 'owner',
  userPassword = '',
  permissions = -44,
} = {}) {
  const fileId = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  const ownerKey = md5(padPassword(ownerPassword)).subarray(0, 5);
  const O = rc4(ownerKey, padPassword(userPassword));

  const pBuf = Buffer.alloc(4);
  pBuf.writeInt32LE(permissions, 0);
  const encKey = md5(Buffer.concat([padPassword(userPassword), O, pBuf, fileId])).subarray(0, 5);
  const U = rc4(encKey, PDF_PADDING);

  // Object layout:
  // 1: Catalog
  // 2: Pages
  // 3: Font
  // 4: Encrypt
  // Then for each page i: pageObj = 5 + i*2, contentObj = 6 + i*2
  const fontObjNum = 3;
  const encryptObjNum = 4;
  const pageObjNums = pages.map((_, idx) => 5 + idx * 2);
  const totalObjs = 5 + pages.length * 2;

  const chunks = [];
  const offsets = new Array(totalObjs).fill(0);
  const pushStr = (s) => chunks.push(Buffer.from(s, 'latin1'));
  const curLen = () => chunks.reduce((a, b) => a + b.length, 0);

  pushStr('%PDF-1.4\n');

  offsets[1] = curLen();
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = curLen();
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);

  offsets[fontObjNum] = curLen();
  pushStr(`${fontObjNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

  offsets[encryptObjNum] = curLen();
  pushStr(
    `${encryptObjNum} 0 obj\n<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${permissions} >>\nendobj\n`
  );

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageObj = 5 + i * 2;
    const contentObj = 6 + i * 2;
    const rotateEntry = p.rotate ? ` /Rotate ${p.rotate}` : '';

    offsets[pageObj] = curLen();
    pushStr(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.width} ${p.height}]${rotateEntry} /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`
    );

    // Draw dark ink on both left and right halves plus text
    const rawStream = Buffer.from(
      [
        '0 0 0 rg',
        '80 350 180 120 re f',
        '340 350 180 120 re f',
        `BT /F1 24 Tf 72 680 Td (${p.text}) Tj ET`,
      ].join('\n') + '\n',
      'latin1'
    );
    const objKey = md5(Buffer.concat([encKey, Buffer.from([contentObj & 255, (contentObj >> 8) & 255, 0, 0, 0])])).subarray(0, 10);
    const encStream = rc4(objKey, rawStream);

    offsets[contentObj] = curLen();
    pushStr(`${contentObj} 0 obj\n<< /Length ${encStream.length} >>\nstream\n`);
    chunks.push(encStream);
    pushStr('\nendstream\nendobj\n');
  }

  const xrefOffset = curLen();
  pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
  for (let i = 1; i < totalObjs; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R /Encrypt ${encryptObjNum} 0 R /ID [<${fileId.toString('hex')}> <${fileId.toString('hex')}>] >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
  return new Uint8Array(Buffer.concat(chunks));
}

async function createUnencryptedPdf(filePath, text = 'Selectable Unencrypted Vector Text') {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.drawText(text, { x: 80, y: 680, size: 22, font, color: rgb(0, 0, 0) });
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
      // try next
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

  async waitFor(expression, timeoutMs = 15000) {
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

test('exportCroppedPdf rejects encrypted PDF bytes when pdfJsDoc is not provided', async () => {
  const encryptedBytes = createRc4EncryptedPdf();

  // Case A: isEncrypted omitted (auto-detected via pdf-lib)
  await assert.rejects(
    () =>
      exportCroppedPdf({
        rawBytes: encryptedBytes,
        clusters: [{ id: 'c1', boxes: [{ x: 0.1, y: 0.1, width: 0.8, height: 0.8 }] }],
        pageAssignments: { 1: 'c1', 2: 'c1' },
      }),
    /encrypted/i
  );

  // Case B: isEncrypted explicitly true without pdfJsDoc
  await assert.rejects(
    () =>
      exportCroppedPdf({
        rawBytes: encryptedBytes,
        isEncrypted: true,
        clusters: [{ id: 'c1', boxes: [{ x: 0.1, y: 0.1, width: 0.8, height: 0.8 }] }],
        pageAssignments: { 1: 'c1', 2: 'c1' },
      }),
    /encrypted/i
  );
});

test('Encrypted PDF shows warning in CropDialog and exports valid unencrypted rasterized PDFs in single-box and 2-col split modes', async (t) => {
  const chromeBin = await findChrome();
  if (!chromeBin) {
    t.skip('No Chrome/Chromium binary found (set CHROME_PATH to run browser test)');
    return;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'briss-encrypted-export-'));
  const encryptedPdfPath = path.join(tmpDir, 'protected_paper.pdf');
  const unencryptedPdfPath = path.join(tmpDir, 'plain_paper.pdf');
  await fs.writeFile(encryptedPdfPath, createRc4EncryptedPdf());
  await createUnencryptedPdf(unencryptedPdfPath, 'Selectable Unencrypted Vector Text');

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
      '--window-size=1280,820',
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
      height: 820,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.waitFor('document.readyState === "complete" && !!document.querySelector(\'input[type="file"]\')');

    // Intercept Blob creation and anchor downloads so we can inspect the exact exported PDF bytes
    await cdp.evaluate(`
      window.__downloads = [];
      window.__blobMap = new Map();
      const origCreateObjectURL = URL.createObjectURL;
      URL.createObjectURL = function (blob) {
        const url = origCreateObjectURL.call(this, blob);
        window.__blobMap.set(url, blob);
        return url;
      };
      const origRevokeObjectURL = URL.revokeObjectURL;
      URL.revokeObjectURL = function (url) {
        return origRevokeObjectURL.call(this, url);
      };
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function (...args) {
        if (this.download) {
          const blob = window.__blobMap.get(this.href);
          const entry = { fileName: this.download, base64: null, ready: false };
          window.__downloads.push(entry);
          if (blob) {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = String(reader.result || '');
              entry.base64 = res.split(',')[1] || '';
              entry.ready = true;
            };
            reader.readAsDataURL(blob);
          } else {
            entry.ready = true;
          }
          return;
        }
        return origClick.apply(this, args);
      };
    `);

    async function loadPdfFile(pdfPath) {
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
          return !!btn && !btn.disabled && !!document.querySelector('.briss-overlay-canvas');
        })()
      `);
    }

    async function openCropDialog() {
      await cdp.evaluate(`document.querySelector('button[title="Crop and Save PDF"]').click()`);
      await cdp.waitFor(`!!document.querySelector('.briss-dialog input.dialog-input')`);
    }

    async function captureScreenshot(outPath) {
      if (!process.env.CAPTURE_SCREENSHOTS) return;
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(outPath, Buffer.from(data, 'base64'));
    }

    async function confirmCropAndReadBytes() {
      const before = await cdp.evaluate(`window.__downloads.length`);
      await cdp.evaluate(`document.querySelector('.briss-dialog button.btn-primary').click()`);
      await cdp.waitFor(
        `window.__downloads.length > ${before} && window.__downloads[window.__downloads.length - 1].ready`,
        20000
      );
      const { fileName, base64 } = await cdp.evaluate(`window.__downloads[window.__downloads.length - 1]`);
      return { fileName, bytes: new Uint8Array(Buffer.from(base64, 'base64')) };
    }

    // 1. Load RC4-40 permissions-encrypted PDF (2 pages: 0-deg and 90-deg)
    await loadPdfFile(encryptedPdfPath);
    await openCropDialog();

    const encryptedBannerText = await cdp.evaluate(
      `document.querySelector('.dialog-encrypted-warning')?.textContent || ''`
    );
    assert.ok(encryptedBannerText.length > 0, 'Expected .dialog-encrypted-warning to be visible for encrypted PDF');
    assert.match(encryptedBannerText, /rasterized/i);
    assert.match(encryptedBannerText, /text selection/i);

    await captureScreenshot('/tmp/crop-dialog-encrypted.png');

    // Export in single-box mode
    const singleExport = await confirmCropAndReadBytes();
    assert.equal(singleExport.fileName, 'protected_paper_cropped.pdf');
    assert.ok(singleExport.bytes.length > 500, 'Exported single-box rasterized PDF should be non-empty');

    // Verify exported single-box PDF with pdf-lib AND pdfjs-dist
    const singleLibDoc = await PDFDocument.load(singleExport.bytes);
    assert.equal(singleLibDoc.isEncrypted, false, 'Exported PDF must be unencrypted');
    assert.equal(singleLibDoc.getPageCount(), 2, 'Single-box export should have 2 pages');
    // Page 1 (600x800, rot 0) should be portrait; Page 2 (600x800, rot 90 -> visual 800x600) should be landscape
    const p1Size = singleLibDoc.getPage(0).getSize();
    const p2Size = singleLibDoc.getPage(1).getSize();
    assert.ok(p1Size.height > p1Size.width, `Page 1 should be portrait, got ${p1Size.width}x${p1Size.height}`);
    assert.ok(p2Size.width > p2Size.height, `Rotated Page 2 should be landscape, got ${p2Size.width}x${p2Size.height}`);

    const singlePdfJs = await pdfjsPkg.getDocument({ data: singleExport.bytes.slice(0), verbosity: 0 }).promise;
    assert.equal(singlePdfJs.numPages, 2);
    assert.equal(await singlePdfJs.getPermissions(), null, 'Exported PDF should have no encryption permissions');

    // Verify rendered ink pixels in browser via PDF.js on the exported PDF
    const singleInkCheck = await cdp.evaluate(`(async () => {
      const b64 = ${JSON.stringify(Buffer.from(singleExport.bytes).toString('base64'))};
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const { loadPdf, renderPageToCanvas } = await import('/src/utils/pdfEngine.js');
      const loaded = await loadPdf(bytes);
      const canvas = await renderPageToCanvas(loaded.pdfJsDoc, 1, 1.0);
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let darkPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) darkPixels++;
      }
      return { isEncrypted: loaded.isEncrypted, numPages: loaded.numPages, darkPixels };
    })()`);
    assert.equal(singleInkCheck.isEncrypted, false);
    assert.equal(singleInkCheck.numPages, 2);
    assert.ok(singleInkCheck.darkPixels > 500, `Expected visible dark ink pixels in exported page, got ${singleInkCheck.darkPixels}`);

    // 2. Split into 2 columns (multi-box mode) and export encrypted PDF
    await cdp.evaluate(`
      Array.from(document.querySelectorAll('.briss-toolbar button'))
        .find((b) => b.textContent.includes('Split 2-Col'))
        .click();
    `);
    await openCropDialog();

    const hasBothWarnings = await cdp.evaluate(
      `Boolean(document.querySelector('.dialog-encrypted-warning') && document.querySelector('.dialog-multibox-warning'))`
    );
    assert.equal(hasBothWarnings, true, 'Expected both encrypted and multi-box warnings in 2-col split mode');
    await captureScreenshot('/tmp/crop-dialog-encrypted-multibox.png');

    const multiExport = await confirmCropAndReadBytes();
    const multiLibDoc = await PDFDocument.load(multiExport.bytes);
    assert.equal(multiLibDoc.isEncrypted, false, 'Multi-box exported PDF must be unencrypted');
    // Cluster 1 (page 1) was split into 2 boxes; cluster 2 (page 2, rotated -> separate cluster) has 1 box => 3 output pages
    assert.ok(multiLibDoc.getPageCount() >= 3, `Expected at least 3 output pages after 2-col split, got ${multiLibDoc.getPageCount()}`);

    const multiPdfJs = await pdfjsPkg.getDocument({ data: multiExport.bytes.slice(0), verbosity: 0 }).promise;
    assert.equal(multiPdfJs.numPages, multiLibDoc.getPageCount());
    assert.equal(await multiPdfJs.getPermissions(), null);

    // 3. Load unencrypted PDF -> no encryption warning, lossless vector text preserved
    await loadPdfFile(unencryptedPdfPath);
    await openCropDialog();

    const unencryptedBannerExists = await cdp.evaluate(
      `Boolean(document.querySelector('.dialog-encrypted-warning'))`
    );
    assert.equal(unencryptedBannerExists, false, 'Unencrypted PDF must not display encrypted warning banner');
    await captureScreenshot('/tmp/crop-dialog-unencrypted.png');

    const plainExport = await confirmCropAndReadBytes();
    const plainPdfJs = await pdfjsPkg.getDocument({ data: plainExport.bytes.slice(0), verbosity: 0 }).promise;
    const plainPage1 = await plainPdfJs.getPage(1);
    const plainText = (await plainPage1.getTextContent()).items.map((item) => item.str).join(' ');
    assert.match(
      plainText,
      /Selectable Unencrypted Vector Text/,
      `Unencrypted PDF must preserve lossless selectable text, got: ${plainText}`
    );

    // 4. Verify progress reporting on rasterized export goes smoothly from >0 to 100
    const progressValues = await cdp.evaluate(`(async () => {
      const b64 = ${JSON.stringify(Buffer.from(createRc4EncryptedPdf()).toString('base64'))};
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const { loadPdf, exportCroppedPdf } = await import('/src/utils/pdfEngine.js');
      const loaded = await loadPdf(bytes);
      const progress = [];
      await exportCroppedPdf({
        rawBytes: loaded.rawBytes,
        pdfJsDoc: loaded.pdfJsDoc,
        isEncrypted: loaded.isEncrypted,
        clusters: [{
          id: 'c1',
          boxes: [
            { x: 0.05, y: 0.05, width: 0.45, height: 0.9, order: 0 },
            { x: 0.5, y: 0.05, width: 0.45, height: 0.9, order: 1 },
          ],
        }],
        pageAssignments: { 1: 'c1', 2: 'c1' },
        safetyPaddingPoints: 4,
        onProgress: (p) => progress.push(p),
      });
      return { isEncrypted: loaded.isEncrypted, progress };
    })()`);
    assert.equal(progressValues.isEncrypted, true);
    assert.deepEqual(progressValues.progress, [25, 50, 75, 100]);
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
