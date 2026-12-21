import React, { useRef, useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { RotateCcw } from 'lucide-react';
import { getOrderedBoxes, normalizeBoxOrder, reorderBox } from '../utils/boxOrder';
import { clampContextMenuPosition } from '../utils/contextMenuPosition';

export default function BrissCanvas({
  clusters,
  clusterCanvases, // Map of clusterId -> HTMLCanvasElement
  selectedBoxId,
  selectedClusterId,
  onSelectBox,
  onUpdateClusterBoxes,
  onAutoSnapBox,
  zoom,
  aspectRatioLock,
  isLoadingOverlay,
  overlayProgress,
}) {
  const containerRef = useRef(null);

  // Dragging & Resizing state for Rectangles
  const [dragAction, setDragAction] = useState(null);

  // Drawing a new rectangle on a cluster
  const [drawingClusterId, setDrawingClusterId] = useState(null);
  const [drawingRect, setDrawingRect] = useState(null);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState(null);
  const contextMenuRef = useRef(null);
  const isContextMenuOpen = contextMenu !== null;

  // Close context menu on window click, resize, or scroll outside the menu
  useEffect(() => {
    if (!isContextMenuOpen) return;

    const handleClose = () => setContextMenu(null);
    const handleScroll = (e) => {
      if (contextMenuRef.current && e.target instanceof Node && contextMenuRef.current.contains(e.target)) {
        return;
      }
      setContextMenu(null);
    };

    window.addEventListener('click', handleClose);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('click', handleClose);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isContextMenuOpen]);

  // Close context menu when zoom changes so it does not stay detached
  useEffect(() => {
    setContextMenu(null);
  }, [zoom]);

  // Measure and clamp context menu within viewport before paint
  useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current) return;
    const rect = contextMenuRef.current.getBoundingClientRect();
    const { left, top } = clampContextMenuPosition({
      x: contextMenu.rawX,
      y: contextMenu.rawY,
      menuWidth: Math.ceil(rect.width),
      menuHeight: Math.ceil(rect.height),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    });
    if (left !== contextMenu.left || top !== contextMenu.top) {
      setContextMenu((prev) => (prev ? { ...prev, left, top } : null));
    }
  }, [contextMenu, clusters]);

  // Helper to convert screen pointer event to normalized (0..1) coordinates within a cluster sheet
  const getNormalizedPoint = useCallback((e, clusterSheetElem) => {
    if (!clusterSheetElem) return { x: 0, y: 0 };
    const rect = clusterSheetElem.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
  }, []);

  // Helper to accept primary touch/pen contacts and primary left-mouse clicks
  const isPrimaryActionPointer = (e) => {
    if (!e.isPrimary) return false;
    return e.pointerType !== 'mouse' || e.button === 0;
  };

  // Safely capture pointer so fast drags remain tracked
  const capturePointer = (e) => {
    if (typeof e.currentTarget?.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable (e.g. synthetic events)
      }
    }
  };

  // Handle Pointer Down on Cluster Sheet (Start Drawing New Rectangle)
  const handleSheetPointerDown = (e, cluster, sheetElem) => {
    if (!isPrimaryActionPointer(e)) return;
    if (e.target.closest('.briss-crop-rect') || e.target.closest('.briss-rect-handle') || e.target.closest('.rect-btn-delete')) return;

    capturePointer(e);
    const pt = getNormalizedPoint(e, sheetElem);
    setDrawingClusterId(cluster.id);
    setDrawingRect({
      pointerId: e.pointerId,
      startX: pt.x,
      startY: pt.y,
      currentX: pt.x,
      currentY: pt.y,
      sheetElem,
    });
  };

  // Handle Pointer Down on Rectangle (Move or Resize)
  const handleRectPointerDown = (e, cluster, box, sheetElem, handleType = null) => {
    if (!isPrimaryActionPointer(e)) return;
    if (e.target.closest('.rect-btn-delete')) return;
    e.stopPropagation();

    capturePointer(e);
    onSelectBox(cluster.id, box.id);
    const pt = getNormalizedPoint(e, sheetElem);

    setDragAction({
      pointerId: e.pointerId,
      type: handleType ? 'handle' : 'move',
      handle: handleType,
      clusterId: cluster.id,
      boxId: box.id,
      startX: pt.x,
      startY: pt.y,
      origBox: { ...box },
      sheetElem,
    });
  };

  // Handle Right Click on Rectangle (Context Menu)
  const handleRectContextMenu = (e, cluster, box) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectBox(cluster.id, box.id);
    setContextMenu({
      rawX: e.clientX,
      rawY: e.clientY,
      left: e.clientX,
      top: e.clientY,
      clusterId: cluster.id,
      boxId: box.id,
    });
  };

  // Global Pointer Movement & Release
  useEffect(() => {
    const handlePointerMove = (e) => {
      // 1. Handling Drawing New Rectangle
      if (drawingClusterId && drawingRect && drawingRect.sheetElem) {
        if (drawingRect.pointerId !== undefined && e.pointerId !== drawingRect.pointerId) return;
        const pt = getNormalizedPoint(e, drawingRect.sheetElem);
        setDrawingRect((prev) => prev ? { ...prev, currentX: pt.x, currentY: pt.y } : null);
        return;
      }

      // 2. Handling Dragging / Resizing
      if (dragAction && dragAction.sheetElem) {
        if (dragAction.pointerId !== undefined && e.pointerId !== dragAction.pointerId) return;
        const pt = getNormalizedPoint(e, dragAction.sheetElem);
        const dx = pt.x - dragAction.startX;
        const dy = pt.y - dragAction.startY;
        const orig = dragAction.origBox;

        const targetCluster = clusters.find((c) => c.id === dragAction.clusterId);
        if (!targetCluster) return;

        const orderedBoxes = getOrderedBoxes(targetCluster.boxes);
        const updatedBoxes = orderedBoxes.map((box) => {
          if (box.id !== dragAction.boxId) return box;

          let newX = orig.x;
          let newY = orig.y;
          let newW = orig.width;
          let newH = orig.height;
          const MIN_SIZE = 0.02;

          if (dragAction.type === 'move') {
            newX = Math.max(0, Math.min(1 - orig.width, orig.x + dx));
            newY = Math.max(0, Math.min(1 - orig.height, orig.y + dy));
          } else if (dragAction.type === 'handle') {
            const h = dragAction.handle;

            if (h.includes('e')) {
              newW = Math.max(MIN_SIZE, Math.min(1 - orig.x, orig.width + dx));
            } else if (h.includes('w')) {
              const maxDx = orig.width - MIN_SIZE;
              const actualDx = Math.max(-orig.x, Math.min(maxDx, dx));
              newX = orig.x + actualDx;
              newW = orig.width - actualDx;
            }

            if (h.includes('s')) {
              newH = Math.max(MIN_SIZE, Math.min(1 - orig.y, orig.height + dy));
            } else if (h.includes('n')) {
              const maxDy = orig.height - MIN_SIZE;
              const actualDy = Math.max(-orig.y, Math.min(maxDy, dy));
              newY = orig.y + actualDy;
              newH = orig.height - actualDy;
            }

            // Aspect ratio lock
            if (aspectRatioLock && aspectRatioLock > 0) {
              const canvas = clusterCanvases[dragAction.clusterId];
              if (canvas && canvas.width > 0 && canvas.height > 0) {
                const canvasRatio = canvas.width / canvas.height;
                const targetNormRatio = aspectRatioLock / canvasRatio;
                const origRight = orig.x + orig.width;
                const origBottom = orig.y + orig.height;

                if (h === 'n' || h === 's') {
                  const maxW = 1 - orig.x;
                  const maxH = h === 'n' ? origBottom : 1 - orig.y;
                  const minH = Math.max(MIN_SIZE, MIN_SIZE / targetNormRatio);
                  const maxAllowedH = Math.min(maxH, maxW / targetNormRatio);

                  newH = Math.min(maxAllowedH, Math.max(minH, newH));
                  newW = newH * targetNormRatio;
                  newX = orig.x;
                  newY = h === 'n' ? Math.max(0, origBottom - newH) : orig.y;
                } else {
                  const maxW = h.includes('w') ? origRight : 1 - orig.x;
                  const maxH = h.includes('n') ? origBottom : 1 - orig.y;
                  const minW = Math.max(MIN_SIZE, MIN_SIZE * targetNormRatio);
                  const maxAllowedW = Math.min(maxW, maxH * targetNormRatio);

                  newW = Math.min(maxAllowedW, Math.max(minW, newW));
                  newH = newW / targetNormRatio;
                  newX = h.includes('w') ? Math.max(0, origRight - newW) : orig.x;
                  newY = h.includes('n') ? Math.max(0, origBottom - newH) : orig.y;
                }
              }
            }
          }

          return {
            ...box,
            x: Number(newX.toFixed(4)),
            y: Number(newY.toFixed(4)),
            width: Number(newW.toFixed(4)),
            height: Number(newH.toFixed(4)),
          };
        });

        onUpdateClusterBoxes(dragAction.clusterId, normalizeBoxOrder(updatedBoxes));
      }
    };

    const handlePointerUp = (e) => {
      // Finish Drawing
      if (drawingClusterId && drawingRect) {
        if (drawingRect.pointerId !== undefined && e.pointerId !== drawingRect.pointerId) return;
        const x = Math.min(drawingRect.startX, drawingRect.currentX);
        const y = Math.min(drawingRect.startY, drawingRect.currentY);
        const w = Math.abs(drawingRect.currentX - drawingRect.startX);
        const h = Math.abs(drawingRect.currentY - drawingRect.startY);

        if (w > 0.03 && h > 0.03) {
          const targetCluster = clusters.find((c) => c.id === drawingClusterId);
          if (targetCluster) {
            const orderedBoxes = getOrderedBoxes(targetCluster.boxes);
            const newBoxId = `box_${Date.now()}`;
            const newBox = {
              id: newBoxId,
              name: `Rect ${orderedBoxes.length + 1}`,
              x: Number(x.toFixed(4)),
              y: Number(y.toFixed(4)),
              width: Number(w.toFixed(4)),
              height: Number(h.toFixed(4)),
              order: orderedBoxes.length,
            };
            onUpdateClusterBoxes(drawingClusterId, normalizeBoxOrder([...orderedBoxes, newBox]));
            onSelectBox(drawingClusterId, newBoxId);
          }
        }

        setDrawingClusterId(null);
        setDrawingRect(null);
      }

      if (dragAction) {
        if (dragAction.pointerId !== undefined && e.pointerId !== dragAction.pointerId) return;
        setDragAction(null);
      }
    };

    const handlePointerCancel = (e) => {
      if (drawingClusterId && drawingRect) {
        if (drawingRect.pointerId === undefined || e.pointerId === drawingRect.pointerId) {
          setDrawingClusterId(null);
          setDrawingRect(null);
        }
      }

      if (dragAction) {
        if (dragAction.pointerId === undefined || e.pointerId === dragAction.pointerId) {
          setDragAction(null);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [
    dragAction,
    drawingClusterId,
    drawingRect,
    clusters,
    clusterCanvases,
    aspectRatioLock,
    onUpdateClusterBoxes,
    onSelectBox,
    getNormalizedPoint,
  ]);

  // Context Menu Actions
  const handleSplit2Col = (clusterId, boxId) => {
    const cluster = clusters.find((c) => c.id === clusterId);
    if (!cluster) return;
    const orderedBoxes = getOrderedBoxes(cluster.boxes);
    const target = orderedBoxes.find((b) => b.id === boxId);
    if (!target) return;

    const halfW = Number((target.width / 2).toFixed(4));
    const box1 = { ...target, width: halfW };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `Rect ${orderedBoxes.length + 1}`,
      x: Number((target.x + halfW).toFixed(4)),
      y: target.y,
      width: halfW,
      height: target.height,
    };
    const updated = orderedBoxes.flatMap((b) => (b.id === boxId ? [box1, box2] : [b]));
    onUpdateClusterBoxes(clusterId, normalizeBoxOrder(updated));
    onSelectBox(clusterId, box1.id);
    setContextMenu(null);
  };

  const handleSplit2Row = (clusterId, boxId) => {
    const cluster = clusters.find((c) => c.id === clusterId);
    if (!cluster) return;
    const orderedBoxes = getOrderedBoxes(cluster.boxes);
    const target = orderedBoxes.find((b) => b.id === boxId);
    if (!target) return;

    const halfH = Number((target.height / 2).toFixed(4));
    const box1 = { ...target, height: halfH };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `Rect ${orderedBoxes.length + 1}`,
      x: target.x,
      y: Number((target.y + halfH).toFixed(4)),
      width: target.width,
      height: halfH,
    };
    const updated = orderedBoxes.flatMap((b) => (b.id === boxId ? [box1, box2] : [b]));
    onUpdateClusterBoxes(clusterId, normalizeBoxOrder(updated));
    onSelectBox(clusterId, box1.id);
    setContextMenu(null);
  };

  const handleReorderBox = (clusterId, boxId, direction) => {
    const cluster = clusters.find((c) => c.id === clusterId);
    if (!cluster) return;
    const reordered = reorderBox(cluster.boxes, boxId, direction);
    if (!reordered) return;
    onUpdateClusterBoxes(clusterId, reordered);
    onSelectBox(clusterId, boxId);
    setContextMenu(null);
  };

  const handleDeleteBox = (clusterId, boxId) => {
    const cluster = clusters.find((c) => c.id === clusterId);
    const orderedBoxes = getOrderedBoxes(cluster?.boxes);
    if (!cluster || orderedBoxes.length <= 1) {
      setContextMenu(null);
      return;
    }
    const remaining = normalizeBoxOrder(orderedBoxes.filter((b) => b.id !== boxId));
    onUpdateClusterBoxes(clusterId, remaining);
    onSelectBox(clusterId, remaining[0].id);
    setContextMenu(null);
  };

  const handleResetToOneBox = (clusterId) => {
    const cluster = clusters.find((c) => c.id === clusterId);
    const orderedBoxes = getOrderedBoxes(cluster?.boxes);
    if (!cluster || orderedBoxes.length <= 1) return;
    const firstBox = orderedBoxes[0];
    onUpdateClusterBoxes(clusterId, normalizeBoxOrder([firstBox]));
    onSelectBox(clusterId, firstBox.id);
  };

  return (
    <div className="briss-workspace-viewport" ref={containerRef}>
      {isLoadingOverlay && (
        <div className="briss-loading-banner">
          <span>Analyzing and creating multi-page overlay ({overlayProgress}%)...</span>
        </div>
      )}

      {/* Side-by-Side Multi-Cluster Grid */}
      <div className="briss-clusters-container">
        {clusters.map((cluster, clusterIdx) => {
          const canvas = clusterCanvases[cluster.id];
          const isCurrentCluster = cluster.id === selectedClusterId;
          const orderedBoxes = getOrderedBoxes(cluster.boxes);
          const boxCount = orderedBoxes.length;
          const clusterPagesStr = cluster.pages && cluster.pages.length > 0
            ? (cluster.pages.length > 8 ? `${cluster.pages.slice(0, 8).join(', ')}...` : cluster.pages.join(', '))
            : 'None';

          const isExcluded = cluster.isExcluded;
          const isOutlier = cluster.isOutlier;
          const outlierType = cluster.outlierType;

          return (
            <div key={cluster.id} className={`briss-cluster-card ${isExcluded ? 'cluster-card-excluded' : ''} ${isOutlier ? 'cluster-card-outlier' : ''}`}>
              {/* Cluster Title Header */}
              <div className={`briss-cluster-header ${isCurrentCluster ? 'active-header' : ''} ${isExcluded ? 'excluded-header' : ''} ${outlierType === 'wide' ? 'outlier-header-wide' : outlierType === 'narrow' ? 'outlier-header-narrow' : ''}`}>
                <div className="cluster-header-left">
                  <span className="cluster-header-title">
                    {cluster.name}
                  </span>
                  <span className="cluster-header-pages" title={`Pages: ${cluster.pages?.join(', ')}`}>
                    ({cluster.pages?.length || 0} pgs: {clusterPagesStr})
                  </span>
                </div>

                {/* Box count indicator & reset button if multiple boxes */}
                <div className="cluster-header-right">
                  {isOutlier && (
                    <span className="cluster-outlier-tag">
                      {outlierType === 'wide' ? '📊 Wide Content' : '📊 Narrow Content'}
                    </span>
                  )}
                  <span className={`cluster-box-badge ${boxCount > 1 ? 'badge-split' : ''}`}>
                    {boxCount} {boxCount === 1 ? 'Rect (1 slice/pg)' : `Rects (${boxCount} slices/pg)`}
                  </span>
                  {boxCount > 1 && (
                    <button
                      className="cluster-btn-reset-boxes"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleResetToOneBox(cluster.id);
                      }}
                      title="Reset to single rectangle (1 slice per page)"
                    >
                      <RotateCcw size={10} />
                      <span>Reset to 1</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Cluster Page Canvas Sheet */}
              <div
                className="briss-page-sheet"
                style={{
                  width: `${Math.round((canvas ? canvas.width : 420) * zoom)}px`,
                  height: `${Math.round((canvas ? canvas.height : 600) * zoom)}px`,
                }}
                onPointerDown={(e) => handleSheetPointerDown(e, cluster, e.currentTarget)}
              >
                {/* Overlay Canvas */}
                {canvas && (
                  <canvas
                    ref={(node) => {
                      if (node) {
                        node.width = canvas.width;
                        node.height = canvas.height;
                        const ctx = node.getContext('2d');
                        ctx.drawImage(canvas, 0, 0);
                      }
                    }}
                    className="briss-overlay-canvas"
                  />
                )}

                {/* Inverted Cutout Shaded Mask (Classic Briss darkened margins) */}
                <svg className="briss-cutout-mask" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <path
                    fill="rgba(30, 41, 59, 0.42)"
                    fillRule="evenodd"
                    d={[
                      // Outer boundary (entire sheet)
                      'M 0 0 L 100 0 L 100 100 L 0 100 Z',
                      // Inner cutouts for each rectangle
                      ...orderedBoxes.map((b) => {
                        const x1 = b.x * 100;
                        const y1 = b.y * 100;
                        const x2 = (b.x + b.width) * 100;
                        const y2 = (b.y + b.height) * 100;
                        return `M ${x1} ${y1} L ${x2} ${y1} L ${x2} ${y2} L ${x1} ${y2} Z`;
                      }),
                    ].join(' ')}
                  />
                </svg>

                {/* Drawn Crop Rectangles */}
                {orderedBoxes.map((box, boxIdx) => {
                  const isSelected = box.id === selectedBoxId && cluster.id === selectedClusterId;

                  return (
                    <div
                      key={box.id}
                      className={`briss-crop-rect ${isSelected ? 'selected' : ''}`}
                      style={{
                        left: `${box.x * 100}%`,
                        top: `${box.y * 100}%`,
                        width: `${box.width * 100}%`,
                        height: `${box.height * 100}%`,
                      }}
                      onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement)}
                      onContextMenu={(e) => handleRectContextMenu(e, cluster, box)}
                    >
                      {/* Number Badge (1, 2, 3...) */}
                      <div className="briss-rect-number-badge" title={`Slice Order: ${boxIdx + 1}`}>
                        {boxIdx + 1}
                      </div>

                      {/* Quick Delete '✕' Button on rectangle */}
                      {orderedBoxes.length > 1 && (
                        <button
                          className="rect-btn-delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteBox(cluster.id, box.id);
                          }}
                          title="Delete this extra rectangle"
                        >
                          ✕
                        </button>
                      )}

                      {/* Resize Handles (8 classic solid handles) */}
                      {isSelected && (
                        <>
                          <div
                            className="briss-rect-handle handle-nw"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 'nw')}
                          />
                          <div
                            className="briss-rect-handle handle-ne"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 'ne')}
                          />
                          <div
                            className="briss-rect-handle handle-se"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 'se')}
                          />
                          <div
                            className="briss-rect-handle handle-sw"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 'sw')}
                          />

                          <div
                            className="briss-rect-handle handle-n"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 'n')}
                          />
                          <div
                            className="briss-rect-handle handle-e"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 'e')}
                          />
                          <div
                            className="briss-rect-handle handle-s"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 's')}
                          />
                          <div
                            className="briss-rect-handle handle-w"
                            onPointerDown={(e) => handleRectPointerDown(e, cluster, box, e.currentTarget.parentElement.parentElement, 'w')}
                          />
                        </>
                      )}
                    </div>
                  );
                })}

                {/* Active Drawing Preview */}
                {drawingClusterId === cluster.id && drawingRect && (
                  <div
                    className="briss-crop-rect-preview"
                    style={{
                      left: `${Math.min(drawingRect.startX, drawingRect.currentX) * 100}%`,
                      top: `${Math.min(drawingRect.startY, drawingRect.currentY) * 100}%`,
                      width: `${Math.abs(drawingRect.currentX - drawingRect.startX) * 100}%`,
                      height: `${Math.abs(drawingRect.currentY - drawingRect.startY) * 100}%`,
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && (() => {
        const contextCluster = clusters.find((c) => c.id === contextMenu.clusterId);
        const contextOrderedBoxes = getOrderedBoxes(contextCluster?.boxes);
        const contextBoxIdx = contextOrderedBoxes.findIndex((b) => b.id === contextMenu.boxId);
        const canReorder = contextOrderedBoxes.length >= 2 && contextBoxIdx !== -1;
        const canDeleteBox = contextOrderedBoxes.length > 1;
        const isFirstSlice = contextBoxIdx <= 0;
        const isLastSlice = contextBoxIdx >= contextOrderedBoxes.length - 1;
        return (
          <div
            ref={contextMenuRef}
            className="briss-context-menu"
            style={{ top: `${contextMenu.top}px`, left: `${contextMenu.left}px` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="context-item"
              onClick={() => {
                onAutoSnapBox(contextMenu.clusterId, contextMenu.boxId);
                setContextMenu(null);
              }}
            >
              Auto-Crop to Content
            </div>
            <div
              className="context-item"
              onClick={() => handleSplit2Col(contextMenu.clusterId, contextMenu.boxId)}
            >
              Split Vertically (2-Columns)
            </div>
            <div
              className="context-item"
              onClick={() => handleSplit2Row(contextMenu.clusterId, contextMenu.boxId)}
            >
              Split Horizontally (2-Rows)
            </div>
            {canReorder && (
              <>
                <div className="context-sep" />
                <div
                  className={`context-item ${isFirstSlice ? 'disabled' : ''}`}
                  aria-disabled={isFirstSlice}
                  onClick={() => {
                    if (!isFirstSlice) {
                      handleReorderBox(contextMenu.clusterId, contextMenu.boxId, -1);
                    }
                  }}
                >
                  Move Slice Earlier
                </div>
                <div
                  className={`context-item ${isLastSlice ? 'disabled' : ''}`}
                  aria-disabled={isLastSlice}
                  onClick={() => {
                    if (!isLastSlice) {
                      handleReorderBox(contextMenu.clusterId, contextMenu.boxId, 1);
                    }
                  }}
                >
                  Move Slice Later
                </div>
              </>
            )}
            <div className="context-sep" />
            <div
              className={`context-item text-danger${canDeleteBox ? '' : ' disabled'}`}
              aria-disabled={!canDeleteBox}
              title={canDeleteBox ? 'Delete this rectangle' : 'At least one rectangle is required'}
              onClick={() => handleDeleteBox(contextMenu.clusterId, contextMenu.boxId)}
            >
              Delete Rectangle
            </div>
          </div>
        );
      })()}
    </div>
  );
}
