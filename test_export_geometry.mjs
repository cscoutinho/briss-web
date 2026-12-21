import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees } from 'pdf-lib';
import { exportCroppedPdf, normalizePdfBox } from './src/utils/pdfEngine.js';

async function createSyntheticPdf({
  mediaBox = [0, 0, 600, 800],
  cropBox = null,
  rotation = 0,
} = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([Math.abs(mediaBox[2]) || 600, Math.abs(mediaBox[3]) || 800]);
  if (mediaBox[0] !== 0 || mediaBox[1] !== 0 || mediaBox[2] < 0 || mediaBox[3] < 0) {
    page.setMediaBox(mediaBox[0], mediaBox[1], mediaBox[2], mediaBox[3]);
  }
  if (cropBox) {
    page.setCropBox(cropBox[0], cropBox[1], cropBox[2], cropBox[3]);
  }
  if (rotation !== 0) {
    page.setRotation(degrees(rotation));
  }
  return doc.save();
}

function assertBoxClose(actual, expected, label, epsilon = 1e-6) {
  assert.ok(
    Math.abs(actual.x - expected[0]) <= epsilon,
    `${label}.x: expected ${expected[0]}, got ${actual.x}`
  );
  assert.ok(
    Math.abs(actual.y - expected[1]) <= epsilon,
    `${label}.y: expected ${expected[1]}, got ${actual.y}`
  );
  assert.ok(
    Math.abs(actual.width - expected[2]) <= epsilon,
    `${label}.width: expected ${expected[2]}, got ${actual.width}`
  );
  assert.ok(
    Math.abs(actual.height - expected[3]) <= epsilon,
    `${label}.height: expected ${expected[3]}, got ${actual.height}`
  );
}

function assertAllPageBoxes(page, expected, label) {
  assertBoxClose(page.getCropBox(), expected, `${label} CropBox`);
  assertBoxClose(page.getMediaBox(), expected, `${label} MediaBox`);
  assertBoxClose(page.getBleedBox(), expected, `${label} BleedBox`);
  assertBoxClose(page.getTrimBox(), expected, `${label} TrimBox`);
}

async function exportSingleAndMulti({ rawBytes, box, safetyPaddingPoints = 4 }) {
  const singleBytes = await exportCroppedPdf({
    rawBytes,
    clusters: [{ id: 'c1', boxes: [box] }],
    pageAssignments: { 1: 'c1' },
    safetyPaddingPoints,
  });
  const singleDoc = await PDFDocument.load(singleBytes);
  const singlePage = singleDoc.getPage(0);

  const multiBytes = await exportCroppedPdf({
    rawBytes,
    clusters: [
      {
        id: 'c1',
        boxes: [
          { ...box, order: 0 },
          { x: 0, y: 0, width: 1, height: 1, order: 1 },
        ],
      },
    ],
    pageAssignments: { 1: 'c1' },
    safetyPaddingPoints,
  });
  const multiDoc = await PDFDocument.load(multiBytes);
  const multiPage = multiDoc.getPage(0);
  const multiFullPage = multiDoc.getPage(1);

  return { singlePage, multiPage, multiFullPage };
}

test('Case 1: 0-degree standard interior crop (with and without padding)', async () => {
  const rawBytes = await createSyntheticPdf({ mediaBox: [0, 0, 600, 800], rotation: 0 });
  const box = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };

  const noPad = await exportSingleAndMulti({ rawBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(noPad.singlePage, [60, 80, 480, 640], '0-deg no-pad single');
  assertAllPageBoxes(noPad.multiPage, [60, 80, 480, 640], '0-deg no-pad multi');
  assertAllPageBoxes(noPad.multiFullPage, [0, 0, 600, 800], '0-deg full-page multi');

  const withPad = await exportSingleAndMulti({ rawBytes, box, safetyPaddingPoints: 4 });
  assertAllPageBoxes(withPad.singlePage, [56, 76, 488, 648], '0-deg pad=4 single');
  assertAllPageBoxes(withPad.multiPage, [56, 76, 488, 648], '0-deg pad=4 multi');
  assertAllPageBoxes(withPad.multiFullPage, [0, 0, 600, 800], '0-deg pad=4 full-page zero-pad');
});

test('Case 2: 90-degree and 180-degree rotated pages', async () => {
  const box = { x: 0.1, y: 0.2, width: 0.5, height: 0.4 };

  const raw90 = await createSyntheticPdf({ mediaBox: [0, 0, 600, 800], rotation: 90 });
  const res90 = await exportSingleAndMulti({ rawBytes: raw90, box, safetyPaddingPoints: 0 });
  // rotation 90: cropX = 0.2*600 = 120, cropY = 0.1*800 = 80, cropW = 0.4*600 = 240, cropH = 0.5*800 = 400
  assertAllPageBoxes(res90.singlePage, [120, 80, 240, 400], '90-deg single');
  assertAllPageBoxes(res90.multiPage, [120, 80, 240, 400], '90-deg multi');

  const raw180 = await createSyntheticPdf({ mediaBox: [0, 0, 600, 800], rotation: 180 });
  const res180 = await exportSingleAndMulti({ rawBytes: raw180, box, safetyPaddingPoints: 0 });
  // rotation 180: cropX = 600 - 0.6*600 = 240, cropY = 0.2*800 = 160, cropW = 0.5*600 = 300, cropH = 0.4*800 = 320
  assertAllPageBoxes(res180.singlePage, [240, 160, 300, 320], '180-deg single');
  assertAllPageBoxes(res180.multiPage, [240, 160, 300, 320], '180-deg multi');
});

test('Case 3: Negative (-90) and >360 (450, -180, -270) rotations match normalized equivalents', async () => {
  const box = { x: 0.1, y: 0.2, width: 0.5, height: 0.4 };

  const raw270 = await createSyntheticPdf({ mediaBox: [0, 0, 600, 800], rotation: 270 });
  const rawNeg90 = await createSyntheticPdf({ mediaBox: [0, 0, 600, 800], rotation: -90 });
  const res270 = await exportSingleAndMulti({ rawBytes: raw270, box, safetyPaddingPoints: 0 });
  const resNeg90 = await exportSingleAndMulti({ rawBytes: rawNeg90, box, safetyPaddingPoints: 0 });

  // rotation 270: cropX = 600 - 0.6*600 = 240, cropY = 800 - 0.6*800 = 320, cropW = 0.4*600 = 240, cropH = 0.5*800 = 400
  const expected270 = [240, 320, 240, 400];
  assertAllPageBoxes(res270.singlePage, expected270, '270-deg single');
  assertAllPageBoxes(res270.multiPage, expected270, '270-deg multi');
  assertAllPageBoxes(resNeg90.singlePage, expected270, '-90-deg single');
  assertAllPageBoxes(resNeg90.multiPage, expected270, '-90-deg multi');

  const raw450 = await createSyntheticPdf({ mediaBox: [0, 0, 600, 800], rotation: 450 });
  const res450 = await exportSingleAndMulti({ rawBytes: raw450, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(res450.singlePage, [120, 80, 240, 400], '450-deg single');
  assertAllPageBoxes(res450.multiPage, [120, 80, 240, 400], '450-deg multi');
});

test('Case 4: Pre-cropped PDF (CropBox inside MediaBox) exports exact expected coordinates', async () => {
  const rawBytes = await createSyntheticPdf({
    mediaBox: [0, 0, 600, 800],
    cropBox: [100, 100, 400, 600],
    rotation: 0,
  });
  const box = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };

  const res = await exportSingleAndMulti({ rawBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(res.singlePage, [140, 160, 320, 480], 'pre-cropped single');
  assertAllPageBoxes(res.multiPage, [140, 160, 320, 480], 'pre-cropped multi');
  assertAllPageBoxes(res.multiFullPage, [100, 100, 400, 600], 'pre-cropped full-page multi');
});

test('Case 5: CropBox partially exceeding MediaBox is intersected with MediaBox', async () => {
  const rawBytes = await createSyntheticPdf({
    mediaBox: [0, 0, 600, 800],
    cropBox: [-50, 100, 700, 800],
    rotation: 0,
  });
  // Intersection: x=0..600 (w=600), y=100..800 (h=700)
  const box = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
  const res = await exportSingleAndMulti({ rawBytes, box, safetyPaddingPoints: 0 });
  // cropX = 0 + 60 = 60, cropW = 480; cropY = 100 + (700 - 0.9*700) = 170, cropH = 560
  assertAllPageBoxes(res.singlePage, [60, 170, 480, 560], 'intersected single');
  assertAllPageBoxes(res.multiPage, [60, 170, 480, 560], 'intersected multi');
});

test('Case 6: Right and top edge flush crops with safetyPaddingPoints=4 stay within page bounds', async () => {
  const rawBytes = await createSyntheticPdf({
    mediaBox: [0, 0, 600, 800],
    cropBox: [100, 100, 400, 600],
    rotation: 0,
  });
  // Visual right-top quadrant: x=0.5..1.0, y=0.0..0.5 -> PDF x=300..500, y=400..700
  const box = { x: 0.5, y: 0.0, width: 0.5, height: 0.5 };
  const res = await exportSingleAndMulti({ rawBytes, box, safetyPaddingPoints: 4 });

  // Expected: x = 300 - 4 = 296, right = min(500, 504) = 500 => width = 204
  //           y = 400 - 4 = 396, top = min(700, 704) = 700 => height = 304
  const expected = [296, 396, 204, 304];
  for (const [label, page] of [['right-top single', res.singlePage], ['right-top multi', res.multiPage]]) {
    assertAllPageBoxes(page, expected, label);
    const cb = page.getCropBox();
    assert.ok(cb.x >= 100, `${label}: x >= originX`);
    assert.ok(cb.y >= 100, `${label}: y >= originY`);
    assert.ok(cb.x + cb.width <= 500, `${label}: rightEdge <= originX + origWidth`);
    assert.ok(cb.y + cb.height <= 700, `${label}: topEdge <= originY + origHeight`);
  }

  // Visual left-bottom quadrant: x=0.0..0.5, y=0.5..1.0 -> PDF x=100..300, y=100..400
  const leftBottomBox = { x: 0.0, y: 0.5, width: 0.5, height: 0.5 };
  const lbRes = await exportSingleAndMulti({ rawBytes, box: leftBottomBox, safetyPaddingPoints: 4 });
  // Expected: x = max(100, 96) = 100, right = min(500, 304) = 304 => width = 204
  //           y = max(100, 96) = 100, top = min(700, 404) = 404 => height = 304
  assertAllPageBoxes(lbRes.singlePage, [100, 100, 204, 304], 'left-bottom single');
  assertAllPageBoxes(lbRes.multiPage, [100, 100, 204, 304], 'left-bottom multi');
});

test('Case 7: normalizePdfBox canonicalizes inverted, half-inverted, negative-origin, and nullish boxes', () => {
  assert.equal(normalizePdfBox(null), null);
  assert.equal(normalizePdfBox(undefined), null);

  assert.deepEqual(
    normalizePdfBox({ x: 0, y: 0, width: 600, height: 800 }),
    { x: 0, y: 0, width: 600, height: 800 }
  );
  assert.deepEqual(
    normalizePdfBox({ x: -50, y: -100, width: 600, height: 800 }),
    { x: -50, y: -100, width: 600, height: 800 }
  );
  assert.deepEqual(
    normalizePdfBox({ x: 500, y: 700, width: -500, height: -700 }),
    { x: 0, y: 0, width: 500, height: 700 }
  );
  assert.deepEqual(
    normalizePdfBox({ x: 500, y: 0, width: -500, height: 700 }),
    { x: 0, y: 0, width: 500, height: 700 }
  );
  assert.deepEqual(
    normalizePdfBox({ x: 0, y: 700, width: 500, height: -700 }),
    { x: 0, y: 0, width: 500, height: 700 }
  );
  assert.deepEqual(
    normalizePdfBox({ x: 500, y: 700, width: -400, height: -600 }),
    { x: 100, y: 100, width: 400, height: 600 }
  );
});

test('Case 8: Fully inverted MediaBox [500, 700, 0, 0] exports identically to canonical [0, 0, 500, 700]', async () => {
  const invertedBytes = await createSyntheticPdf({
    mediaBox: [500, 700, -500, -700],
    rotation: 0,
  });
  const loadedInput = await PDFDocument.load(invertedBytes);
  const rawMedia = loadedInput.getPage(0).getMediaBox();
  assert.equal(rawMedia.width, -500);
  assert.equal(rawMedia.height, -700);

  const box = { x: 0.1, y: 0.2, width: 0.6, height: 0.5 };
  // Canonical [0, 0, 500, 700]:
  // cropX = 50, cropW = 300, cropY = 700 - 0.7*700 = 210, cropH = 350
  const noPad = await exportSingleAndMulti({ rawBytes: invertedBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(noPad.singlePage, [50, 210, 300, 350], 'inverted MediaBox no-pad single');
  assertAllPageBoxes(noPad.multiPage, [50, 210, 300, 350], 'inverted MediaBox no-pad multi');
  assertAllPageBoxes(noPad.multiFullPage, [0, 0, 500, 700], 'inverted MediaBox full-page multi');

  const withPad = await exportSingleAndMulti({ rawBytes: invertedBytes, box, safetyPaddingPoints: 4 });
  assertAllPageBoxes(withPad.singlePage, [46, 206, 308, 358], 'inverted MediaBox pad=4 single');
  assertAllPageBoxes(withPad.multiPage, [46, 206, 308, 358], 'inverted MediaBox pad=4 multi');
  assertAllPageBoxes(withPad.multiFullPage, [0, 0, 500, 700], 'inverted MediaBox pad=4 full-page');

  // Edge flush crop with padding must clamp to [0, 500] x [0, 700]
  const edgeBox = { x: 0.5, y: 0.0, width: 0.5, height: 0.5 };
  const edgeRes = await exportSingleAndMulti({ rawBytes: invertedBytes, box: edgeBox, safetyPaddingPoints: 4 });
  assertAllPageBoxes(edgeRes.singlePage, [246, 346, 254, 354], 'inverted MediaBox edge single');
  assertAllPageBoxes(edgeRes.multiPage, [246, 346, 254, 354], 'inverted MediaBox edge multi');
});

test('Case 9: Half-inverted MediaBox (X-only and Y-only) exports identically to canonical bounds', async () => {
  const box = { x: 0.1, y: 0.2, width: 0.6, height: 0.5 };
  const expectedNoPad = [50, 210, 300, 350];
  const expectedPad4 = [46, 206, 308, 358];

  const xInvertedBytes = await createSyntheticPdf({
    mediaBox: [500, 0, -500, 700],
    rotation: 0,
  });
  const xInput = (await PDFDocument.load(xInvertedBytes)).getPage(0).getMediaBox();
  assert.equal(xInput.width, -500);
  assert.equal(xInput.height, 700);

  const xNoPad = await exportSingleAndMulti({ rawBytes: xInvertedBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(xNoPad.singlePage, expectedNoPad, 'X-inverted MediaBox no-pad single');
  assertAllPageBoxes(xNoPad.multiPage, expectedNoPad, 'X-inverted MediaBox no-pad multi');
  assertAllPageBoxes(xNoPad.multiFullPage, [0, 0, 500, 700], 'X-inverted MediaBox full-page');

  const xPad = await exportSingleAndMulti({ rawBytes: xInvertedBytes, box, safetyPaddingPoints: 4 });
  assertAllPageBoxes(xPad.singlePage, expectedPad4, 'X-inverted MediaBox pad=4 single');
  assertAllPageBoxes(xPad.multiPage, expectedPad4, 'X-inverted MediaBox pad=4 multi');

  const yInvertedBytes = await createSyntheticPdf({
    mediaBox: [0, 700, 500, -700],
    rotation: 0,
  });
  const yInput = (await PDFDocument.load(yInvertedBytes)).getPage(0).getMediaBox();
  assert.equal(yInput.width, 500);
  assert.equal(yInput.height, -700);

  const yNoPad = await exportSingleAndMulti({ rawBytes: yInvertedBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(yNoPad.singlePage, expectedNoPad, 'Y-inverted MediaBox no-pad single');
  assertAllPageBoxes(yNoPad.multiPage, expectedNoPad, 'Y-inverted MediaBox no-pad multi');
  assertAllPageBoxes(yNoPad.multiFullPage, [0, 0, 500, 700], 'Y-inverted MediaBox full-page');

  const yPad = await exportSingleAndMulti({ rawBytes: yInvertedBytes, box, safetyPaddingPoints: 4 });
  assertAllPageBoxes(yPad.singlePage, expectedPad4, 'Y-inverted MediaBox pad=4 single');
  assertAllPageBoxes(yPad.multiPage, expectedPad4, 'Y-inverted MediaBox pad=4 multi');
});

test('Case 10: Inverted CropBox inside MediaBox, partially overlapping, and disjoint fallback', async () => {
  const box = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };

  // Inverted CropBox [500, 700, 100, 100] => canonical [100, 100, 400, 600]
  const insideBytes = await createSyntheticPdf({
    mediaBox: [0, 0, 600, 800],
    cropBox: [500, 700, -400, -600],
    rotation: 0,
  });
  const insideRawCrop = (await PDFDocument.load(insideBytes)).getPage(0).getCropBox();
  assert.equal(insideRawCrop.width, -400);
  assert.equal(insideRawCrop.height, -600);

  const insideRes = await exportSingleAndMulti({ rawBytes: insideBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(insideRes.singlePage, [140, 160, 320, 480], 'inverted CropBox inside single');
  assertAllPageBoxes(insideRes.multiPage, [140, 160, 320, 480], 'inverted CropBox inside multi');
  assertAllPageBoxes(insideRes.multiFullPage, [100, 100, 400, 600], 'inverted CropBox inside full-page');

  // Inverted CropBox partially exceeding MediaBox: [650, 900, -700, -800] => canonical [-50, 100, 700, 800]
  // Intersection with MediaBox [0, 0, 600, 800] => [0, 100, 600, 700]
  const partialBytes = await createSyntheticPdf({
    mediaBox: [0, 0, 600, 800],
    cropBox: [650, 900, -700, -800],
    rotation: 0,
  });
  const partialRes = await exportSingleAndMulti({ rawBytes: partialBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(partialRes.singlePage, [60, 170, 480, 560], 'inverted partial CropBox single');
  assertAllPageBoxes(partialRes.multiPage, [60, 170, 480, 560], 'inverted partial CropBox multi');

  // Disjoint inverted CropBox [900, 1000, -200, -100] => canonical [700, 900, 200, 100]
  // No overlap with inverted MediaBox [500, 700, -500, -700] => falls back to normalized MediaBox [0, 0, 500, 700]
  const disjointBytes = await createSyntheticPdf({
    mediaBox: [500, 700, -500, -700],
    cropBox: [900, 1000, -200, -100],
    rotation: 0,
  });
  const disjointRes = await exportSingleAndMulti({ rawBytes: disjointBytes, box, safetyPaddingPoints: 0 });
  assertAllPageBoxes(disjointRes.singlePage, [50, 70, 400, 560], 'disjoint inverted CropBox fallback single');
  assertAllPageBoxes(disjointRes.multiPage, [50, 70, 400, 560], 'disjoint inverted CropBox fallback multi');
});

test('Case 11: Rotated pages (90, 180, 270) with inverted MediaBox and inverted CropBox match canonical equivalents', async () => {
  const box = { x: 0.1, y: 0.2, width: 0.5, height: 0.4 };

  for (const rotation of [90, 180, 270]) {
    const canonicalBytes = await createSyntheticPdf({
      mediaBox: [0, 0, 600, 800],
      cropBox: [100, 100, 400, 600],
      rotation,
    });
    const invertedBytes = await createSyntheticPdf({
      mediaBox: [600, 800, -600, -800],
      cropBox: [500, 700, -400, -600],
      rotation,
    });

    const canonicalRes = await exportSingleAndMulti({ rawBytes: canonicalBytes, box, safetyPaddingPoints: 4 });
    const invertedRes = await exportSingleAndMulti({ rawBytes: invertedBytes, box, safetyPaddingPoints: 4 });

    const cbSingle = canonicalRes.singlePage.getCropBox();
    const expectedSingle = [cbSingle.x, cbSingle.y, cbSingle.width, cbSingle.height];
    assertAllPageBoxes(invertedRes.singlePage, expectedSingle, `rot=${rotation} inverted single`);
    assertAllPageBoxes(invertedRes.multiPage, expectedSingle, `rot=${rotation} inverted multi`);
    assertAllPageBoxes(invertedRes.multiFullPage, [100, 100, 400, 600], `rot=${rotation} inverted full-page`);
  }
});
