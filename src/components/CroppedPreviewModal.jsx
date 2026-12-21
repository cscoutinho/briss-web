import React, { useState, useEffect, useRef } from 'react';
import { renderPageToCanvas } from '../utils/pdfEngine';

export default function CroppedPreviewModal({
  isOpen,
  onClose,
  pdfJsDoc,
  clusters,
  pageAssignments,
  numPages,
  onExport,
}) {
  const [outputItems, setOutputItems] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [zoom, setZoom] = useState(1.0);
  const [loading, setLoading] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });

  const canvasRef = useRef(null);

  // Build the list of all output slices (source page + crop box)
  useEffect(() => {
    if (!isOpen) {
      setCanvasSize({ width: 0, height: 0 });
      return;
    }
    if (!pdfJsDoc || !clusters || clusters.length === 0) return;

    const clusterMap = new Map();
    clusters.forEach((c) => clusterMap.set(c.id, c));

    const items = [];
    for (let p = 1; p <= numPages; p++) {
      const clusterId = pageAssignments[p] || clusters[0]?.id;
      const cluster = clusterMap.get(clusterId) || clusters[0];
      const boxes = cluster?.boxes?.length > 0
        ? cluster.boxes
        : [{ x: 0, y: 0, width: 1, height: 1, name: 'Rect 1' }];

      // Sort boxes by reading order
      const sortedBoxes = [...boxes].sort((a, b) => {
        const yDiff = a.y - b.y;
        if (Math.abs(yDiff) > 0.1) return yDiff;
        return a.x - b.x;
      });

      sortedBoxes.forEach((box, boxIdx) => {
        items.push({
          sourcePage: p,
          box,
          boxIndex: boxIdx + 1,
          totalBoxesOnPage: sortedBoxes.length,
          clusterName: cluster?.name,
        });
      });
    }

    setOutputItems(items);
    setCurrentIndex(0);
  }, [isOpen, pdfJsDoc, clusters, pageAssignments, numPages]);

  // Render current slice onto preview canvas
  useEffect(() => {
    if (!isOpen || !pdfJsDoc || outputItems.length === 0) return;
    const currentItem = outputItems[currentIndex];
    if (!currentItem) return;

    let isMounted = true;
    setLoading(true);

    renderPageToCanvas(pdfJsDoc, currentItem.sourcePage, 1.8)
      .then((fullCanvas) => {
        if (!isMounted || !canvasRef.current) return;

        const box = currentItem.box;
        const cropX = Math.max(0, Math.round(box.x * fullCanvas.width));
        const cropY = Math.max(0, Math.round(box.y * fullCanvas.height));
        const cropW = Math.max(1, Math.round(box.width * fullCanvas.width));
        const cropH = Math.max(1, Math.round(box.height * fullCanvas.height));

        const safeW = Math.min(cropW, fullCanvas.width - cropX);
        const safeH = Math.min(cropH, fullCanvas.height - cropY);

        const targetCanvas = canvasRef.current;
        targetCanvas.width = safeW;
        targetCanvas.height = safeH;
        setCanvasSize({ width: safeW, height: safeH });

        const ctx = targetCanvas.getContext('2d');
        ctx.clearRect(0, 0, safeW, safeH);
        ctx.drawImage(
          fullCanvas,
          cropX,
          cropY,
          safeW,
          safeH,
          0,
          0,
          safeW,
          safeH
        );

        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to render preview page:', err);
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, pdfJsDoc, outputItems, currentIndex]);

  if (!isOpen) return null;

  const currentItem = outputItems[currentIndex];
  const holderStyle = canvasSize.width > 0 && canvasSize.height > 0
    ? {
        width: `${Math.round(canvasSize.width * zoom)}px`,
        height: `${Math.round(canvasSize.height * zoom)}px`,
      }
    : undefined;

  return (
    <div className="briss-dialog-backdrop" onClick={onClose}>
      <div className="briss-dialog briss-preview-dialog" onClick={(e) => e.stopPropagation()}>
        {/* Title bar */}
        <div className="dialog-title-bar">
          <span>
            Preview Result — Page {currentIndex + 1} of {outputItems.length}
            {currentItem ? ` (Source Page ${currentItem.sourcePage}${currentItem.totalBoxesOnPage > 1 ? ` • Box ${currentItem.boxIndex}` : ''})` : ''}
          </span>
          <button className="dialog-close-x" onClick={onClose} title="Close Preview">✕</button>
        </div>

        {/* Viewport Area */}
        <div className="briss-preview-viewport">
          {loading && (
            <div className="preview-loading-tag">
              <div className="briss-spinner" style={{ width: 16, height: 16 }} />
              <span>Rendering page...</span>
            </div>
          )}

          <div
            className="preview-canvas-holder"
            style={holderStyle}
          >
            <canvas ref={canvasRef} className="briss-preview-canvas" />
          </div>
        </div>

        {/* Bottom Control Bar */}
        <div className="dialog-button-bar preview-button-bar">
          <div className="preview-nav-group">
            <button
              className="briss-btn"
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex <= 0}
            >
              ◀ Previous
            </button>

            <span className="preview-counter-label">
              {currentIndex + 1} / {outputItems.length}
            </span>

            <button
              className="briss-btn"
              onClick={() => setCurrentIndex((i) => Math.min(outputItems.length - 1, i + 1))}
              disabled={currentIndex >= outputItems.length - 1}
            >
              Next ▶
            </button>
          </div>

          <div className="preview-zoom-group">
            <button
              className="briss-btn btn-sm"
              onClick={() => setZoom((z) => Math.max(0.3, Number((z - 0.15).toFixed(2))))}
            >
              Zoom -
            </button>
            <span className="preview-zoom-label">{Math.round(zoom * 100)}%</span>
            <button
              className="briss-btn btn-sm"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
            >
              Zoom +
            </button>
          </div>

          <div className="preview-actions-group">
            <button className="briss-btn" onClick={onClose}>
              Close
            </button>
            <button
              className="briss-btn btn-primary"
              onClick={onExport}
            >
              Crop PDF...
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
