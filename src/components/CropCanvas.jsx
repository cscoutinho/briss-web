import React, { useRef, useEffect, useState, useCallback } from 'react';
import { 
  ZoomIn, 
  ZoomOut, 
  Maximize, 
  RotateCcw, 
  Columns, 
  Rows, 
  Target, 
  Plus, 
  Trash2, 
  Copy,
  Move
} from 'lucide-react';
import { COLOR_PALETTE } from '../utils/clustering';

export default function CropCanvas({
  overlayCanvas,
  activeCluster,
  selectedBoxId,
  onSelectBox,
  onUpdateBoxes,
  onAutoSnapBox,
  isLoadingOverlay,
  overlayProgress,
  aspectRatioLock,
}) {
  const containerRef = useRef(null);
  const canvasHolderRef = useRef(null);

  // Viewport transformation state
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  // Dragging & Resizing state for Crop Boxes
  const [dragAction, setDragAction] = useState(null); 
  // { type: 'move' | 'handle', handle: 'nw'|'ne'|'se'|'sw'|'n'|'s'|'e'|'w', boxId, startX, startY, origBox }
  const [drawingNewBox, setDrawingNewBox] = useState(null); 
  // { startX, startY, currentX, currentY }

  const boxes = activeCluster?.boxes || [];
  const selectedBox = boxes.find((b) => b.id === selectedBoxId) || boxes[0];

  // Auto-fit zoom on initial load or cluster change
  useEffect(() => {
    if (overlayCanvas && containerRef.current) {
      const containerWidth = containerRef.current.clientWidth - 64;
      const containerHeight = containerRef.current.clientHeight - 64;
      if (containerWidth > 0 && containerHeight > 0) {
        const scaleW = containerWidth / overlayCanvas.width;
        const scaleH = containerHeight / overlayCanvas.height;
        const fitScale = Math.min(scaleW, scaleH, 1.2);
        setZoom(Number(Math.max(0.2, fitScale).toFixed(2)));
        setPan({ x: 0, y: 0 });
      }
    }
  }, [overlayCanvas, activeCluster?.id]);

  // Helper to convert screen pointer event to normalized (0..1) canvas coordinates
  const getNormalizedPoint = useCallback((e) => {
    if (!canvasHolderRef.current || !overlayCanvas) return { x: 0, y: 0 };
    const rect = canvasHolderRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
  }, [overlayCanvas]);

  // Start Panning
  const handlePanStart = (e) => {
    // Only pan if clicking on empty background or middle click or space key held
    if (e.target === containerRef.current || e.button === 1 || e.altKey) {
      setIsPanning(true);
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      setPanStart({ x: clientX - pan.x, y: clientY - pan.y });
    }
  };

  // Start Drawing a New Box
  const handleCanvasMouseDown = (e) => {
    if (e.button !== 0 || isPanning) return;
    if (e.target.closest('.crop-box') || e.target.closest('.canvas-toolbar')) return;

    const pt = getNormalizedPoint(e);
    setDrawingNewBox({
      startX: pt.x,
      startY: pt.y,
      currentX: pt.x,
      currentY: pt.y,
    });
  };

  // Start Dragging or Resizing a Crop Box
  const handleBoxMouseDown = (e, box, handleType = null) => {
    e.stopPropagation();
    if (e.button !== 0) return;

    onSelectBox(box.id);
    const pt = getNormalizedPoint(e);

    setDragAction({
      type: handleType ? 'handle' : 'move',
      handle: handleType,
      boxId: box.id,
      startX: pt.x,
      startY: pt.y,
      origBox: { ...box },
    });
  };

  // Global Pointer Move
  useEffect(() => {
    const handlePointerMove = (e) => {
      // 1. Handling Viewport Panning
      if (isPanning) {
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        setPan({
          x: clientX - panStart.x,
          y: clientY - panStart.y,
        });
        return;
      }

      // 2. Handling Drawing New Box
      if (drawingNewBox) {
        const pt = getNormalizedPoint(e);
        setDrawingNewBox((prev) => prev ? { ...prev, currentX: pt.x, currentY: pt.y } : null);
        return;
      }

      // 3. Handling Box Move / Resize
      if (dragAction) {
        const pt = getNormalizedPoint(e);
        const dx = pt.x - dragAction.startX;
        const dy = pt.y - dragAction.startY;
        const orig = dragAction.origBox;

        const updatedBoxes = boxes.map((box) => {
          if (box.id !== dragAction.boxId) return box;

          let newX = orig.x;
          let newY = orig.y;
          let newW = orig.width;
          let newH = orig.height;

          const MIN_SIZE = 0.03;

          if (dragAction.type === 'move') {
            newX = Math.max(0, Math.min(1 - orig.width, orig.x + dx));
            newY = Math.max(0, Math.min(1 - orig.height, orig.y + dy));
          } else if (dragAction.type === 'handle') {
            const h = dragAction.handle;

            // Horizontal resizing
            if (h.includes('e')) {
              newW = Math.max(MIN_SIZE, Math.min(1 - orig.x, orig.width + dx));
            } else if (h.includes('w')) {
              const maxDx = orig.width - MIN_SIZE;
              const actualDx = Math.max(-orig.x, Math.min(maxDx, dx));
              newX = orig.x + actualDx;
              newW = orig.width - actualDx;
            }

            // Vertical resizing
            if (h.includes('s')) {
              newH = Math.max(MIN_SIZE, Math.min(1 - orig.y, orig.height + dy));
            } else if (h.includes('n')) {
              const maxDy = orig.height - MIN_SIZE;
              const actualDy = Math.max(-orig.y, Math.min(maxDy, dy));
              newY = orig.y + actualDy;
              newH = orig.height - actualDy;
            }

            // Apply Aspect Ratio Lock if set
            if (aspectRatioLock && aspectRatioLock > 0) {
              // width / height = aspectRatioLock => newW = newH * (aspectRatioLock * (canvasH / canvasW))
              if (overlayCanvas) {
                const canvasRatio = overlayCanvas.width / overlayCanvas.height;
                const targetNormRatio = aspectRatioLock / canvasRatio;

                if (h === 'e' || h === 'w') {
                  newH = Math.min(1 - newY, newW / targetNormRatio);
                } else if (h === 's' || h === 'n') {
                  newW = Math.min(1 - newX, newH * targetNormRatio);
                } else {
                  newH = Math.min(1 - newY, newW / targetNormRatio);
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

        onUpdateBoxes(updatedBoxes);
      }
    };

    const handlePointerUp = () => {
      if (isPanning) {
        setIsPanning(false);
      }

      if (drawingNewBox) {
        const x = Math.min(drawingNewBox.startX, drawingNewBox.currentX);
        const y = Math.min(drawingNewBox.startY, drawingNewBox.currentY);
        const w = Math.abs(drawingNewBox.currentX - drawingNewBox.startX);
        const h = Math.abs(drawingNewBox.currentY - drawingNewBox.startY);

        if (w > 0.04 && h > 0.04) {
          const newBoxId = `box_${Date.now()}`;
          const colorIdx = boxes.length % COLOR_PALETTE.length;
          const newBox = {
            id: newBoxId,
            name: `Box ${boxes.length + 1}`,
            color: COLOR_PALETTE[colorIdx],
            x: Number(x.toFixed(4)),
            y: Number(y.toFixed(4)),
            width: Number(w.toFixed(4)),
            height: Number(h.toFixed(4)),
          };
          onUpdateBoxes([...boxes, newBox]);
          onSelectBox(newBoxId);
        }
        setDrawingNewBox(null);
      }

      if (dragAction) {
        setDragAction(null);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isPanning, panStart, dragAction, drawingNewBox, boxes, onUpdateBoxes, onSelectBox, getNormalizedPoint, aspectRatioLock, overlayCanvas]);

  // Keyboard navigation & nudging
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

      if (selectedBox) {
        const step = e.shiftKey ? 0.03 : 0.005;
        let dx = 0;
        let dy = 0;

        if (e.key === 'ArrowLeft') dx = -step;
        else if (e.key === 'ArrowRight') dx = step;
        else if (e.key === 'ArrowUp') dy = -step;
        else if (e.key === 'ArrowDown') dy = step;
        else if (e.key === 'Delete' || e.key === 'Backspace') {
          if (boxes.length > 1) {
            handleDeleteBox(selectedBox.id);
          }
          return;
        }

        if (dx !== 0 || dy !== 0) {
          e.preventDefault();
          const updated = boxes.map((b) => {
            if (b.id !== selectedBox.id) return b;
            return {
              ...b,
              x: Math.max(0, Math.min(1 - b.width, Number((b.x + dx).toFixed(4)))),
              y: Math.max(0, Math.min(1 - b.height, Number((b.y + dy).toFixed(4)))),
            };
          });
          onUpdateBoxes(updated);
        }
      }

      // Zoom keys
      if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.2, Number((z - 0.15).toFixed(2))));
      } else if (e.key === '0') {
        setZoom(1.0);
        setPan({ x: 0, y: 0 });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedBox, boxes, onUpdateBoxes]);

  // Box Action: Split 2 Columns (Vertical Split)
  const handleSplitColumns = (boxId) => {
    const target = boxes.find((b) => b.id === boxId);
    if (!target) return;

    const halfW = Number((target.width / 2).toFixed(4));
    const box1 = {
      ...target,
      width: halfW,
      name: `${target.name} Left`,
    };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `${target.name} Right`,
      color: COLOR_PALETTE[(boxes.length + 1) % COLOR_PALETTE.length],
      x: Number((target.x + halfW).toFixed(4)),
      y: target.y,
      width: halfW,
      height: target.height,
    };

    const newBoxes = boxes.flatMap((b) => (b.id === boxId ? [box1, box2] : [b]));
    onUpdateBoxes(newBoxes);
    onSelectBox(box1.id);
  };

  // Box Action: Split 2 Rows (Horizontal Split)
  const handleSplitRows = (boxId) => {
    const target = boxes.find((b) => b.id === boxId);
    if (!target) return;

    const halfH = Number((target.height / 2).toFixed(4));
    const box1 = {
      ...target,
      height: halfH,
      name: `${target.name} Top`,
    };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `${target.name} Bottom`,
      color: COLOR_PALETTE[(boxes.length + 1) % COLOR_PALETTE.length],
      x: target.x,
      y: Number((target.y + halfH).toFixed(4)),
      width: target.width,
      height: halfH,
    };

    const newBoxes = boxes.flatMap((b) => (b.id === boxId ? [box1, box2] : [b]));
    onUpdateBoxes(newBoxes);
    onSelectBox(box1.id);
  };

  // Box Action: Duplicate Box
  const handleDuplicateBox = (boxId) => {
    const target = boxes.find((b) => b.id === boxId);
    if (!target) return;

    const newBox = {
      ...target,
      id: `box_${Date.now()}`,
      name: `Box ${boxes.length + 1}`,
      color: COLOR_PALETTE[boxes.length % COLOR_PALETTE.length],
      x: Math.min(1 - target.width, Number((target.x + 0.04).toFixed(4))),
      y: Math.min(1 - target.height, Number((target.y + 0.04).toFixed(4))),
    };
    onUpdateBoxes([...boxes, newBox]);
    onSelectBox(newBox.id);
  };

  // Box Action: Delete Box
  const handleDeleteBox = (boxId) => {
    if (boxes.length <= 1) return;
    const remaining = boxes.filter((b) => b.id !== boxId);
    onUpdateBoxes(remaining);
    onSelectBox(remaining[0].id);
  };

  // Box Action: Add New Box
  const handleAddNewBox = () => {
    const newBox = {
      id: `box_${Date.now()}`,
      name: `Box ${boxes.length + 1}`,
      color: COLOR_PALETTE[boxes.length % COLOR_PALETTE.length],
      x: 0.15,
      y: 0.15,
      width: 0.7,
      height: 0.7,
    };
    onUpdateBoxes([...boxes, newBox]);
    onSelectBox(newBox.id);
  };

  return (
    <div 
      className={`crop-canvas-viewport ${isPanning ? 'panning' : ''}`}
      ref={containerRef}
      onMouseDown={handlePanStart}
    >
      {/* Floating Canvas Viewport Tools */}
      <div className="canvas-toolbar">
        <button 
          className="tool-btn" 
          onClick={() => setZoom((z) => Math.max(0.2, Number((z - 0.15).toFixed(2))))}
          title="Zoom Out (-)"
        >
          <ZoomOut size={16} />
        </button>
        <span className="zoom-label">{Math.round(zoom * 100)}%</span>
        <button 
          className="tool-btn" 
          onClick={() => setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))))}
          title="Zoom In (+)"
        >
          <ZoomIn size={16} />
        </button>
        <div className="toolbar-divider" />
        <button 
          className="tool-btn" 
          onClick={() => {
            if (overlayCanvas && containerRef.current) {
              const containerWidth = containerRef.current.clientWidth - 64;
              const containerHeight = containerRef.current.clientHeight - 64;
              const scaleW = containerWidth / overlayCanvas.width;
              const scaleH = containerHeight / overlayCanvas.height;
              setZoom(Number(Math.min(scaleW, scaleH, 1.2).toFixed(2)));
              setPan({ x: 0, y: 0 });
            }
          }}
          title="Fit to Screen"
        >
          <Maximize size={16} />
        </button>
        <button 
          className="tool-btn" 
          onClick={() => { setZoom(1.0); setPan({ x: 0, y: 0 }); }}
          title="Reset Zoom (100%)"
        >
          <RotateCcw size={16} />
        </button>
        <div className="toolbar-divider" />
        <button 
          className="tool-btn btn-highlight" 
          onClick={handleAddNewBox}
          title="Add another crop box (for 2-column or grid splitting)"
        >
          <Plus size={15} />
          <span>Add Box</span>
        </button>
      </div>

      {/* Loading Overlay Spinner */}
      {isLoadingOverlay && (
        <div className="canvas-loading-backdrop">
          <div className="loading-card">
            <div className="spinner" />
            <h3>Rendering Ghost Overlay...</h3>
            <p>Compositing all pages in this group ({overlayProgress}%)</p>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${overlayProgress}%` }} />
            </div>
          </div>
        </div>
      )}

      {/* Main Canvas + Interactive Crop Overlay Layer */}
      {overlayCanvas && (
        <div 
          className="canvas-transform-wrapper"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          <div 
            ref={canvasHolderRef}
            className="canvas-holder shadow-paper"
            style={{
              width: `${overlayCanvas.width}px`,
              height: `${overlayCanvas.height}px`,
            }}
            onMouseDown={handleCanvasMouseDown}
          >
            {/* Background Rendered Overlay Canvas */}
            <canvas
              ref={(node) => {
                if (node && overlayCanvas) {
                  node.width = overlayCanvas.width;
                  node.height = overlayCanvas.height;
                  const ctx = node.getContext('2d');
                  ctx.drawImage(overlayCanvas, 0, 0);
                }
              }}
              className="rendered-bg-canvas"
            />

            {/* Interactive Crop Boxes */}
            {boxes.map((box, index) => {
              const isSelected = box.id === (selectedBox?.id || boxes[0]?.id);
              const boxColor = box.color || COLOR_PALETTE[index % COLOR_PALETTE.length];

              return (
                <div
                  key={box.id}
                  className={`crop-box ${isSelected ? 'selected' : ''}`}
                  style={{
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.width * 100}%`,
                    height: `${box.height * 100}%`,
                    '--box-color': boxColor,
                  }}
                  onMouseDown={(e) => handleBoxMouseDown(e, box)}
                >
                  {/* Floating Action Badge on Box */}
                  <div className="crop-box-badge">
                    <span className="badge-name">{box.name || `Box ${index + 1}`}</span>
                    <span className="badge-dim">
                      {Math.round(box.width * 100)}% × {Math.round(box.height * 100)}%
                    </span>

                    {isSelected && (
                      <div className="badge-actions" onMouseDown={(e) => e.stopPropagation()}>
                        <button
                          className="badge-btn"
                          onClick={() => handleSplitColumns(box.id)}
                          title="Split into 2 Columns (Vertical Split)"
                        >
                          <Columns size={12} />
                          <span>2-Col</span>
                        </button>
                        <button
                          className="badge-btn"
                          onClick={() => handleSplitRows(box.id)}
                          title="Split into 2 Rows (Horizontal Split)"
                        >
                          <Rows size={12} />
                          <span>2-Row</span>
                        </button>
                        <button
                          className="badge-btn"
                          onClick={() => onAutoSnapBox(box.id)}
                          title="Auto-Snap to Text Content Margins"
                        >
                          <Target size={12} />
                          <span>Auto</span>
                        </button>
                        <button
                          className="badge-btn"
                          onClick={() => handleDuplicateBox(box.id)}
                          title="Duplicate Box"
                        >
                          <Copy size={12} />
                        </button>
                        {boxes.length > 1 && (
                          <button
                            className="badge-btn btn-danger"
                            onClick={() => handleDeleteBox(box.id)}
                            title="Delete this box"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Move Center Crosshair */}
                  <div className="crop-box-move-handle" title="Drag to move box">
                    <Move size={16} />
                  </div>

                  {/* 8 Resize Handles */}
                  {isSelected && (
                    <>
                      {/* Corners */}
                      <div 
                        className="crop-handle handle-nw" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 'nw')} 
                      />
                      <div 
                        className="crop-handle handle-ne" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 'ne')} 
                      />
                      <div 
                        className="crop-handle handle-se" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 'se')} 
                      />
                      <div 
                        className="crop-handle handle-sw" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 'sw')} 
                      />

                      {/* Edges */}
                      <div 
                        className="crop-handle handle-n" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 'n')} 
                      />
                      <div 
                        className="crop-handle handle-e" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 'e')} 
                      />
                      <div 
                        className="crop-handle handle-s" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 's')} 
                      />
                      <div 
                        className="crop-handle handle-w" 
                        onMouseDown={(e) => handleBoxMouseDown(e, box, 'w')} 
                      />
                    </>
                  )}
                </div>
              );
            })}

            {/* In-progress Drag Box Drawing Preview */}
            {drawingNewBox && (
              <div
                className="crop-box-drawing-preview"
                style={{
                  left: `${Math.min(drawingNewBox.startX, drawingNewBox.currentX) * 100}%`,
                  top: `${Math.min(drawingNewBox.startY, drawingNewBox.currentY) * 100}%`,
                  width: `${Math.abs(drawingNewBox.currentX - drawingNewBox.startX) * 100}%`,
                  height: `${Math.abs(drawingNewBox.currentY - drawingNewBox.startY) * 100}%`,
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
