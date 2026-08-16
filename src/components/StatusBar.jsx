import React from 'react';

export default function StatusBar({
  fileName,
  numPages,
  clusters,
  selectedClusterId,
  selectedBoxId,
  zoomPercent,
  isExporting,
  exportProgress,
}) {
  const totalBoxes = clusters.reduce((acc, c) => acc + (c.boxes?.length || 0), 0);
  const activeCluster = clusters.find((c) => c.id === selectedClusterId);

  return (
    <div className="briss-statusbar">
      <div className="statusbar-left">
        {fileName ? (
          <span>
            <strong>File:</strong> {fileName} ({numPages} {numPages === 1 ? 'page' : 'pages'}) •{' '}
            <strong>Clusters:</strong> {clusters.length} • <strong>Total Rectangles:</strong> {totalBoxes}
          </span>
        ) : (
          <span>Ready. Open a PDF document (File → Load File...)</span>
        )}
      </div>

      <div className="statusbar-right">
        {isExporting ? (
          <span className="statusbar-exporting">
            Cropping and exporting PDF: {exportProgress}%
          </span>
        ) : (
          <span>
            {activeCluster ? `Selected: ${activeCluster.name}` : ''} | Zoom: {zoomPercent}%
          </span>
        )}
      </div>
    </div>
  );
}
