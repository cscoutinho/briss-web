import React from 'react';
import { 
  FileUp, 
  Sparkles, 
  Download, 
  Eye, 
  HelpCircle, 
  Layers,
  FileText
} from 'lucide-react';

export default function Header({
  fileName,
  numPages,
  clustersCount,
  totalCropBoxes,
  isExporting,
  exportProgress,
  onUploadFile,
  onOpenPreview,
  onExport,
  onOpenHelp,
  onToggleThumbnails,
  showThumbnails,
}) {
  const fileInputRef = React.useRef(null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
  };

  return (
    <header className="header">
      <div className="header-left">
        <div className="brand">
          <div className="brand-logo">
            <span className="logo-symbol">⧉</span>
          </div>
          <div className="brand-text">
            <h1 className="brand-title">Briss Web</h1>
            <span className="brand-tag">Visual PDF Slicer & Multi-Crop</span>
          </div>
        </div>

        {fileName && (
          <div className="doc-badge">
            <FileText size={14} className="doc-icon" />
            <span className="doc-name" title={fileName}>{fileName}</span>
            <span className="doc-meta">
              {numPages} {numPages === 1 ? 'page' : 'pages'} • {clustersCount} {clustersCount === 1 ? 'group' : 'groups'}
            </span>
          </div>
        )}
      </div>

      <div className="header-actions">
        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />

        <button
          className="btn btn-secondary"
          onClick={() => fileInputRef.current?.click()}
          title="Open PDF from device"
        >
          <FileUp size={16} />
          <span>Open PDF</span>
        </button>

        {numPages > 0 && (
          <>
            <button
              className={`btn btn-secondary ${showThumbnails ? 'active' : ''}`}
              onClick={onToggleThumbnails}
              title="Toggle Pages Drawer"
            >
              <Layers size={16} />
              <span>Pages</span>
            </button>

            <button
              className="btn btn-secondary"
              onClick={onOpenPreview}
              title="Preview cropped output"
            >
              <Eye size={16} />
              <span>Preview</span>
            </button>

            <button
              className="btn btn-primary"
              onClick={onExport}
              disabled={isExporting}
              title="Lossless export with pdf-lib"
            >
              {isExporting ? (
                <>
                  <div className="spinner-small" />
                  <span>Exporting ({exportProgress}%)</span>
                </>
              ) : (
                <>
                  <Download size={16} />
                  <span>Crop & Save PDF</span>
                </>
              )}
            </button>
          </>
        )}

        <button
          className="btn btn-icon"
          onClick={onOpenHelp}
          title="Help & Shortcuts"
          aria-label="Help"
        >
          <HelpCircle size={18} />
        </button>
      </div>
    </header>
  );
}
