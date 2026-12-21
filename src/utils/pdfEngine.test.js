import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees } from 'pdf-lib';
import {
  generateCompositeOverlay,
  detectContentBounds,
  exportCroppedPdf,
} from './pdfEngine.js';

function parseHexColor(color) {
  if (typeof color !== 'string') return [0, 0, 0, 255];
  const hex = color.trim().toLowerCase();
  if (hex === '#ffffff' || hex === '#fff' || hex === 'white') return [255, 255, 255, 255];
  if (hex === '#000000' || hex === '#000' || hex === 'black') return [0, 0, 0, 255];
  if (/^#[0-9a-f]{6}$/.test(hex)) {
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
      255,
    ];
  }
  return [0, 0, 0, 255];
}

/**
 * Software 2D canvas mock that faithfully implements resizing, fillRect,
 * clearRect, source-over/darken compositing, scaled drawImage, and getImageData.
 */
function createMockCanvas() {
  let _width = 0;
  let _height = 0;
  let pixels = new Uint8ClampedArray(0);
  let resizeCount = 0;
  const drawCalls = [];

  const realloc = () => {
    pixels = new Uint8ClampedArray(Math.max(0, _width) * Math.max(0, _height) * 4);
  };

  const stateStack = [];
  const ctx = {
    fillStyle: '#000000',
    globalCompositeOperation: 'source-over',
    globalAlpha: 1.0,
    save() {
      stateStack.push({
        fillStyle: this.fillStyle,
        globalCompositeOperation: this.globalCompositeOperation,
        globalAlpha: this.globalAlpha,
      });
    },
    restore() {
      const prev = stateStack.pop();
      if (prev) {
        this.fillStyle = prev.fillStyle;
        this.globalCompositeOperation = prev.globalCompositeOperation;
        this.globalAlpha = prev.globalAlpha;
      }
    },
    clearRect(x, y, w, h) {
      const x0 = Math.max(0, Math.floor(x));
      const y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(_width, Math.ceil(x + w));
      const y1 = Math.min(_height, Math.ceil(y + h));
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const idx = (py * _width + px) * 4;
          pixels[idx] = 0;
          pixels[idx + 1] = 0;
          pixels[idx + 2] = 0;
          pixels[idx + 3] = 0;
        }
      }
    },
    fillRect(x, y, w, h) {
      const [r, g, b, a] = parseHexColor(this.fillStyle);
      const x0 = Math.max(0, Math.floor(x));
      const y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(_width, Math.ceil(x + w));
      const y1 = Math.min(_height, Math.ceil(y + h));
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const idx = (py * _width + px) * 4;
          pixels[idx] = r;
          pixels[idx + 1] = g;
          pixels[idx + 2] = b;
          pixels[idx + 3] = a;
        }
      }
    },
    drawImage(srcCanvas, ...args) {
      let sx = 0;
      let sy = 0;
      let sw = srcCanvas.width;
      let sh = srcCanvas.height;
      let dx = 0;
      let dy = 0;
      let dw = srcCanvas.width;
      let dh = srcCanvas.height;

      if (args.length === 2) {
        [dx, dy] = args;
      } else if (args.length === 4) {
        [dx, dy, dw, dh] = args;
      } else if (args.length === 8) {
        [sx, sy, sw, sh, dx, dy, dw, dh] = args;
      }

      drawCalls.push({
        sx,
        sy,
        sw,
        sh,
        dx,
        dy,
        dw,
        dh,
        srcWidth: srcCanvas.width,
        srcHeight: srcCanvas.height,
        compositeOp: this.globalCompositeOperation,
        alpha: this.globalAlpha,
      });

      const srcData = srcCanvas.getContext('2d').getImageData(0, 0, srcCanvas.width, srcCanvas.height).data;
      const dx0 = Math.max(0, Math.floor(dx));
      const dy0 = Math.max(0, Math.floor(dy));
      const dx1 = Math.min(_width, Math.ceil(dx + dw));
      const dy1 = Math.min(_height, Math.ceil(dy + dh));
      const alpha = this.globalAlpha;
      const op = this.globalCompositeOperation;

      for (let py = dy0; py < dy1; py++) {
        const srcY = Math.min(
          srcCanvas.height - 1,
          Math.max(0, Math.floor(sy + ((py - dy) / dh) * sh))
        );
        for (let px = dx0; px < dx1; px++) {
          const srcX = Math.min(
            srcCanvas.width - 1,
            Math.max(0, Math.floor(sx + ((px - dx) / dw) * sw))
          );
          const sIdx = (srcY * srcCanvas.width + srcX) * 4;
          const dIdx = (py * _width + px) * 4;

          const sr = srcData[sIdx];
          const sg = srcData[sIdx + 1];
          const sb = srcData[sIdx + 2];
          const sa = (srcData[sIdx + 3] / 255) * alpha;

          const dr = pixels[dIdx];
          const dg = pixels[dIdx + 1];
          const db = pixels[dIdx + 2];

          if (op === 'darken') {
            const mr = Math.min(sr, dr);
            const mg = Math.min(sg, dg);
            const mb = Math.min(sb, db);
            pixels[dIdx] = Math.round(dr * (1 - sa) + mr * sa);
            pixels[dIdx + 1] = Math.round(dg * (1 - sa) + mg * sa);
            pixels[dIdx + 2] = Math.round(db * (1 - sa) + mb * sa);
            pixels[dIdx + 3] = 255;
          } else {
            pixels[dIdx] = Math.round(dr * (1 - sa) + sr * sa);
            pixels[dIdx + 1] = Math.round(dg * (1 - sa) + sg * sa);
            pixels[dIdx + 2] = Math.round(db * (1 - sa) + sb * sa);
            pixels[dIdx + 3] = 255;
          }
        }
      }
    },
    getImageData(x, y, w, h) {
      if (x === 0 && y === 0 && w === _width && h === _height) {
        return { data: new Uint8ClampedArray(pixels), width: w, height: h };
      }
      const out = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          const sx = x + col;
          const sy = y + row;
          if (sx >= 0 && sx < _width && sy >= 0 && sy < _height) {
            const sIdx = (sy * _width + sx) * 4;
            const dIdx = (row * w + col) * 4;
            out[dIdx] = pixels[sIdx];
            out[dIdx + 1] = pixels[sIdx + 1];
            out[dIdx + 2] = pixels[sIdx + 2];
            out[dIdx + 3] = pixels[sIdx + 3];
          }
        }
      }
      return { data: out, width: w, height: h };
    },
  };

  return {
    get width() {
      return _width;
    },
    set width(val) {
      _width = Math.max(0, Math.floor(val));
      resizeCount++;
      realloc();
    },
    get height() {
      return _height;
    },
    set height(val) {
      _height = Math.max(0, Math.floor(val));
      resizeCount++;
      realloc();
    },
    getContext() {
      return ctx;
    },
    _meta: {
      get resizeCount() {
        return resizeCount;
      },
      drawCalls,
    },
  };
}

function createMockPdfDoc(pageSpecs) {
  return {
    async getPage(pageNumber) {
      const spec = pageSpecs[pageNumber - 1];
      if (!spec) throw new Error(`Missing mock page ${pageNumber}`);
      return {
        getViewport({ scale = 1 }) {
          return {
            width: spec.width * scale,
            height: spec.height * scale,
            scale,
            rotation: spec.rotation || 0,
          };
        },
        render({ canvasContext, viewport }) {
          if (spec.shouldFail) {
            return { promise: Promise.reject(new Error(`Render failure on page ${pageNumber}`)) };
          }
          const scale = viewport.scale;
          canvasContext.fillStyle = '#000000';
          for (const rect of spec.inkRects || []) {
            canvasContext.fillRect(
              rect.x * scale,
              rect.y * scale,
              rect.width * scale,
              rect.height * scale
            );
          }
          return { promise: Promise.resolve() };
        },
        cleanup() {},
      };
    },
  };
}

const originalDocument = globalThis.document;
let createdCanvases = [];

function installMockDocument() {
  createdCanvases = [];
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') {
        const canvas = createMockCanvas();
        createdCanvases.push(canvas);
        return canvas;
      }
      throw new Error(`Unexpected tag: ${tag}`);
    },
  };
}

afterEach(() => {
  if (originalDocument === undefined) {
    delete globalThis.document;
  } else {
    globalThis.document = originalDocument;
  }
  createdCanvases = [];
});

describe('generateCompositeOverlay, detectContentBounds, and exportCroppedPdf', () => {
  it('scales mixed-size pages (600x800 portrait + 800x600 landscape) into normalized composite space and preserves all content on export', async () => {
    installMockDocument();

    // Page 1: 600x800 portrait with centered body block
    // Page 2: 800x600 landscape with a right-edge figure (x=680..760) and bottom footer (y=480..540)
    const pdfDoc = createMockPdfDoc([
      {
        width: 600,
        height: 800,
        inkRects: [{ x: 60, y: 80, width: 480, height: 640 }],
      },
      {
        width: 800,
        height: 600,
        inkRects: [
          { x: 680, y: 120, width: 80, height: 180 }, // right-edge figure (nx = 0.85..0.95)
          { x: 100, y: 480, width: 600, height: 60 }, // bottom footer (ny = 0.80..0.90)
        ],
      },
    ]);

    const overlay = await generateCompositeOverlay({
      pdfDoc,
      pageNumbers: [1, 2],
      scale: 0.5,
      opacity: 0.85,
    });

    assert.equal(overlay.width, 300);
    assert.equal(overlay.height, 400);
    assert.equal(overlay.sampledCount, 2);
    assert.equal(overlay.totalInCluster, 2);

    // Verify composite drawImage scaled page 2 from (400x300) into (300x400)
    const compositeDrawCalls = overlay.canvas._meta.drawCalls;
    assert.equal(compositeDrawCalls.length, 2);
    assert.deepEqual(
      {
        sw: compositeDrawCalls[0].sw,
        sh: compositeDrawCalls[0].sh,
        dw: compositeDrawCalls[0].dw,
        dh: compositeDrawCalls[0].dh,
        compositeOp: compositeDrawCalls[0].compositeOp,
      },
      { sw: 300, sh: 400, dw: 300, dh: 400, compositeOp: 'source-over' }
    );
    assert.deepEqual(
      {
        sw: compositeDrawCalls[1].sw,
        sh: compositeDrawCalls[1].sh,
        dw: compositeDrawCalls[1].dw,
        dh: compositeDrawCalls[1].dh,
        compositeOp: compositeDrawCalls[1].compositeOp,
      },
      { sw: 400, sh: 300, dw: 300, dh: 400, compositeOp: 'darken' }
    );

    // Detect content bounds on the composite overlay
    const bounds = detectContentBounds(overlay.canvas, 0.035);
    assert.ok(bounds, 'detectContentBounds should return normalized bounds');
    assert.ok(bounds.x <= 0.1, `Expected bounds.x <= 0.1, got ${bounds.x}`);
    assert.ok(bounds.y <= 0.1, `Expected bounds.y <= 0.1, got ${bounds.y}`);
    assert.ok(
      bounds.x + bounds.width >= 0.95,
      `Expected right edge >= 0.95 to include page 2 right figure, got ${bounds.x + bounds.width}`
    );
    assert.ok(
      bounds.y + bounds.height >= 0.9,
      `Expected bottom edge >= 0.90 to include page 2 footer, got ${bounds.y + bounds.height}`
    );

    // Export a real mixed-size PDF with the detected normalized crop box
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage([600, 800]);
    sourcePdf.addPage([800, 600]);
    const rawBytes = await sourcePdf.save();

    const exportedBytes = await exportCroppedPdf({
      rawBytes,
      clusters: [{ id: 'single', boxes: [bounds] }],
      pageAssignments: { 1: 'single', 2: 'single' },
      safetyPaddingPoints: 0,
    });

    const exportedPdf = await PDFDocument.load(exportedBytes);
    const p1Crop = exportedPdf.getPage(0).getCropBox();
    const p2Crop = exportedPdf.getPage(1).getCropBox();

    // Page 1 (600x800): body block is x=60..540, visual y=80..720 -> PDF y=80..720
    assert.ok(p1Crop.x <= 60, `Page 1 crop left ${p1Crop.x} should include x=60`);
    assert.ok(p1Crop.x + p1Crop.width >= 540, `Page 1 crop right should include x=540`);
    assert.ok(p1Crop.y <= 80, `Page 1 crop bottom ${p1Crop.y} should include PDF y=80`);
    assert.ok(p1Crop.y + p1Crop.height >= 720, `Page 1 crop top should include PDF y=720`);

    // Page 2 (800x600): right figure is x=680..760, visual y=120..300 -> PDF y=300..480
    //                   footer is x=100..700, visual y=480..540 -> PDF y=60..120
    assert.ok(p2Crop.x <= 100, `Page 2 crop left ${p2Crop.x} should include footer x=100`);
    assert.ok(
      p2Crop.x + p2Crop.width >= 760,
      `Page 2 crop right ${p2Crop.x + p2Crop.width} should include right-edge figure x=760`
    );
    assert.ok(
      p2Crop.y <= 60,
      `Page 2 crop bottom ${p2Crop.y} should include footer PDF y=60`
    );
    assert.ok(
      p2Crop.y + p2Crop.height >= 480,
      `Page 2 crop top ${p2Crop.y + p2Crop.height} should include figure PDF y=480`
    );
  });

  it('preserves identical dimensions and compositing behavior for uniform-size clusters', async () => {
    installMockDocument();

    const pdfDoc = createMockPdfDoc([
      {
        width: 600,
        height: 800,
        inkRects: [{ x: 120, y: 160, width: 300, height: 400 }],
      },
      {
        width: 600,
        height: 800,
        inkRects: [{ x: 180, y: 240, width: 300, height: 400 }],
      },
    ]);

    const overlay = await generateCompositeOverlay({
      pdfDoc,
      pageNumbers: [1, 2],
      scale: 0.5,
      opacity: 0.85,
    });

    assert.equal(overlay.width, 300);
    assert.equal(overlay.height, 400);

    // Temporary pageCanvas (createdCanvases[1]) is initialized once (width+height = 2 sets) and never resized again
    const pageCanvas = createdCanvases[1];
    assert.equal(pageCanvas._meta.resizeCount, 2);

    const bounds = detectContentBounds(overlay.canvas, 0);
    // Combined ink spans x=120..480 (0.20..0.80) and y=160..640 (0.20..0.80)
    assert.ok(Math.abs(bounds.x - 0.2) < 0.02, `Expected x ~ 0.2, got ${bounds.x}`);
    assert.ok(Math.abs(bounds.y - 0.2) < 0.02, `Expected y ~ 0.2, got ${bounds.y}`);
    assert.ok(Math.abs(bounds.width - 0.6) < 0.02, `Expected width ~ 0.6, got ${bounds.width}`);
    assert.ok(Math.abs(bounds.height - 0.6) < 0.02, `Expected height ~ 0.6, got ${bounds.height}`);

    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage([600, 800]);
    sourcePdf.addPage([600, 800]);
    const rawBytes = await sourcePdf.save();

    const exportedBytes = await exportCroppedPdf({
      rawBytes,
      clusters: [{ id: 'uniform', boxes: [bounds] }],
      pageAssignments: { 1: 'uniform', 2: 'uniform' },
      safetyPaddingPoints: 0,
    });

    const exportedPdf = await PDFDocument.load(exportedBytes);
    for (const idx of [0, 1]) {
      const cb = exportedPdf.getPage(idx).getCropBox();
      assert.ok(Math.abs(cb.x - 120) <= 8, `Page ${idx + 1} x ~ 120, got ${cb.x}`);
      assert.ok(Math.abs(cb.y - 160) <= 10, `Page ${idx + 1} y ~ 160, got ${cb.y}`);
      assert.ok(Math.abs(cb.width - 360) <= 10, `Page ${idx + 1} width ~ 360, got ${cb.width}`);
      assert.ok(Math.abs(cb.height - 480) <= 12, `Page ${idx + 1} height ~ 480, got ${cb.height}`);
    }
  });

  it('scales rotated pages (90° landscape visual viewport) into composite space and aligns with rotated PDF export', async () => {
    installMockDocument();

    // Page 1: 600x800 portrait (rotation 0)
    // Page 2: 600x800 PDF page rotated 90° => PDF.js getViewport returns 800x600 visual dimensions
    // Visual ink on Page 2 near visual right edge: x=680..760 (nx=0.85..0.95), visual y=60..180 (ny=0.10..0.30)
    const pdfDoc = createMockPdfDoc([
      {
        width: 600,
        height: 800,
        rotation: 0,
        inkRects: [{ x: 120, y: 160, width: 360, height: 480 }],
      },
      {
        width: 800,
        height: 600,
        rotation: 90,
        inkRects: [{ x: 680, y: 60, width: 80, height: 120 }],
      },
    ]);

    const overlay = await generateCompositeOverlay({
      pdfDoc,
      pageNumbers: [1, 2],
      scale: 0.5,
    });

    const bounds = detectContentBounds(overlay.canvas, 0.02);
    assert.ok(
      bounds.x + bounds.width >= 0.95,
      `Rotated page visual right ink should be included, got right=${bounds.x + bounds.width}`
    );
    assert.ok(
      bounds.y <= 0.1,
      `Rotated page visual top ink should be included, got y=${bounds.y}`
    );

    // Real PDF: Page 1 is 600x800 @ 0°, Page 2 is 600x800 @ 90°
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage([600, 800]);
    const rotatedPage = sourcePdf.addPage([600, 800]);
    rotatedPage.setRotation(degrees(90));
    const rawBytes = await sourcePdf.save();

    const exportedBytes = await exportCroppedPdf({
      rawBytes,
      clusters: [{ id: 'mixed-rot', boxes: [bounds] }],
      pageAssignments: { 1: 'mixed-rot', 2: 'mixed-rot' },
      safetyPaddingPoints: 0,
    });

    const exportedPdf = await PDFDocument.load(exportedBytes);
    const p2Crop = exportedPdf.getPage(1).getCropBox();

    // For rotation=90 on 600x800 (origWidth=600, origHeight=800):
    // visual x=680..760 (nx=0.85..0.95) maps to PDF y = nx * 800 = 680..760
    // visual y=60..180 (ny=0.10..0.30) maps to PDF x = ny * 600 = 60..180
    assert.ok(p2Crop.x <= 60, `Rotated page PDF x (${p2Crop.x}) should include 60`);
    assert.ok(
      p2Crop.x + p2Crop.width >= 180,
      `Rotated page PDF right (${p2Crop.x + p2Crop.width}) should include 180`
    );
    assert.ok(
      p2Crop.y + p2Crop.height >= 760,
      `Rotated page PDF top (${p2Crop.y + p2Crop.height}) should include 760`
    );
  });

  it('clamps sub-pixel dimensions to at least 1x1 and continues compositing if a page fails to render', async () => {
    installMockDocument();

    const tinyDoc = createMockPdfDoc([
      { width: 2, height: 2, inkRects: [{ x: 0, y: 0, width: 2, height: 2 }] },
      { width: 3, height: 1, inkRects: [{ x: 0, y: 0, width: 3, height: 1 }] },
    ]);

    const tinyOverlay = await generateCompositeOverlay({
      pdfDoc: tinyDoc,
      pageNumbers: [1, 2],
      scale: 0.1,
    });
    assert.equal(tinyOverlay.width, 1);
    assert.equal(tinyOverlay.height, 1);

    // Render error on page 2 should not prevent page 3 from compositing
    const warnMessages = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnMessages.push(args.join(' '));
    try {
      const partialFailDoc = createMockPdfDoc([
        { width: 200, height: 200, inkRects: [{ x: 20, y: 20, width: 40, height: 40 }] },
        { width: 400, height: 200, shouldFail: true },
        { width: 400, height: 200, inkRects: [{ x: 320, y: 140, width: 40, height: 40 }] },
      ]);

      const overlay = await generateCompositeOverlay({
        pdfDoc: partialFailDoc,
        pageNumbers: [1, 2, 3],
        scale: 1,
      });

      assert.equal(warnMessages.length, 1);
      const bounds = detectContentBounds(overlay.canvas, 0);
      assert.ok(bounds.x <= 0.12, `Page 1 top-left ink preserved, got x=${bounds.x}`);
      assert.ok(
        bounds.x + bounds.width >= 0.88,
        `Page 3 scaled right ink preserved despite page 2 error, got right=${bounds.x + bounds.width}`
      );
      assert.ok(
        bounds.y + bounds.height >= 0.88,
        `Page 3 scaled bottom ink preserved despite page 2 error, got bottom=${bounds.y + bounds.height}`
      );
    } finally {
      console.warn = origWarn;
    }
  });
});
