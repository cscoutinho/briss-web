import React, { useState, useEffect, useRef } from 'react';

export default function MenuBar({
  onLoadFile,
  onOpenExcludePages,
  onCropPdf,
  onPreview,
  onAutoCropAll,
  onAutoCropCurrent,
  onSplit2Col,
  onSplit2Row,
  onDeleteSelectedBox,
  onAddNewBox,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onZoomReset,
  clusteringMode,
  onChangeClusteringMode,
  aspectRatioLock,
  onSetAspectRatioLock,
  onOpenAbout,
  onOpenHelp,
  hasDocument,
  hasSelectedBox,
}) {
  const [activeMenu, setActiveMenu] = useState(null);
  const menuBarRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target)) {
        setActiveMenu(null);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleMenuClick = (menuName) => {
    setActiveMenu((curr) => (curr === menuName ? null : menuName));
  };

  const handleItemClick = (action) => {
    setActiveMenu(null);
    if (typeof action === 'function') {
      action();
    }
  };

  return (
    <div className="briss-menubar" ref={menuBarRef}>
      {/* FILE MENU */}
      <div className={`menu-dropdown ${activeMenu === 'file' ? 'open' : ''}`}>
        <button
          className="menu-button"
          onClick={() => handleMenuClick('file')}
          onMouseEnter={() => activeMenu && setActiveMenu('file')}
        >
          File
        </button>
        {activeMenu === 'file' && (
          <div className="menu-items">
            <div className="menu-item" onClick={() => handleItemClick(onLoadFile)}>
              <span>Load File...</span>
              <kbd>Ctrl+O</kbd>
            </div>
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onOpenExcludePages)}
            >
              <span>Exclude Pages...</span>
            </div>
            <div className="menu-divider" />
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onCropPdf)}
            >
              <span>Crop PDF...</span>
              <kbd>Ctrl+S</kbd>
            </div>
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onPreview)}
            >
              <span>Preview...</span>
              <kbd>Ctrl+P</kbd>
            </div>
          </div>
        )}
      </div>

      {/* ACTION MENU */}
      <div className={`menu-dropdown ${activeMenu === 'action' ? 'open' : ''}`}>
        <button
          className="menu-button"
          onClick={() => handleMenuClick('action')}
          onMouseEnter={() => activeMenu && setActiveMenu('action')}
        >
          Action
        </button>
        {activeMenu === 'action' && (
          <div className="menu-items">
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onCropPdf)}
            >
              <span>Crop PDF</span>
              <kbd>Enter</kbd>
            </div>
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onPreview)}
            >
              <span>Preview Result</span>
            </div>
            <div className="menu-divider" />
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onAutoCropAll)}
            >
              <span>Auto-Crop All Clusters</span>
            </div>
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onAutoCropCurrent)}
            >
              <span>Auto-Crop Selected Rectangle</span>
            </div>
            <div className="menu-divider" />
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onAddNewBox)}
            >
              <span>Add New Rectangle</span>
            </div>
            <div
              className={`menu-item ${!hasSelectedBox ? 'disabled' : ''}`}
              onClick={() => hasSelectedBox && handleItemClick(onSplit2Col)}
            >
              <span>Split Rectangle Vertically (2 Columns)</span>
            </div>
            <div
              className={`menu-item ${!hasSelectedBox ? 'disabled' : ''}`}
              onClick={() => hasSelectedBox && handleItemClick(onSplit2Row)}
            >
              <span>Split Rectangle Horizontally (2 Rows)</span>
            </div>
            <div
              className={`menu-item ${!hasSelectedBox ? 'disabled' : ''}`}
              onClick={() => hasSelectedBox && handleItemClick(onDeleteSelectedBox)}
            >
              <span>Delete Selected Rectangle</span>
              <kbd>Del</kbd>
            </div>
          </div>
        )}
      </div>

      {/* VIEW MENU */}
      <div className={`menu-dropdown ${activeMenu === 'view' ? 'open' : ''}`}>
        <button
          className="menu-button"
          onClick={() => handleMenuClick('view')}
          onMouseEnter={() => activeMenu && setActiveMenu('view')}
        >
          View
        </button>
        {activeMenu === 'view' && (
          <div className="menu-items">
            <div className="menu-item" onClick={() => handleItemClick(onZoomIn)}>
              <span>Zoom In</span>
              <kbd>+</kbd>
            </div>
            <div className="menu-item" onClick={() => handleItemClick(onZoomOut)}>
              <span>Zoom Out</span>
              <kbd>-</kbd>
            </div>
            <div className="menu-item" onClick={() => handleItemClick(onZoomFit)}>
              <span>Fit on Screen</span>
            </div>
            <div className="menu-item" onClick={() => handleItemClick(onZoomReset)}>
              <span>100% Zoom</span>
              <kbd>0</kbd>
            </div>
          </div>
        )}
      </div>

      {/* OPTIONS MENU */}
      <div className={`menu-dropdown ${activeMenu === 'options' ? 'open' : ''}`}>
        <button
          className="menu-button"
          onClick={() => handleMenuClick('options')}
          onMouseEnter={() => activeMenu && setActiveMenu('options')}
        >
          Options
        </button>
        {activeMenu === 'options' && (
          <div className="menu-items">
            <div className="menu-label">Page Clustering:</div>
            <div
              className={`menu-item ${clusteringMode === 'auto_briss' ? 'checked' : ''}`}
              onClick={() => handleItemClick(() => onChangeClusteringMode('auto_briss'))}
            >
              <span>{clusteringMode === 'auto_briss' ? '✓ ' : '  '}Auto-Briss (Dimensions + Odd/Even)</span>
            </div>
            <div
              className={`menu-item ${clusteringMode === 'single' ? 'checked' : ''}`}
              onClick={() => handleItemClick(() => onChangeClusteringMode('single'))}
            >
              <span>{clusteringMode === 'single' ? '✓ ' : '  '}Single Cluster (All Pages)</span>
            </div>

            <div className="menu-divider" />
            <div
              className={`menu-item ${!hasDocument ? 'disabled' : ''}`}
              onClick={() => hasDocument && handleItemClick(onOpenExcludePages)}
            >
              <span>Exclude Pages from Clustering...</span>
            </div>

            <div className="menu-divider" />
            <div className="menu-label">Aspect Ratio Lock:</div>
            <div
              className={`menu-item ${aspectRatioLock === null ? 'checked' : ''}`}
              onClick={() => handleItemClick(() => onSetAspectRatioLock(null))}
            >
              <span>{aspectRatioLock === null ? '✓ ' : '  '}Free (No Lock)</span>
            </div>
            <div
              className={`menu-item ${aspectRatioLock === 3 / 4 ? 'checked' : ''}`}
              onClick={() => handleItemClick(() => onSetAspectRatioLock(3 / 4))}
            >
              <span>{aspectRatioLock === 3 / 4 ? '✓ ' : '  '}3:4 (Kindle / E-Reader)</span>
            </div>
            <div
              className={`menu-item ${aspectRatioLock === 4 / 3 ? 'checked' : ''}`}
              onClick={() => handleItemClick(() => onSetAspectRatioLock(4 / 3))}
            >
              <span>{aspectRatioLock === 4 / 3 ? '✓ ' : '  '}4:3 (Landscape / Tablet)</span>
            </div>
          </div>
        )}
      </div>

      {/* HELP MENU */}
      <div className={`menu-dropdown ${activeMenu === 'help' ? 'open' : ''}`}>
        <button
          className="menu-button"
          onClick={() => handleMenuClick('help')}
          onMouseEnter={() => activeMenu && setActiveMenu('help')}
        >
          Help
        </button>
        {activeMenu === 'help' && (
          <div className="menu-items">
            <div className="menu-item" onClick={() => handleItemClick(onOpenHelp)}>
              <span>Instructions</span>
            </div>
            <div className="menu-divider" />
            <div className="menu-item" onClick={() => handleItemClick(onOpenAbout)}>
              <span>About Briss</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
