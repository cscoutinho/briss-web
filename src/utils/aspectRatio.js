/**
 * Shared pure helpers for enforcing aspect ratio lock in normalized (0..1)
 * coordinates on a cluster overlay canvas.
 */

const clamp01 = (value) => Math.max(0, Math.min(1, value));

/**
 * Compute the target width/height ratio in normalized (0..1) coordinates
 * given a visual aspectRatioLock (pixel width / pixel height) and canvas dimensions.
 * Returns null if the lock is inactive or canvas dimensions are invalid.
 */
export function getTargetNormRatio(aspectRatioLock, canvas) {
  if (!Number.isFinite(aspectRatioLock) || aspectRatioLock <= 0) {
    return null;
  }
  if (
    !canvas ||
    !Number.isFinite(canvas.width) ||
    !Number.isFinite(canvas.height) ||
    canvas.width <= 0 ||
    canvas.height <= 0
  ) {
    return null;
  }

  const canvasRatio = canvas.width / canvas.height;
  return aspectRatioLock / canvasRatio;
}

/**
 * Compute corner resize bounds ('nw', 'ne', 'se', 'sw') anchored at the opposite
 * corner while preserving aspectRatioLock within [0, 1] sheet bounds.
 * Falls back to unconstrained corner resize when aspectRatioLock or canvas is invalid.
 */
export function computeLockedCornerResize({
  origBox,
  handle,
  dx,
  dy,
  aspectRatioLock,
  canvas,
  minSize = 0.02,
}) {
  const isWest = handle.includes('w');
  const isNorth = handle.includes('n');
  const origRight = origBox.x + origBox.width;
  const origBottom = origBox.y + origBox.height;

  const targetNormRatio = getTargetNormRatio(aspectRatioLock, canvas);
  if (!targetNormRatio) {
    let x = origBox.x;
    let y = origBox.y;
    let width = origBox.width;
    let height = origBox.height;

    if (handle.includes('e')) {
      width = Math.max(minSize, Math.min(1 - origBox.x, origBox.width + dx));
    } else if (isWest) {
      const maxDx = origBox.width - minSize;
      const actualDx = Math.max(-origBox.x, Math.min(maxDx, dx));
      x = origBox.x + actualDx;
      width = origBox.width - actualDx;
    }

    if (handle.includes('s')) {
      height = Math.max(minSize, Math.min(1 - origBox.y, origBox.height + dy));
    } else if (isNorth) {
      const maxDy = origBox.height - minSize;
      const actualDy = Math.max(-origBox.y, Math.min(maxDy, dy));
      y = origBox.y + actualDy;
      height = origBox.height - actualDy;
    }

    return { x, y, width, height };
  }

  const maxW = Math.max(0, isWest ? origRight : 1 - origBox.x);
  const maxH = Math.max(0, isNorth ? origBottom : 1 - origBox.y);
  const maxAllowedW = Math.min(maxW, maxH * targetNormRatio);
  const minW = Math.max(minSize, minSize * targetNormRatio);
  const effectiveMinW = Math.min(minW, maxAllowedW);

  const rawW = isWest ? origBox.width - dx : origBox.width + dx;
  const rawH = isNorth ? origBox.height - dy : origBox.height + dy;

  const dxPx = Math.abs(dx) * canvas.width;
  const dyPx = Math.abs(dy) * canvas.height;
  const desiredW = dxPx >= dyPx ? rawW : rawH * targetNormRatio;

  const width = Math.min(maxAllowedW, Math.max(effectiveMinW, desiredW));
  const height = width / targetNormRatio;

  const rawX = isWest ? origRight - width : origBox.x;
  const rawY = isNorth ? origBottom - height : origBox.y;
  const x = Math.max(0, Math.min(1 - width, rawX));
  const y = Math.max(0, Math.min(1 - height, rawY));

  return { x, y, width, height };
}

/**
 * Compute drag-to-draw rectangle bounds anchored at (startX, startY),
 * constrained to aspectRatioLock and [0, 1] sheet bounds when locked.
 */
export function computeDrawnRectBounds({
  startX,
  startY,
  currentX,
  currentY,
  aspectRatioLock,
  canvas,
}) {
  const sx = clamp01(startX);
  const sy = clamp01(startY);
  const cx = clamp01(currentX);
  const cy = clamp01(currentY);

  const dx = cx - sx;
  const dy = cy - sy;

  const targetNormRatio = getTargetNormRatio(aspectRatioLock, canvas);
  if (!targetNormRatio) {
    return {
      x: Math.min(sx, cx),
      y: Math.min(sy, cy),
      width: Math.abs(dx),
      height: Math.abs(dy),
    };
  }

  const dirX = dx < 0 ? -1 : 1;
  const dirY = dy < 0 ? -1 : 1;

  const maxW = dirX < 0 ? sx : 1 - sx;
  const maxH = dirY < 0 ? sy : 1 - sy;
  const maxAllowedW = Math.min(maxW, maxH * targetNormRatio);

  const dxPx = Math.abs(dx) * canvas.width;
  const dyPx = Math.abs(dy) * canvas.height;
  const desiredW = dxPx >= dyPx ? Math.abs(dx) : Math.abs(dy) * targetNormRatio;

  const width = Math.max(0, Math.min(maxAllowedW, desiredW));
  const height = width / targetNormRatio;

  const rawX = dirX < 0 ? sx - width : sx;
  const rawY = dirY < 0 ? sy - height : sy;
  const x = Math.max(0, Math.min(1 - width, rawX));
  const y = Math.max(0, Math.min(1 - height, rawY));

  return { x, y, width, height };
}

/**
 * Compute centered default box bounds fitted inside a baseSize x baseSize region
 * (default 0.7 x 0.7). Falls back to { x: 0.15, y: 0.15, width: 0.7, height: 0.7 }
 * when aspectRatioLock is inactive or canvas dimensions are unavailable.
 */
export function computeDefaultBoxBounds({
  aspectRatioLock,
  canvas,
  baseSize = 0.7,
}) {
  const clampedBase = clamp01(baseSize);
  const targetNormRatio = getTargetNormRatio(aspectRatioLock, canvas);

  if (!targetNormRatio) {
    const offset = Number(((1 - clampedBase) / 2).toFixed(4));
    const size = Number(clampedBase.toFixed(4));
    return {
      x: offset,
      y: offset,
      width: size,
      height: size,
    };
  }

  let width;
  let height;
  if (targetNormRatio >= 1) {
    width = clampedBase;
    height = clampedBase / targetNormRatio;
  } else {
    height = clampedBase;
    width = clampedBase * targetNormRatio;
  }

  const x = (1 - width) / 2;
  const y = (1 - height) / 2;

  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(width.toFixed(4)),
    height: Number(height.toFixed(4)),
  };
}
