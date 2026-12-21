import React, { useState, useEffect } from 'react';
import { RotateCcw, AlertTriangle, Lock } from 'lucide-react';

function buildDefaultOutputName(fileName) {
  const normalized = (fileName || '').trim() || 'document.pdf';
  const base = normalized.replace(/\.pdf$/i, '') || 'document';
  return `${base}_cropped.pdf`;
}

export default function CropDialog({
  isOpen,
  onClose,
  fileName,
  numPages,
  clusters,
  pageAssignments,
  onConfirmCrop,
  onResetAllToOneBox,
  isExporting,
  exportProgress,
  isEncrypted = false,
}) {
  const [outputName, setOutputName] = useState(() => buildDefaultOutputName(fileName));

  useEffect(() => {
    setOutputName(buildDefaultOutputName(fileName));
  }, [fileName, isOpen]);

  if (!isOpen) return null;

  // Calculate cluster breakdown
  const clusterMap = new Map();
  clusters.forEach((c) => clusterMap.set(c.id, c));

  const clusterBreakdown = clusters.map((cluster) => {
    const pagesCount = cluster.pages?.length || 0;
    const boxCount = cluster.boxes?.length || 1;
    const outputPages = pagesCount * boxCount;
    return {
      id: cluster.id,
      name: cluster.name,
      pagesCount,
      boxCount,
      outputPages,
    };
  });

  const totalOutputPages = clusterBreakdown.reduce((acc, c) => acc + c.outputPages, 0);
  const hasMultipleBoxes = clusters.some((c) => (c.boxes?.length || 0) > 1);

  return (
    <div className="briss-dialog-backdrop" onClick={onClose}>
      <div className="briss-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-title-bar">
          <span>Crop PDF</span>
          <button className="dialog-close-x" onClick={onClose}>✕</button>
        </div>

        <div className="dialog-content">
          <div className="dialog-row">
            <label>Destination File Name:</label>
            <input
              type="text"
              className="dialog-input"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              disabled={isExporting}
            />
          </div>

          {isEncrypted && (
            <div className="dialog-encrypted-warning" role="alert">
              <div className="warn-icon-row">
                <Lock size={14} className="text-warning" />
                <span>
                  <strong>Permissions-protected PDF:</strong> This file is encrypted and will be exported as high-resolution rasterized pages so it opens cleanly without corruption. Text selection will not be preserved in the exported copy.
                </span>
              </div>
            </div>
          )}

          {/* Cluster Slicing Breakdown Table */}
          <div className="dialog-info-box">
            <div className="dialog-breakdown-header">
              <strong>Document Page Slices:</strong>
              <span>{numPages} input pages → <strong>{totalOutputPages} output pages</strong></span>
            </div>

            <table className="breakdown-table">
              <thead>
                <tr>
                  <th>Cluster</th>
                  <th>Input Pages</th>
                  <th>Rectangles</th>
                  <th>Output Slices</th>
                </tr>
              </thead>
              <tbody>
                {clusterBreakdown.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>{item.pagesCount}</td>
                    <td className={item.boxCount > 1 ? 'text-warn-bold' : ''}>
                      {item.boxCount} {item.boxCount > 1 ? '(Multi-Crop)' : ''}
                    </td>
                    <td><strong>{item.outputPages}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>

            {hasMultipleBoxes && (
              <div className="dialog-multibox-warning">
                <div className="warn-icon-row">
                  <AlertTriangle size={14} className="text-warning" />
                  <span>
                    Some clusters have multiple rectangles (e.g. 2-column split), so each page in that cluster will be duplicated into multiple output pages.
                  </span>
                </div>
                {onResetAllToOneBox && (
                  <button
                    className="briss-btn btn-sm btn-warn-reset"
                    onClick={onResetAllToOneBox}
                    type="button"
                  >
                    <RotateCcw size={12} />
                    <span>Reset All to 1 Rectangle ({numPages} Output Pages)</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {isExporting && (
            <div className="dialog-progress-row">
              <div className="briss-progress-track">
                <div className="briss-progress-fill" style={{ width: `${exportProgress}%` }} />
              </div>
              <span className="progress-text">{exportProgress}%</span>
            </div>
          )}
        </div>

        <div className="dialog-button-bar">
          <button className="briss-btn" onClick={onClose} disabled={isExporting}>
            Cancel
          </button>
          <button
            className="briss-btn btn-primary"
            onClick={() => onConfirmCrop(outputName.trim() || buildDefaultOutputName(fileName))}
            disabled={isExporting}
          >
            {isExporting ? 'Cropping...' : `Crop & Save PDF (${totalOutputPages} Pages)`}
          </button>
        </div>
      </div>
    </div>
  );
}
