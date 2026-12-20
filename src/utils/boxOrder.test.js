import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  getOrderedBoxes,
  normalizeBoxOrder,
  reorderBox,
  buildPreviewItems,
} from './boxOrder.js';
import { exportCroppedPdf } from './pdfEngine.js';

async function createTestPdf(width = 600, height = 800) {
  const doc = await PDFDocument.create();
  doc.addPage([width, height]);
  return doc.save();
}

function expectedPdfBox(box, pageWidth = 600, pageHeight = 800) {
  return {
    x: Number((box.x * pageWidth).toFixed(4)),
    y: Number((pageHeight - (box.y + box.height) * pageHeight).toFixed(4)),
    width: Number((box.width * pageWidth).toFixed(4)),
    height: Number((box.height * pageHeight).toFixed(4)),
  };
}

async function getExportedCropBoxes(rawBytes, clusters, pageAssignments) {
  const outputBytes = await exportCroppedPdf({
    rawBytes,
    clusters,
    pageAssignments,
    safetyPaddingPoints: 0,
  });
  const doc = await PDFDocument.load(outputBytes);
  return doc.getPages().map((page) => {
    const cb = page.getCropBox();
    return {
      x: Number(cb.x.toFixed(4)),
      y: Number(cb.y.toFixed(4)),
      width: Number(cb.width.toFixed(4)),
      height: Number(cb.height.toFixed(4)),
    };
  });
}

describe('boxOrder helpers', () => {
  it('preserves array insertion order when box.order is absent (RTL and vertical)', () => {
    const rtl = [
      { id: 'right', x: 0.55, y: 0.1, width: 0.4, height: 0.8 },
      { id: 'left', x: 0.05, y: 0.1, width: 0.4, height: 0.8 },
    ];
    assert.deepEqual(getOrderedBoxes(rtl).map((b) => b.id), ['right', 'left']);

    const verticalReversed = [
      { id: 'bottom', x: 0.1, y: 0.55, width: 0.8, height: 0.4 },
      { id: 'top', x: 0.1, y: 0.05, width: 0.8, height: 0.4 },
    ];
    assert.deepEqual(getOrderedBoxes(verticalReversed).map((b) => b.id), ['bottom', 'top']);
  });

  it('honors explicit numeric box.order values including 0 and breaks ties by array index', () => {
    const boxes = [
      { id: 'b', x: 0.05, y: 0.05, width: 0.4, height: 0.4, order: 2 },
      { id: 'a', x: 0.55, y: 0.55, width: 0.4, height: 0.4, order: 0 },
      { id: 'c1', x: 0.1, y: 0.1, width: 0.3, height: 0.3, order: 1 },
      { id: 'c2', x: 0.2, y: 0.2, width: 0.3, height: 0.3, order: 1 },
      { id: 'unordered', x: 0.0, y: 0.0, width: 0.2, height: 0.2 },
    ];
    assert.deepEqual(
      getOrderedBoxes(boxes).map((b) => b.id),
      ['a', 'c1', 'c2', 'b', 'unordered']
    );
  });

  it('normalizes sequential 0-based order values without mutating originals', () => {
    const original = [
      { id: 'first', x: 0.5, y: 0.5, width: 0.4, height: 0.4, order: 9 },
      { id: 'second', x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
    ];
    const normalized = normalizeBoxOrder(original);
    assert.deepEqual(normalized.map((b) => [b.id, b.order]), [
      ['first', 0],
      ['second', 1],
    ]);
    assert.equal(original[0].order, 9);
    assert.equal(original[1].order, undefined);
  });

  it('reorders boxes earlier and later and respects boundaries', () => {
    const boxes = normalizeBoxOrder([
      { id: 'b1', x: 0.55, y: 0.1, width: 0.4, height: 0.8 },
      { id: 'b2', x: 0.05, y: 0.1, width: 0.4, height: 0.8 },
      { id: 'b3', x: 0.25, y: 0.5, width: 0.4, height: 0.4 },
    ]);

    assert.equal(reorderBox(boxes, 'b1', -1), null);
    assert.equal(reorderBox(boxes, 'b3', 1), null);
    assert.equal(reorderBox([boxes[0]], 'b1', 1), null);

    const movedEarlier = reorderBox(boxes, 'b2', -1);
    assert.deepEqual(movedEarlier.map((b) => [b.id, b.order]), [
      ['b2', 0],
      ['b1', 1],
      ['b3', 2],
    ]);

    const movedLater = reorderBox(movedEarlier, 'b2', 1);
    assert.deepEqual(movedLater.map((b) => [b.id, b.order]), [
      ['b1', 0],
      ['b2', 1],
      ['b3', 2],
    ]);
  });

  it('inserts split boxes in place and keeps sequential order for remaining slices', () => {
    const boxes = normalizeBoxOrder([
      { id: 'b1', x: 0.6, y: 0.1, width: 0.35, height: 0.8 },
      { id: 'b2', x: 0.05, y: 0.1, width: 0.5, height: 0.8 },
      { id: 'b3', x: 0.1, y: 0.05, width: 0.8, height: 0.1 },
    ]);

    const target = boxes[1];
    const halfW = Number((target.width / 2).toFixed(4));
    const leftHalf = { ...target, width: halfW };
    const rightHalf = {
      id: 'b2_right',
      x: Number((target.x + halfW).toFixed(4)),
      y: target.y,
      width: halfW,
      height: target.height,
    };

    const afterSplit = normalizeBoxOrder(
      getOrderedBoxes(boxes).flatMap((b) => (b.id === 'b2' ? [leftHalf, rightHalf] : [b]))
    );
    assert.deepEqual(afterSplit.map((b) => [b.id, b.order]), [
      ['b1', 0],
      ['b2', 1],
      ['b2_right', 2],
      ['b3', 3],
    ]);
  });
});

describe('canvas, preview, and export slice order parity', () => {
  it('matches across LTR, RTL, vertical reversed, explicit box.order, moved, and reordered layouts', async () => {
    const rawBytes = await createTestPdf(600, 800);
    const pageAssignments = { 1: 'c1' };

    const scenarios = [
      {
        name: 'LTR 2-column',
        boxes: [
          { id: 'left', x: 0.05, y: 0.1, width: 0.4, height: 0.8 },
          { id: 'right', x: 0.55, y: 0.1, width: 0.4, height: 0.8 },
        ],
        expectedIds: ['left', 'right'],
      },
      {
        name: 'RTL spread (right first, left second)',
        boxes: [
          { id: 'right', x: 0.55, y: 0.1, width: 0.4, height: 0.8 },
          { id: 'left', x: 0.05, y: 0.1, width: 0.4, height: 0.8 },
        ],
        expectedIds: ['right', 'left'],
      },
      {
        name: 'Vertical reversed (bottom first, top second)',
        boxes: [
          { id: 'bottom', x: 0.1, y: 0.55, width: 0.8, height: 0.4 },
          { id: 'top', x: 0.1, y: 0.05, width: 0.8, height: 0.4 },
        ],
        expectedIds: ['bottom', 'top'],
      },
      {
        name: 'Explicit box.order overriding array insertion order',
        boxes: [
          { id: 'second', x: 0.05, y: 0.05, width: 0.4, height: 0.4, order: 1 },
          { id: 'first', x: 0.55, y: 0.55, width: 0.4, height: 0.4, order: 0 },
        ],
        expectedIds: ['first', 'second'],
      },
      {
        name: 'Box moved via drag/nudge keeps original slice order',
        boxes: normalizeBoxOrder([
          { id: 'first_moved_right', x: 0.6, y: 0.6, width: 0.35, height: 0.35 },
          { id: 'second_at_top_left', x: 0.05, y: 0.05, width: 0.35, height: 0.35 },
        ]),
        expectedIds: ['first_moved_right', 'second_at_top_left'],
      },
      {
        name: 'Reordered via reorderBox (slice 2 moved earlier)',
        boxes: reorderBox(
          [
            { id: 'orig_first', x: 0.05, y: 0.1, width: 0.4, height: 0.8 },
            { id: 'orig_second', x: 0.55, y: 0.1, width: 0.4, height: 0.8 },
          ],
          'orig_second',
          -1
        ),
        expectedIds: ['orig_second', 'orig_first'],
      },
    ];

    for (const scenario of scenarios) {
      const clusters = [{ id: 'c1', name: 'Cluster 1', boxes: scenario.boxes }];

      const canvasOrder = getOrderedBoxes(clusters[0].boxes);
      const previewItems = buildPreviewItems({ clusters, pageAssignments, numPages: 1 });
      const exportedCropBoxes = await getExportedCropBoxes(rawBytes, clusters, pageAssignments);

      assert.deepEqual(
        canvasOrder.map((b) => b.id),
        scenario.expectedIds,
        `${scenario.name}: canvas order mismatch`
      );
      assert.deepEqual(
        previewItems.map((item) => item.box.id),
        scenario.expectedIds,
        `${scenario.name}: preview order mismatch`
      );
      assert.deepEqual(
        previewItems.map((item) => item.boxIndex),
        scenario.expectedIds.map((_, idx) => idx + 1),
        `${scenario.name}: preview boxIndex mismatch`
      );

      const expectedExportBoxes = canvasOrder.map((b) => expectedPdfBox(b, 600, 800));
      const previewExportBoxes = previewItems.map((item) => expectedPdfBox(item.box, 600, 800));

      assert.deepEqual(
        exportedCropBoxes,
        expectedExportBoxes,
        `${scenario.name}: canvasMatchesExport should be true`
      );
      assert.deepEqual(
        exportedCropBoxes,
        previewExportBoxes,
        `${scenario.name}: previewMatchesExport should be true`
      );
    }
  });
});
