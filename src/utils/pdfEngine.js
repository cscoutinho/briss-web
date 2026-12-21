import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';
import { getOrderedBoxes } from './boxOrder.js';

// Set up PDF.js worker with local public worker and CDN fallback
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
}

const DEFAULT_BACKGROUND = {
  r: 255,
  g: 255,
  b: 255,
  luminance: 255,
  css: 'rgb(255, 255, 255)',
};

function medianFromHistogram(hist, sampleCount) {
  const mid = Math.floor(sampleCount / 2);
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc > mid) return v;
  }
  return 255;
}

/**
 * Estimate page background RGB color and relative luminance by sampling a thin
 * perimeter ring along all four edges and taking the per-channel median.
 */
function estimateBackgroundFromImageData(imgData, width, height) {
  if (!imgData || width <= 0 || height <= 0) {
    return DEFAULT_BACKGROUND;
  }

  const ring = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 8)));
  const rHist = new Uint32Array(256);
  const gHist = new Uint32Array(256);
  const bHist = new Uint32Array(256);
  let sampleCount = 0;

  const samplePixel = (x, y) => {
    const idx = (y * width + x) * 4;
    if (imgData[idx + 3] <= 40) return;
    rHist[imgData[idx]]++;
    gHist[imgData[idx + 1]]++;
    bHist[imgData[idx + 2]]++;
    sampleCount++;
  };

  // Top perimeter strip
  for (let y = 0; y < ring; y++) {
    for (let x = 0; x < width; x++) {
      samplePixel(x, y);
    }
  }

  // Bottom perimeter strip
  const bottomStart = Math.max(ring, height - ring);
  for (let y = bottomStart; y < height; y++) {
    for (let x = 0; x < width; x++) {
      samplePixel(x, y);
    }
  }

  // Left and right perimeter strips (excluding corners already sampled)
  const rightStart = Math.max(ring, width - ring);
  for (let y = ring; y < bottomStart; y++) {
    for (let x = 0; x < ring; x++) {
      samplePixel(x, y);
    }
    for (let x = rightStart; x < width; x++) {
      samplePixel(x, y);
    }
  }

  if (sampleCount === 0) {
    return DEFAULT_BACKGROUND;
  }

  const r = medianFromHistogram(rHist, sampleCount);
  const g = medianFromHistogram(gHist, sampleCount);
  const b = medianFromHistogram(bHist, sampleCount);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  return {
    r,
    g,
    b,
    luminance,
    css: `rgb(${r}, ${g}, ${b})`,
  };
}

/**
 * Classify a pixel as content when any RGB channel differs from the estimated
 * background by more than `tolerance` (Chebyshev / L-infinity RGB distance).
 * On pure white (255, 255, 255), tolerance = 17 matches threshold < 238 and
 * tolerance = 21 matches threshold < 234 identically.
 */
function isContentPixel(r, g, b, bg, tolerance) {
  return (
    Math.abs(r - bg.r) > tolerance ||
    Math.abs(g - bg.g) > tolerance ||
    Math.abs(b - bg.b) > tolerance
  );
}

/**
 * Scan Page Visual Bounds (capturing both full-page ink and core body zone)
 */
function scanPageVisualBounds(ctx, width, height, scale) {
  const imgData = ctx.getImageData(0, 0, width, height).data;
  const bg = estimateBackgroundFromImageData(imgData, width, height);

  // Equivalent to RGB < 234 on pure white (#ffffff)
  const tolerance = 21;
  let fullMinX = width;
  let fullMaxX = 0;
  let fullMinY = height;
  let fullMaxY = 0;
  let totalInkPixels = 0;

  // Core zone limits (excluding top 8% and bottom 8%)
  const coreTop = Math.floor(height * 0.08);
  const coreBottom = Math.floor(height * 0.92);
  let coreMinX = width;
  let coreMaxX = 0;
  let coreInkPixels = 0;

  for (let y = 0; y < height; y += 2) {
    const isCore = y >= coreTop && y <= coreBottom;
    for (let x = 0; x < width; x += 2) {
      const idx = (y * width + x) * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      const a = imgData[idx + 3];

      if (a > 40 && isContentPixel(r, g, b, bg, tolerance)) {
        totalInkPixels++;
        if (x < fullMinX) fullMinX = x;
        if (x > fullMaxX) fullMaxX = x;
        if (y < fullMinY) fullMinY = y;
        if (y > fullMaxY) fullMaxY = y;

        if (isCore) {
          coreInkPixels++;
          if (x < coreMinX) coreMinX = x;
          if (x > coreMaxX) coreMaxX = x;
        }
      }
    }
  }

  const hasContent = totalInkPixels > 10 && fullMaxX > fullMinX;

  const visualLeft = hasContent ? Math.round(fullMinX / scale) : 0;
  const visualRight = hasContent ? Math.round(fullMaxX / scale) : Math.round(width / scale);
  const visualTop = hasContent ? Math.round(fullMinY / scale) : 0;
  const visualBottom = hasContent ? Math.round(fullMaxY / scale) : Math.round(height / scale);
  const visualWidth = Math.max(10, visualRight - visualLeft);

  const coreLeft = coreInkPixels > 8 ? Math.round(coreMinX / scale) : visualLeft;
  const coreRight = coreInkPixels > 8 ? Math.round(coreMaxX / scale) : visualRight;
  const coreWidth = Math.max(10, coreRight - coreLeft);

  return {
    hasContent,
    totalInkPixels,
    visualLeft,
    visualRight,
    visualTop,
    visualBottom,
    visualWidth,
    coreLeft,
    coreRight,
    coreWidth,
  };
}

/**
 * Load PDF Document and extract TRUE visual dimensions
 */
export async function loadPdf(fileOrBuffer, onProgress = () => {}) {
  let uint8Array;
  let fileName = 'document.pdf';

  if (fileOrBuffer instanceof File) {
    const buffer = await fileOrBuffer.arrayBuffer();
    uint8Array = new Uint8Array(buffer);
    fileName = fileOrBuffer.name;
  } else if (fileOrBuffer instanceof ArrayBuffer) {
    uint8Array = new Uint8Array(fileOrBuffer);
  } else if (fileOrBuffer instanceof Uint8Array) {
    uint8Array = fileOrBuffer;
  } else {
    throw new Error('Unsupported file input type');
  }

  // Clone array buffers so PDF.js and pdf-lib can use them without detached buffer errors
  const pdfJsData = new Uint8Array(uint8Array.slice(0));
  const rawBytes = new Uint8Array(uint8Array.slice(0));

  let pdfDoc;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: pdfJsData,
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/standard_fonts/',
    });
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    console.warn('PDF.js worker loading error, attempting fallback without worker:', err);
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const fallbackTask = pdfjsLib.getDocument({
      data: new Uint8Array(uint8Array.slice(0)),
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/',
      cMapPacked: true,
    });
    pdfDoc = await fallbackTask.promise;
  }

  const numPages = pdfDoc.numPages;

  let isEncrypted = false;
  try {
    const [metadata, permissions] = await Promise.all([
      typeof pdfDoc.getMetadata === 'function' ? pdfDoc.getMetadata() : null,
      typeof pdfDoc.getPermissions === 'function' ? pdfDoc.getPermissions() : null,
    ]);
    if (metadata?.info?.EncryptFilterName || permissions !== null) {
      isEncrypted = true;
    }
  } catch (err) {
    console.warn('Unable to read PDF encryption metadata from PDF.js:', err);
  }

  if (!isEncrypted) {
    try {
      const probePdf = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
      if (probePdf.isEncrypted) {
        isEncrypted = true;
      }
    } catch {
      // Non-fatal: exportCroppedPdf will still enforce encryption checks before saving
    }
  }

  // Extract page metadata & visual bounds in parallel batches of 20 pages
  const pagesMeta = [];
  const BATCH_SIZE = 20;
  const thumbScale = 0.20;

  for (let b = 1; b <= numPages; b += BATCH_SIZE) {
    const batchPromises = [];
    const limit = Math.min(numPages + 1, b + BATCH_SIZE);

    for (let pageNum = b; pageNum < limit; pageNum++) {
      batchPromises.push((async (pNum) => {
        try {
          const page = await pdfDoc.getPage(pNum);
          // PDF.js getViewport() already applies page rotation to viewport.width and viewport.height,
          // so pagesMeta stores true visual dimensions consumed directly by clustering.
          const viewport = page.getViewport({ scale: 1.0 });

          // Fast low-res visual scan
          const thumbViewport = page.getViewport({ scale: thumbScale });
          const thumbCanvas = document.createElement('canvas');
          thumbCanvas.width = Math.max(10, Math.floor(thumbViewport.width));
          thumbCanvas.height = Math.max(10, Math.floor(thumbViewport.height));
          const ctx = thumbCanvas.getContext('2d', { willReadFrequently: true });

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, thumbCanvas.width, thumbCanvas.height);

          await page.render({
            canvasContext: ctx,
            viewport: thumbViewport,
          }).promise;

          const bounds = scanPageVisualBounds(ctx, thumbCanvas.width, thumbCanvas.height, thumbScale);

          if (typeof page.cleanup === 'function') page.cleanup();

          return {
            pageNumber: pNum,
            width: Math.round(viewport.width),
            height: Math.round(viewport.height),
            rotation: viewport.rotation || 0,
            aspectRatio: Number((viewport.width / viewport.height).toFixed(3)),
            hasContent: bounds.hasContent,
            visualLeft: bounds.visualLeft,
            visualRight: bounds.visualRight,
            visualTop: bounds.visualTop,
            visualBottom: bounds.visualBottom,
            visualWidth: bounds.visualWidth,
            coreLeft: bounds.coreLeft,
            coreRight: bounds.coreRight,
            coreWidth: bounds.coreWidth,
          };
        } catch (err) {
          return {
            pageNumber: pNum,
            width: 595,
            height: 842,
            rotation: 0,
            aspectRatio: 0.707,
            hasContent: true,
            visualLeft: 90,
            visualRight: 470,
            visualTop: 60,
            visualBottom: 780,
            visualWidth: 380,
            coreLeft: 90,
            coreRight: 470,
            coreWidth: 380,
          };
        }
      })(pageNum));
    }

    const batchResults = await Promise.all(batchPromises);
    pagesMeta.push(...batchResults);
    onProgress(Math.round((limit / numPages) * 100));
  }

  return {
    pdfJsDoc: pdfDoc,
    rawBytes,
    fileName,
    numPages,
    pagesMeta,
    isEncrypted,
  };
}

/**
 * Render a single page to an HTML5 canvas
 */
export async function renderPageToCanvas(pdfDoc, pageNumber, scale = 1.5) {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);

  const renderContext = {
    canvasContext: context,
    viewport,
  };
  await page.render(renderContext).promise;
  if (typeof page.cleanup === 'function') page.cleanup();
  return canvas;
}

/**
 * Generate Multi-Page Ghost Composite Overlay (Exact Briss Algorithm)
 * Renders multiple pages on top of each other using 'darken' blend mode
 * with crisp resolution and smooth pixel density accumulation.
 */
export async function generateCompositeOverlay({
  pdfDoc,
  pageNumbers,
  scale = 1.25,
  opacity = 0.85,
  sampleMax = 50,
  onProgress = () => {},
}) {
  if (!pageNumbers || pageNumbers.length === 0) return null;

  let targetPages = [...pageNumbers];
  if (targetPages.length > sampleMax) {
    const step = Math.ceil(targetPages.length / sampleMax);
    targetPages = targetPages.filter((_, idx) => idx % step === 0);
  }

  const firstPage = await pdfDoc.getPage(targetPages[0]);
  const viewport = firstPage.getViewport({ scale });
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  if (typeof firstPage.cleanup === 'function') firstPage.cleanup();

  // Main composite canvas
  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx = compositeCanvas.getContext('2d', { willReadFrequently: true });

  // Default base fill (updated to estimated page background after first page renders)
  let bgFill = '#ffffff';
  let blendMode = 'darken';
  let hasBasePage = false;

  ctx.fillStyle = bgFill;
  ctx.fillRect(0, 0, width, height);

  // Temporary page canvas
  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = width;
  pageCanvas.height = height;
  const pageCtx = pageCanvas.getContext('2d', { willReadFrequently: true });

  const total = targetPages.length;

  for (let i = 0; i < total; i++) {
    const pageNum = targetPages[i];
    try {
      const page = await pdfDoc.getPage(pageNum);
      const pageViewport = page.getViewport({ scale });
      const pageWidth = Math.max(1, Math.floor(pageViewport.width));
      const pageHeight = Math.max(1, Math.floor(pageViewport.height));

      if (pageCanvas.width !== pageWidth || pageCanvas.height !== pageHeight) {
        pageCanvas.width = pageWidth;
        pageCanvas.height = pageHeight;
      }

      pageCtx.clearRect(0, 0, pageWidth, pageHeight);
      pageCtx.fillStyle = hasBasePage ? bgFill : '#ffffff';
      pageCtx.fillRect(0, 0, pageWidth, pageHeight);

      await page.render({
        canvasContext: pageCtx,
        viewport: pageViewport,
      }).promise;

      if (!hasBasePage) {
        const firstPageData = pageCtx.getImageData(0, 0, pageWidth, pageHeight).data;
        const bg = estimateBackgroundFromImageData(firstPageData, pageWidth, pageHeight);
        bgFill = bg.css;
        blendMode = bg.luminance < 128 ? 'lighten' : 'darken';
        ctx.fillStyle = bgFill;
        ctx.fillRect(0, 0, width, height);
      }

      // Adaptive composite blend mode: 'lighten' for dark backgrounds, 'darken' for light backgrounds
      ctx.save();
      ctx.globalCompositeOperation = !hasBasePage ? 'source-over' : blendMode;
      ctx.globalAlpha = !hasBasePage ? 1.0 : opacity;
      ctx.drawImage(pageCanvas, 0, 0, pageWidth, pageHeight, 0, 0, width, height);
      ctx.restore();
      hasBasePage = true;

      if (typeof page.cleanup === 'function') page.cleanup();

      onProgress(Math.round(((i + 1) / total) * 100));
    } catch (err) {
      console.warn(`Error rendering page ${pageNum} in composite:`, err);
    }
  }

  return {
    canvas: compositeCanvas,
    width,
    height,
    sampledCount: total,
    totalInCluster: pageNumbers.length,
  };
}

/**
 * Auto-detect text content boundaries with natural breathing margin (Smooth Padding).
 * When an optional normalized `region` ({ x, y, width, height }) is provided, scanning,
 * empty-region fallback, and padded output bounds are all scoped to that region.
 */
export function detectContentBounds(canvas, paddingPercent = 0.035, region = null) {
  if (!canvas || !canvas.width || !canvas.height) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const width = canvas.width;
  const height = canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const hasCustomRegion = Boolean(region);
  const rx = Math.max(0, Math.min(1, region?.x ?? 0));
  const ry = Math.max(0, Math.min(1, region?.y ?? 0));
  const rw = Math.max(0, Math.min(1 - rx, region?.width ?? 1));
  const rh = Math.max(0, Math.min(1 - ry, region?.height ?? 1));

  const startX = Math.max(0, Math.floor(rx * width));
  const startY = Math.max(0, Math.floor(ry * height));
  const endX = Math.min(width, Math.ceil((rx + rw) * width));
  const endY = Math.min(height, Math.ceil((ry + rh) * height));

  let minX = endX;
  let minY = endY;
  let maxX = startX;
  let maxY = startY;
  let found = false;

  // Estimate background from full canvas perimeter so region-scoped scans still use the page margin color
  const bg = estimateBackgroundFromImageData(imgData, width, height);

  // Equivalent to RGB < 238 on pure white (#ffffff)
  const tolerance = 17;

  for (let y = startY; y < endY; y += 2) {
    for (let x = startX; x < endX; x += 2) {
      const idx = (y * width + x) * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      const a = imgData[idx + 3];

      if (a > 50 && isContentPixel(r, g, b, bg, tolerance)) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!found || maxX <= minX || maxY <= minY) {
    if (hasCustomRegion) {
      return {
        x: Number(rx.toFixed(4)),
        y: Number(ry.toFixed(4)),
        width: Number(rw.toFixed(4)),
        height: Number(rh.toFixed(4)),
      };
    }
    return {
      x: 0.08,
      y: 0.08,
      width: 0.84,
      height: 0.84,
    };
  }

  // Add smooth natural breathing padding around text, clamped to the scan region
  const padX = width * paddingPercent;
  const padY = height * paddingPercent;

  const boundedMinX = Math.max(startX, minX - padX);
  const boundedMinY = Math.max(startY, minY - padY);
  const boundedMaxX = Math.min(endX, maxX + padX);
  const boundedMaxY = Math.min(endY, maxY + padY);

  const normMinX = Math.max(rx, boundedMinX / width);
  const normMinY = Math.max(ry, boundedMinY / height);
  const normMaxX = Math.min(rx + rw, boundedMaxX / width);
  const normMaxY = Math.min(ry + rh, boundedMaxY / height);

  const x = Number(normMinX.toFixed(4));
  const y = Number(normMinY.toFixed(4));
  const right = Math.min(Number((rx + rw).toFixed(4)), Number(normMaxX.toFixed(4)));
  const bottom = Math.min(Number((ry + rh).toFixed(4)), Number(normMaxY.toFixed(4)));

  return {
    x,
    y,
    width: Number(Math.max(0, right - x).toFixed(4)),
    height: Number(Math.max(0, bottom - y).toFixed(4)),
  };
}

const RASTER_EXPORT_SCALE = 2.0;
const RASTER_MAX_DIMENSION = 4096;
const RASTER_JPEG_QUALITY = 0.92;

function buildPageBoxMap(totalPages, clusters, pageAssignments) {
  const clusterMap = new Map();
  (clusters || []).forEach((c) => clusterMap.set(c.id, c));

  const pageBoxMap = [];
  let hasMultiBox = false;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const pageNum = pageIdx + 1;
    const clusterId = pageAssignments?.[pageNum] || clusters?.[0]?.id;
    const cluster = clusterMap.get(clusterId) || clusters?.[0];

    const boxes = cluster && cluster.boxes && cluster.boxes.length > 0
      ? cluster.boxes
      : [{ x: 0, y: 0, width: 1, height: 1 }];

    const orderedBoxes = getOrderedBoxes(boxes);

    if (orderedBoxes.length > 1) {
      hasMultiBox = true;
    }
    pageBoxMap.push({ pageIdx, boxes: orderedBoxes });
  }

  return { pageBoxMap, hasMultiBox };
}

async function canvasToJpegBytes(canvas, quality = RASTER_JPEG_QUALITY) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob) {
      const buffer = await blob.arrayBuffer();
      return new Uint8Array(buffer);
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Rasterized PDF.js export fallback for permissions-encrypted PDFs.
 * Renders each page via pdfjs-dist (which transparently decrypts permissions-encrypted PDFs),
 * crops each configured box in visual coordinates (respecting rotation and safety padding),
 * and embeds the cropped slices into a fresh unencrypted PDFDocument.
 */
async function exportRasterizedPdf({
  pdfJsDoc,
  clusters,
  pageAssignments,
  safetyPaddingPoints = 4,
  renderScale = RASTER_EXPORT_SCALE,
  imageQuality = RASTER_JPEG_QUALITY,
  onProgress = () => {},
}) {
  if (typeof document === 'undefined') {
    throw new Error('Rasterized export requires a browser canvas environment.');
  }

  const totalPages = pdfJsDoc.numPages;
  const { pageBoxMap } = buildPageBoxMap(totalPages, clusters, pageAssignments);
  const totalSlices = pageBoxMap.reduce((sum, entry) => sum + entry.boxes.length, 0);

  const outputPdf = await PDFDocument.create();
  if (totalSlices === 0) {
    onProgress(100);
    return outputPdf.save({ useObjectStreams: true });
  }

  const clampedTargetScale = Math.min(RASTER_EXPORT_SCALE, Math.max(0.5, renderScale));
  let completedSlices = 0;

  for (let i = 0; i < totalPages; i++) {
    const { pageIdx, boxes } = pageBoxMap[i];
    const pageNum = pageIdx + 1;

    let page = null;
    const pageCanvas = document.createElement('canvas');
    const sliceCanvas = document.createElement('canvas');

    try {
      page = await pdfJsDoc.getPage(pageNum);
      // PDF.js getViewport() already applies page rotation and CropBox/MediaBox intersection
      const baseViewport = page.getViewport({ scale: 1.0 });
      const baseWidth = Math.max(1, baseViewport.width);
      const baseHeight = Math.max(1, baseViewport.height);
      const maxBaseDim = Math.max(baseWidth, baseHeight);
      const effectiveScale = Math.min(clampedTargetScale, RASTER_MAX_DIMENSION / maxBaseDim);
      const renderViewport = page.getViewport({ scale: effectiveScale });

      const fullW = Math.max(1, Math.round(renderViewport.width));
      const fullH = Math.max(1, Math.round(renderViewport.height));
      pageCanvas.width = fullW;
      pageCanvas.height = fullH;

      const pageCtx = pageCanvas.getContext('2d');
      pageCtx.fillStyle = '#ffffff';
      pageCtx.fillRect(0, 0, fullW, fullH);

      await page.render({
        canvasContext: pageCtx,
        viewport: renderViewport,
      }).promise;

      const scaleX = fullW / baseWidth;
      const scaleY = fullH / baseHeight;

      for (const box of boxes) {
        const isFullPage = box.x === 0 && box.y === 0 && box.width === 1 && box.height === 1;
        const pad = isFullPage ? 0 : Math.max(0, safetyPaddingPoints);

        const rawPtX = box.x * baseWidth;
        const rawPtY = box.y * baseHeight;
        const rawPtW = Math.max(1, box.width * baseWidth);
        const rawPtH = Math.max(1, box.height * baseHeight);

        const finalPtX = Math.max(0, Math.min(baseWidth, rawPtX - pad));
        const finalPtY = Math.max(0, Math.min(baseHeight, rawPtY - pad));
        const finalPtRight = Math.min(baseWidth, Math.max(finalPtX, rawPtX + rawPtW + pad));
        const finalPtBottom = Math.min(baseHeight, Math.max(finalPtY, rawPtY + rawPtH + pad));
        const finalPtW = Math.max(1, finalPtRight - finalPtX);
        const finalPtH = Math.max(1, finalPtBottom - finalPtY);

        const srcX = Math.max(0, Math.min(fullW - 1, Math.floor(finalPtX * scaleX)));
        const srcY = Math.max(0, Math.min(fullH - 1, Math.floor(finalPtY * scaleY)));
        const srcRight = Math.min(fullW, Math.max(srcX + 1, Math.ceil(finalPtRight * scaleX)));
        const srcBottom = Math.min(fullH, Math.max(srcY + 1, Math.ceil(finalPtBottom * scaleY)));
        const srcW = Math.max(1, srcRight - srcX);
        const srcH = Math.max(1, srcBottom - srcY);

        sliceCanvas.width = srcW;
        sliceCanvas.height = srcH;
        const sliceCtx = sliceCanvas.getContext('2d');
        sliceCtx.fillStyle = '#ffffff';
        sliceCtx.fillRect(0, 0, srcW, srcH);
        sliceCtx.drawImage(pageCanvas, srcX, srcY, srcW, srcH, 0, 0, srcW, srcH);

        const jpegBytes = await canvasToJpegBytes(sliceCanvas, imageQuality);
        const embeddedImage = await outputPdf.embedJpg(jpegBytes);
        const outPage = outputPdf.addPage([finalPtW, finalPtH]);
        outPage.drawImage(embeddedImage, {
          x: 0,
          y: 0,
          width: finalPtW,
          height: finalPtH,
        });

        completedSlices++;
        onProgress(Math.round((completedSlices / totalSlices) * 100));
      }
    } finally {
      if (page && typeof page.cleanup === 'function') {
        page.cleanup();
      }
      pageCanvas.width = 0;
      pageCanvas.height = 0;
      sliceCanvas.width = 0;
      sliceCanvas.height = 0;
    }
  }

  return outputPdf.save({ useObjectStreams: true });
}

/**
 * Export Cropped and Sliced PDF losslessly using pdf-lib for unencrypted PDFs,
 * or via high-resolution PDF.js rasterization for permissions-encrypted PDFs.
 * Perfectly handles page rotation, MediaBox offsets, CropBox, TrimBox, BleedBox.
 * 
 * Performance & Size Optimizations:
 * 1. Single-Box Cropping (1 box/page): Mutates loaded PDFDocument in-place with zero object copier overhead.
 * 2. Multi-Box Slicing (2-col/2-row splits): Batches all required page copies in a SINGLE copyPages call,
 *    sharing font and stream dictionaries across the entire document (prevents 10x-50x file size explosion).
 */
export async function exportCroppedPdf({
  rawBytes,
  pdfJsDoc = null,
  isEncrypted = false,
  clusters,
  pageAssignments,
  safetyPaddingPoints = 4,
  onProgress = () => {},
}) {
  if (isEncrypted) {
    if (!pdfJsDoc) {
      throw new Error('Cannot export encrypted PDF without a loaded PDF.js document instance.');
    }
    return exportRasterizedPdf({
      pdfJsDoc,
      clusters,
      pageAssignments,
      safetyPaddingPoints,
      onProgress,
    });
  }

  const originalPdf = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
  if (originalPdf.isEncrypted) {
    if (!pdfJsDoc) {
      throw new Error('Cannot export encrypted PDF without a loaded PDF.js document instance.');
    }
    return exportRasterizedPdf({
      pdfJsDoc,
      clusters,
      pageAssignments,
      safetyPaddingPoints,
      onProgress,
    });
  }

  const totalPages = originalPdf.getPageCount();
  const { pageBoxMap, hasMultiBox } = buildPageBoxMap(totalPages, clusters, pageAssignments);

  // Helper to compute and apply crop bounds to a PDFPage
  const applyBoxToPage = (page, box) => {
    const mediaBox = page.getMediaBox() || {
      x: 0,
      y: 0,
      width: page.getWidth(),
      height: page.getHeight(),
    };
    const cropBox = typeof page.getCropBox === 'function' ? page.getCropBox() : null;

    let sourceBox = mediaBox;
    if (cropBox) {
      const interX1 = Math.max(mediaBox.x, cropBox.x);
      const interY1 = Math.max(mediaBox.y, cropBox.y);
      const interX2 = Math.min(mediaBox.x + mediaBox.width, cropBox.x + cropBox.width);
      const interY2 = Math.min(mediaBox.y + mediaBox.height, cropBox.y + cropBox.height);
      if (interX2 > interX1 && interY2 > interY1) {
        sourceBox = {
          x: interX1,
          y: interY1,
          width: interX2 - interX1,
          height: interY2 - interY1,
        };
      }
    }

    const originX = sourceBox.x;
    const originY = sourceBox.y;
    const origWidth = sourceBox.width;
    const origHeight = sourceBox.height;

    const rawRotation = page.getRotation()?.angle || 0;
    const rotation = ((rawRotation % 360) + 360) % 360;
    let cropX, cropY, cropW, cropH;

    if (rotation === 90) {
      cropW = Math.max(1, box.height * origWidth);
      cropH = Math.max(1, box.width * origHeight);
      cropX = originX + (box.y * origWidth);
      cropY = originY + (box.x * origHeight);
    } else if (rotation === 180) {
      cropW = Math.max(1, box.width * origWidth);
      cropH = Math.max(1, box.height * origHeight);
      cropX = originX + (origWidth - (box.x + box.width) * origWidth);
      cropY = originY + (box.y * origHeight);
    } else if (rotation === 270) {
      cropW = Math.max(1, box.height * origWidth);
      cropH = Math.max(1, box.width * origHeight);
      cropX = originX + (origWidth - (box.y + box.height) * origWidth);
      cropY = originY + (origHeight - (box.x + box.width) * origHeight);
    } else {
      cropW = Math.max(1, box.width * origWidth);
      cropH = Math.max(1, box.height * origHeight);
      cropX = originX + (box.x * origWidth);
      cropY = originY + (origHeight - ((box.y + box.height) * origHeight));
    }

    const pad = (box.x === 0 && box.y === 0 && box.width === 1 && box.height === 1) ? 0 : safetyPaddingPoints;
    const maxRight = originX + origWidth;
    const maxTop = originY + origHeight;
    const finalCropX = Math.max(originX, Math.min(maxRight, cropX - pad));
    const finalCropY = Math.max(originY, Math.min(maxTop, cropY - pad));
    const finalCropRight = Math.min(maxRight, Math.max(finalCropX, cropX + cropW + pad));
    const finalCropTop = Math.min(maxTop, Math.max(finalCropY, cropY + cropH + pad));
    const finalCropW = finalCropRight - finalCropX;
    const finalCropH = finalCropTop - finalCropY;

    page.setCropBox(finalCropX, finalCropY, finalCropW, finalCropH);
    page.setMediaBox(finalCropX, finalCropY, finalCropW, finalCropH);
    page.setBleedBox(finalCropX, finalCropY, finalCropW, finalCropH);
    page.setTrimBox(finalCropX, finalCropY, finalCropW, finalCropH);
  };

  if (!hasMultiBox) {
    // Mode A: In-place direct mutation (super fast, minimal memory, preserves all outline/metadata)
    for (let i = 0; i < totalPages; i++) {
      const page = originalPdf.getPage(i);
      const box = pageBoxMap[i].boxes[0] || { x: 0, y: 0, width: 1, height: 1 };
      applyBoxToPage(page, box);
      onProgress(Math.round(((i + 1) / totalPages) * 100));
    }
    const outputBytes = await originalPdf.save({ useObjectStreams: true });
    return outputBytes;
  } else {
    // Mode B: Multi-box slicing with single-batch copyPages to prevent font duplication bloat
    const outputPdf = await PDFDocument.create();
    const pageIndicesToCopy = [];
    const boxPlan = [];

    for (let i = 0; i < totalPages; i++) {
      const { pageIdx, boxes } = pageBoxMap[i];
      for (const box of boxes) {
        pageIndicesToCopy.push(pageIdx);
        boxPlan.push(box);
      }
    }

    // Copy all pages in ONE single call so font and stream dictionaries are shared
    const copiedPages = await outputPdf.copyPages(originalPdf, pageIndicesToCopy);
    const totalSlices = copiedPages.length;

    for (let sliceIdx = 0; sliceIdx < totalSlices; sliceIdx++) {
      const page = copiedPages[sliceIdx];
      const box = boxPlan[sliceIdx];
      applyBoxToPage(page, box);
      outputPdf.addPage(page);
      onProgress(Math.round(((sliceIdx + 1) / totalSlices) * 100));
    }

    const outputBytes = await outputPdf.save({ useObjectStreams: true });
    return outputBytes;
  }
}
