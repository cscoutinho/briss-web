import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getTargetNormRatio,
  computeLockedCornerResize,
  computeDrawnRectBounds,
  computeDefaultBoxBounds,
} from './aspectRatio.js';

const LETTER_CANVAS = { width: 612, height: 792 };
const LANDSCAPE_CANVAS = { width: 792, height: 612 };

function visualRatio(bounds, canvas) {
  return (bounds.width * canvas.width) / (bounds.height * canvas.height);
}

function assertInSheetBounds(bounds) {
  assert.ok(Number.isFinite(bounds.x), 'x must be finite');
  assert.ok(Number.isFinite(bounds.y), 'y must be finite');
  assert.ok(Number.isFinite(bounds.width), 'width must be finite');
  assert.ok(Number.isFinite(bounds.height), 'height must be finite');
  assert.ok(bounds.x >= -1e-9, `x out of bounds: ${bounds.x}`);
  assert.ok(bounds.y >= -1e-9, `y out of bounds: ${bounds.y}`);
  assert.ok(bounds.width >= 0, `width negative: ${bounds.width}`);
  assert.ok(bounds.height >= 0, `height negative: ${bounds.height}`);
  assert.ok(bounds.x + bounds.width <= 1 + 1e-9, `right edge out of bounds: ${bounds.x + bounds.width}`);
  assert.ok(bounds.y + bounds.height <= 1 + 1e-9, `bottom edge out of bounds: ${bounds.y + bounds.height}`);
}

describe('getTargetNormRatio', () => {
  it('computes normalized aspect ratio from visual lock and canvas dimensions', () => {
    const ratio43 = getTargetNormRatio(4 / 3, LETTER_CANVAS);
    const ratio34 = getTargetNormRatio(3 / 4, LETTER_CANVAS);
    assert.ok(Math.abs(ratio43 - (4 / 3) / (612 / 792)) < 1e-9);
    assert.ok(Math.abs(ratio34 - (3 / 4) / (612 / 792)) < 1e-9);
  });

  it('returns null for inactive lock or missing/invalid canvas dimensions', () => {
    assert.equal(getTargetNormRatio(null, LETTER_CANVAS), null);
    assert.equal(getTargetNormRatio(0, LETTER_CANVAS), null);
    assert.equal(getTargetNormRatio(-1, LETTER_CANVAS), null);
    assert.equal(getTargetNormRatio(NaN, LETTER_CANVAS), null);
    assert.equal(getTargetNormRatio(4 / 3, null), null);
    assert.equal(getTargetNormRatio(4 / 3, undefined), null);
    assert.equal(getTargetNormRatio(4 / 3, { width: 0, height: 792 }), null);
    assert.equal(getTargetNormRatio(4 / 3, { width: 612, height: 0 }), null);
    assert.equal(getTargetNormRatio(4 / 3, { width: -10, height: 792 }), null);
  });
});

describe('computeLockedCornerResize', () => {
  it('responds smoothly to vertical drags on SE and NW handles under 4:3 and 3:4 locks', () => {
    for (const lock of [4 / 3, 3 / 4]) {
      const targetNormRatio = getTargetNormRatio(lock, LETTER_CANVAS);
      const startHeight = 0.35;
      const startWidth = startHeight * targetNormRatio;
      const origBox = { x: 0.2, y: 0.2, width: startWidth, height: startHeight };

      // SE purely vertical drag downward (+dy)
      const seDown = computeLockedCornerResize({
        origBox,
        handle: 'se',
        dx: 0,
        dy: 0.1,
        aspectRatioLock: lock,
        canvas: LETTER_CANVAS,
      });
      assertInSheetBounds(seDown);
      assert.ok(Math.abs(seDown.x - origBox.x) < 1e-9, 'SE drag keeps left anchor');
      assert.ok(Math.abs(seDown.y - origBox.y) < 1e-9, 'SE drag keeps top anchor');
      assert.ok(seDown.height > origBox.height, 'SE downward vertical drag grows height');
      assert.ok(Math.abs(visualRatio(seDown, LETTER_CANVAS) - lock) < 1e-6);

      // NW purely vertical drag downward (+dy shrinks from top, anchored at SE)
      const nwDown = computeLockedCornerResize({
        origBox,
        handle: 'nw',
        dx: 0,
        dy: 0.1,
        aspectRatioLock: lock,
        canvas: LETTER_CANVAS,
      });
      assertInSheetBounds(nwDown);
      assert.ok(Math.abs((nwDown.x + nwDown.width) - (origBox.x + origBox.width)) < 1e-9, 'NW drag keeps right anchor');
      assert.ok(Math.abs((nwDown.y + nwDown.height) - (origBox.y + origBox.height)) < 1e-9, 'NW drag keeps bottom anchor');
      assert.ok(Math.abs(nwDown.height - (startHeight - 0.1)) < 1e-9, 'NW vertical drag tracks dy smoothly');
      assert.ok(Math.abs(visualRatio(nwDown, LETTER_CANVAS) - lock) < 1e-6);
    }
  });

  it('anchors opposite corner and preserves ratio for NE and SW drags (horizontal and vertical)', () => {
    const lock = 3 / 4;
    const origBox = { x: 0.25, y: 0.25, width: 0.4, height: 0.4 };

    // NE horizontal drag
    const neHoriz = computeLockedCornerResize({
      origBox,
      handle: 'ne',
      dx: 0.15,
      dy: 0.01,
      aspectRatioLock: lock,
      canvas: LETTER_CANVAS,
    });
    assertInSheetBounds(neHoriz);
    assert.ok(Math.abs(neHoriz.x - origBox.x) < 1e-9, 'NE drag keeps left anchor');
    assert.ok(Math.abs((neHoriz.y + neHoriz.height) - (origBox.y + origBox.height)) < 1e-9, 'NE drag keeps bottom anchor');
    assert.ok(Math.abs(visualRatio(neHoriz, LETTER_CANVAS) - lock) < 1e-6);

    // SW vertical drag
    const swVert = computeLockedCornerResize({
      origBox,
      handle: 'sw',
      dx: 0.01,
      dy: 0.15,
      aspectRatioLock: lock,
      canvas: LETTER_CANVAS,
    });
    assertInSheetBounds(swVert);
    assert.ok(Math.abs((swVert.x + swVert.width) - (origBox.x + origBox.width)) < 1e-9, 'SW drag keeps right anchor');
    assert.ok(Math.abs(swVert.y - origBox.y) < 1e-9, 'SW drag keeps top anchor');
    assert.ok(Math.abs(visualRatio(swVert, LETTER_CANVAS) - lock) < 1e-6);
  });

  it('clamps to sheet edges while keeping the locked ratio exact', () => {
    const lock = 4 / 3;
    const origBox = { x: 0.5, y: 0.5, width: 0.3, height: 0.2 };

    const clamped = computeLockedCornerResize({
      origBox,
      handle: 'se',
      dx: 0.9,
      dy: 0.9,
      aspectRatioLock: lock,
      canvas: LETTER_CANVAS,
    });
    assertInSheetBounds(clamped);
    assert.ok(Math.abs(clamped.x + clamped.width - 1) < 1e-9 || Math.abs(clamped.y + clamped.height - 1) < 1e-9);
    assert.ok(Math.abs(visualRatio(clamped, LETTER_CANVAS) - lock) < 1e-6);
  });

  it('does not exceed maxAllowedW or push coordinates outside [0, 1] when anchor is near sheet border', () => {
    const lock = 4 / 3;
    // Anchor at SE = (0.015, 0.015) — smaller than minSize = 0.02
    const tinyNearTopLeft = { x: 0.005, y: 0.005, width: 0.01, height: 0.01 };
    const nwResult = computeLockedCornerResize({
      origBox: tinyNearTopLeft,
      handle: 'nw',
      dx: -0.5,
      dy: -0.5,
      aspectRatioLock: lock,
      canvas: LETTER_CANVAS,
      minSize: 0.02,
    });
    assertInSheetBounds(nwResult);
    assert.ok(nwResult.width > 0 && nwResult.height > 0);
    assert.ok(Math.abs(visualRatio(nwResult, LETTER_CANVAS) - lock) < 1e-6);

    // Anchor at NW = (0.99, 0.99) — smaller than minSize = 0.02
    const tinyNearBottomRight = { x: 0.99, y: 0.99, width: 0.01, height: 0.01 };
    const seResult = computeLockedCornerResize({
      origBox: tinyNearBottomRight,
      handle: 'se',
      dx: 0.5,
      dy: 0.5,
      aspectRatioLock: lock,
      canvas: LETTER_CANVAS,
      minSize: 0.02,
    });
    assertInSheetBounds(seResult);
    assert.ok(seResult.width > 0 && seResult.height > 0);
    assert.ok(Math.abs(visualRatio(seResult, LETTER_CANVAS) - lock) < 1e-6);
  });

  it('falls back to unconstrained resize when canvas is missing or zero-sized', () => {
    const origBox = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
    const res = computeLockedCornerResize({
      origBox,
      handle: 'se',
      dx: 0.1,
      dy: 0.2,
      aspectRatioLock: 4 / 3,
      canvas: { width: 0, height: 0 },
    });
    assertInSheetBounds(res);
    assert.ok(Math.abs(res.width - 0.5) < 1e-9);
    assert.ok(Math.abs(res.height - 0.6) < 1e-9);
  });
});

describe('computeDrawnRectBounds', () => {
  it('enforces locked aspect ratio across all four drag quadrants', () => {
    const startX = 0.5;
    const startY = 0.5;
    const quadrants = [
      { name: 'SE', currentX: 0.8, currentY: 0.65 },
      { name: 'SW', currentX: 0.2, currentY: 0.65 },
      { name: 'NE', currentX: 0.8, currentY: 0.2 },
      { name: 'NW', currentX: 0.2, currentY: 0.2 },
    ];

    for (const lock of [3 / 4, 4 / 3]) {
      for (const q of quadrants) {
        const bounds = computeDrawnRectBounds({
          startX,
          startY,
          currentX: q.currentX,
          currentY: q.currentY,
          aspectRatioLock: lock,
          canvas: LETTER_CANVAS,
        });
        assertInSheetBounds(bounds);
        assert.ok(bounds.width > 0 && bounds.height > 0, `${q.name} non-empty`);
        assert.ok(
          Math.abs(visualRatio(bounds, LETTER_CANVAS) - lock) < 1e-6,
          `${q.name} ratio mismatch for lock ${lock}`
        );

        // Verify start point remains the anchored corner
        if (q.currentX >= startX) {
          assert.ok(Math.abs(bounds.x - startX) < 1e-9, `${q.name} left anchored at startX`);
        } else {
          assert.ok(Math.abs(bounds.x + bounds.width - startX) < 1e-9, `${q.name} right anchored at startX`);
        }
        if (q.currentY >= startY) {
          assert.ok(Math.abs(bounds.y - startY) < 1e-9, `${q.name} top anchored at startY`);
        } else {
          assert.ok(Math.abs(bounds.y + bounds.height - startY) < 1e-9, `${q.name} bottom anchored at startY`);
        }
      }
    }
  });

  it('clamps locked drawn rectangles to sheet bounds without distorting ratio', () => {
    const bounds = computeDrawnRectBounds({
      startX: 0.85,
      startY: 0.85,
      currentX: 1.0,
      currentY: 0.99,
      aspectRatioLock: 4 / 3,
      canvas: LETTER_CANVAS,
    });
    assertInSheetBounds(bounds);
    assert.ok(Math.abs(visualRatio(bounds, LETTER_CANVAS) - 4 / 3) < 1e-6);
  });

  it('returns unconstrained bounds in free mode or when canvas is missing', () => {
    const free = computeDrawnRectBounds({
      startX: 0.7,
      startY: 0.6,
      currentX: 0.2,
      currentY: 0.1,
      aspectRatioLock: null,
      canvas: LETTER_CANVAS,
    });
    assert.ok(Math.abs(free.x - 0.2) < 1e-9);
    assert.ok(Math.abs(free.y - 0.1) < 1e-9);
    assert.ok(Math.abs(free.width - 0.5) < 1e-9);
    assert.ok(Math.abs(free.height - 0.5) < 1e-9);

    const missingCanvas = computeDrawnRectBounds({
      startX: 0.1,
      startY: 0.2,
      currentX: 0.4,
      currentY: 0.8,
      aspectRatioLock: 4 / 3,
      canvas: null,
    });
    assert.ok(Math.abs(missingCanvas.x - 0.1) < 1e-9);
    assert.ok(Math.abs(missingCanvas.y - 0.2) < 1e-9);
    assert.ok(Math.abs(missingCanvas.width - 0.3) < 1e-9);
    assert.ok(Math.abs(missingCanvas.height - 0.6) < 1e-9);
  });
});

describe('computeDefaultBoxBounds', () => {
  it('returns 0.7x0.7 centered box in free mode or with missing/zero canvas', () => {
    assert.deepEqual(
      computeDefaultBoxBounds({ aspectRatioLock: null, canvas: LETTER_CANVAS }),
      { x: 0.15, y: 0.15, width: 0.7, height: 0.7 }
    );
    assert.deepEqual(
      computeDefaultBoxBounds({ aspectRatioLock: 4 / 3, canvas: null }),
      { x: 0.15, y: 0.15, width: 0.7, height: 0.7 }
    );
    assert.deepEqual(
      computeDefaultBoxBounds({ aspectRatioLock: 3 / 4, canvas: { width: 0, height: 100 } }),
      { x: 0.15, y: 0.15, width: 0.7, height: 0.7 }
    );
  });

  it('fits locked 3:4 and 4:3 boxes centered inside the 0.7x0.7 region on portrait and landscape canvases', () => {
    for (const canvas of [LETTER_CANVAS, LANDSCAPE_CANVAS]) {
      for (const lock of [3 / 4, 4 / 3]) {
        const box = computeDefaultBoxBounds({ aspectRatioLock: lock, canvas });
        assertInSheetBounds(box);
        assert.ok(box.x >= 0.15 - 1e-4 && box.y >= 0.15 - 1e-4);
        assert.ok(box.width <= 0.7 + 1e-4 && box.height <= 0.7 + 1e-4);
        // Centered at (0.5, 0.5)
        assert.ok(Math.abs(box.x + box.width / 2 - 0.5) < 1e-3);
        assert.ok(Math.abs(box.y + box.height / 2 - 0.5) < 1e-3);
        // Matches target visual aspect ratio
        assert.ok(Math.abs(visualRatio(box, canvas) - lock) < 1e-3);
      }
    }
  });
});
