/**
 * Shared explicit slice ordering helpers used across BrissCanvas,
 * CroppedPreviewModal, exportCroppedPdf, and cluster reset/reorder handlers.
 */

function hasFiniteOrder(box) {
  return typeof box?.order === 'number' && Number.isFinite(box.order);
}

/**
 * Return boxes in their explicit slice order without implicit (y, x) sorting.
 * - Honors explicit finite numeric `box.order` values when present.
 * - Preserves array insertion order for ties or when `box.order` is absent.
 */
export function getOrderedBoxes(boxes) {
  if (!Array.isArray(boxes) || boxes.length === 0) return [];

  return boxes
    .map((box, index) => ({ box, index }))
    .sort((a, b) => {
      const aHasOrder = hasFiniteOrder(a.box);
      const bHasOrder = hasFiniteOrder(b.box);

      if (aHasOrder && bHasOrder) {
        if (a.box.order !== b.box.order) {
          return a.box.order - b.box.order;
        }
        return a.index - b.index;
      }
      if (aHasOrder !== bHasOrder) {
        return aHasOrder ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map(({ box }) => box);
}

/**
 * Stamp sequential 0-based `order` values onto boxes in their current array sequence.
 */
export function normalizeBoxOrder(boxes) {
  if (!Array.isArray(boxes) || boxes.length === 0) return [];
  return boxes.map((box, index) => ({
    ...box,
    order: index,
  }));
}

/**
 * Shift a box earlier (direction = -1) or later (direction = +1) within the
 * ordered box list and normalize sequential `order` values.
 * Returns null if the box cannot be moved in the requested direction.
 */
export function reorderBox(boxes, boxId, direction) {
  if (!Array.isArray(boxes) || boxes.length < 2) return null;
  if (direction !== -1 && direction !== 1) return null;

  const ordered = getOrderedBoxes(boxes);
  const currentIndex = ordered.findIndex((b) => b.id === boxId);
  if (currentIndex === -1) return null;

  const targetIndex = currentIndex + direction;
  if (targetIndex < 0 || targetIndex >= ordered.length) return null;

  const next = [...ordered];
  const [moved] = next.splice(currentIndex, 1);
  next.splice(targetIndex, 0, moved);
  return normalizeBoxOrder(next);
}

/**
 * Build the ordered list of output preview slices for all pages in a document.
 */
export function buildPreviewItems({ clusters, pageAssignments, numPages }) {
  if (!Array.isArray(clusters) || clusters.length === 0 || !numPages || numPages <= 0) {
    return [];
  }

  const clusterMap = new Map();
  clusters.forEach((c) => clusterMap.set(c.id, c));

  const items = [];
  for (let p = 1; p <= numPages; p++) {
    const clusterId = pageAssignments?.[p] || clusters[0]?.id;
    const cluster = clusterMap.get(clusterId) || clusters[0];
    const rawBoxes = cluster?.boxes?.length > 0
      ? cluster.boxes
      : [{ x: 0, y: 0, width: 1, height: 1, name: 'Rect 1' }];

    const orderedBoxes = getOrderedBoxes(rawBoxes);

    orderedBoxes.forEach((box, boxIdx) => {
      items.push({
        sourcePage: p,
        box,
        boxIndex: boxIdx + 1,
        totalBoxesOnPage: orderedBoxes.length,
        clusterName: cluster?.name,
      });
    });
  }

  return items;
}
