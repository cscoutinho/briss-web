import React from 'react';
import { 
  FolderOpen, 
  Scissors, 
  Eye, 
  Sparkles, 
  PlusSquare, 
  Columns, 
  ZoomIn, 
  ZoomOut, 
  Maximize, 
  HelpCircle
} from 'lucide-react';

export default function Toolbar({
  onLoadFile,
  onCropPdf,
  onPreview,
  onAutoCropAll,
  onAddNewBox,
  onSplit2Col,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onOpenHelp,
  hasDocument,
  hasSelectedBox,
  zoomPercent,
}) {
  return (
    <div className="briss-toolbar">
      <div className="toolbar-group">
        <button
          className="briss-tb-btn"
          onClick={onLoadFile}
          title="Load File (Ctrl+O)"
        >
          <FolderOpen size={16} />
          <span>Load File</span>
        </button>
      </div>

      <div className="toolbar-sep" />

      <div className="toolbar-group">
        <button
          className="briss-tb-btn btn-action-primary"
          onClick={onCropPdf}
          disabled={!hasDocument}
          title="Crop and Save PDF"
        >
          <Scissors size={16} />
          <span>Crop PDF</span>
        </button>

        <button
          className="briss-tb-btn"
          onClick={onPreview}
          disabled={!hasDocument}
          title="Preview Cropped Output"
        >
          <Eye size={16} />
          <span>Preview</span>
        </button>

        <button
          className="briss-tb-btn"
          onClick={onAutoCropAll}
          disabled={!hasDocument}
          title="Automatically crop all clusters to text boundaries"
        >
          <Sparkles size={16} />
          <span>Auto-Crop</span>
        </button>
      </div>

      <div className="toolbar-sep" />

      <div className="toolbar-group">
        <button
          className="briss-tb-btn"
          onClick={onAddNewBox}
          disabled={!hasDocument}
          title="Add a new crop rectangle"
        >
          <PlusSquare size={16} />
          <span>Add Rect</span>
        </button>

        <button
          className="briss-tb-btn"
          onClick={onSplit2Col}
          disabled={!hasSelectedBox}
          title="Split selected rectangle into 2 columns (for dual-column papers or 2-page spreads)"
        >
          <Columns size={16} />
          <span>Split 2-Col</span>
        </button>
      </div>

      <div className="toolbar-sep" />

      <div className="toolbar-group">
        <button
          className="briss-tb-btn btn-icon-only"
          onClick={onZoomOut}
          title="Zoom Out (-)"
        >
          <ZoomOut size={16} />
        </button>

        <span className="toolbar-zoom-text">{zoomPercent}%</span>

        <button
          className="briss-tb-btn btn-icon-only"
          onClick={onZoomIn}
          title="Zoom In (+)"
        >
          <ZoomIn size={16} />
        </button>

        <button
          className="briss-tb-btn btn-icon-only"
          onClick={onZoomFit}
          title="Fit to Screen"
        >
          <Maximize size={16} />
        </button>
      </div>

      <div className="toolbar-spacer" />

      <div className="toolbar-group">
        <button
          className="briss-tb-btn btn-icon-only"
          onClick={onOpenHelp}
          title="Help & Instructions"
        >
          <HelpCircle size={16} />
        </button>
      </div>
    </div>
  );
}
