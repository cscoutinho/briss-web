export const CONTEXT_MENU_MARGIN = 8;

function toNonNegativeFinite(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

/**
 * Clamp fixed-position context menu coordinates so the menu stays within
 * the visible viewport with safe edge padding.
 */
export function clampContextMenuPosition({
  x,
  y,
  menuWidth,
  menuHeight,
  viewportWidth,
  viewportHeight,
  margin = CONTEXT_MENU_MARGIN,
}) {
  const safeViewportWidth = toNonNegativeFinite(viewportWidth, 0);
  const safeViewportHeight = toNonNegativeFinite(viewportHeight, 0);
  const safeMenuWidth = toNonNegativeFinite(menuWidth, 0);
  const safeMenuHeight = toNonNegativeFinite(menuHeight, 0);
  const safeMargin = toNonNegativeFinite(margin, CONTEXT_MENU_MARGIN);

  const marginX = Math.min(safeMargin, safeViewportWidth / 2);
  const marginY = Math.min(safeMargin, safeViewportHeight / 2);

  const rawX = typeof x === 'number' && Number.isFinite(x) ? x : marginX;
  const rawY = typeof y === 'number' && Number.isFinite(y) ? y : marginY;

  const maxLeft = Math.max(marginX, safeViewportWidth - safeMenuWidth - marginX);
  const maxTop = Math.max(marginY, safeViewportHeight - safeMenuHeight - marginY);

  const left = Math.min(Math.max(rawX, marginX), maxLeft);
  const top = Math.min(Math.max(rawY, marginY), maxTop);

  return { left, top };
}
