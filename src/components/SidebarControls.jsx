import React from 'react';
import { 
  Sliders, 
  Crop, 
  Layers, 
  Ratio, 
  ChevronLeft, 
  ChevronRight, 
  Target, 
  Columns, 
  Rows, 
  Plus, 
  Trash2, 
  Eye, 
  Sparkles,
  RefreshCw
} from 'lucide-react';
import { COLOR_PALETTE } from '../utils/clustering';

const ASPECT_RATIO_PRESETS = [
  { label: 'Free', value: null },
  { label: '3:4 (Kindle/E-Ink)', value: 3 / 4 },
  { label: '4:3 (Tablet)', value: 4 / 3 },
  { label: 'A4 (1:1.414)', value: 1 / 1.414 },
  { label: '16:9 (Display)', value: 16 / 9 },
  { label: '1:1 (Square)', value: 1.0 },
];

export default function SidebarControls({
  activeCluster,
  selectedBoxId,
  onSelectBox,
  onUpdateBoxes,
  aspectRatioLock,
  onSetAspectRatioLock,
  onAutoSnapBox,
  onAutoSnapAllBoxes,
  // Overlay settings
  overlayMode, // 'composite' | 'single'
  onChangeOverlayMode,
  singlePageNumber,
  onChangeSinglePage,
  overlayOpacity,
  onChangeOpacity,
  overlaySampleMax,
  onChangeSampleMax,
  onRefreshOverlay,
  // Collapsed state
  isCollapsed,
  onToggleCollapse,
}) {
  const boxes = activeCluster?.boxes || [];
  const selectedBox = boxes.find((b) => b.id === selectedBoxId) || boxes[0];

  const updateSelectedBoxField = (field, value) => {
    if (!selectedBox) return;
    const num = Math.max(0, Math.min(1, parseFloat(value) || 0));
    const updated = boxes.map((b) => (b.id === selectedBox.id ? { ...b, [field]: Number(num.toFixed(4)) } : b));
    onUpdateBoxes(updated);
  };

  const handleAddBox = () => {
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

  const handleDeleteBox = (boxId) => {
    if (boxes.length <= 1) return;
    const remaining = boxes.filter((b) => b.id !== boxId);
    onUpdateBoxes(remaining);
    onSelectBox(remaining[0].id);
  };

  const handleSplit2Col = () => {
    if (!selectedBox) return;
    const halfW = Number((selectedBox.width / 2).toFixed(4));
    const box1 = { ...selectedBox, width: halfW, name: `${selectedBox.name} Left` };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `${selectedBox.name} Right`,
      color: COLOR_PALETTE[(boxes.length + 1) % COLOR_PALETTE.length],
      x: Number((selectedBox.x + halfW).toFixed(4)),
      y: selectedBox.y,
      width: halfW,
      height: selectedBox.height,
    };
    const newBoxes = boxes.flatMap((b) => (b.id === selectedBox.id ? [box1, box2] : [b]));
    onUpdateBoxes(newBoxes);
    onSelectBox(box1.id);
  };

  const handleSplit2Row = () => {
    if (!selectedBox) return;
    const halfH = Number((selectedBox.height / 2).toFixed(4));
    const box1 = { ...selectedBox, height: halfH, name: `${selectedBox.name} Top` };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `${selectedBox.name} Bottom`,
      color: COLOR_PALETTE[(boxes.length + 1) % COLOR_PALETTE.length],
      x: selectedBox.x,
      y: Number((selectedBox.y + halfH).toFixed(4)),
      width: selectedBox.width,
      height: halfH,
    };
    const newBoxes = boxes.flatMap((b) => (b.id === selectedBox.id ? [box1, box2] : [b]));
    onUpdateBoxes(newBoxes);
    onSelectBox(box1.id);
  };

  return (
    <aside className={`sidebar-controls ${isCollapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-header">
        <div className="sidebar-title-wrap">
          <Sliders size={16} className="sidebar-icon" />
          <h2 className="sidebar-title">Crop Inspector</h2>
        </div>
        <button
          className="btn-icon-xs collapse-btn"
          onClick={onToggleCollapse}
          title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          {isCollapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>

      <div className="sidebar-content">
        {/* Section 1: Crop Boxes in Active Group */}
        <div className="sidebar-section">
          <div className="section-header-row">
            <h3 className="section-title">
              <Crop size={14} />
              <span>Crop Boxes ({boxes.length})</span>
            </h3>
            <button
              className="btn btn-xs btn-secondary"
              onClick={handleAddBox}
              title="Add another crop box"
            >
              <Plus size={12} />
              <span>Add Box</span>
            </button>
          </div>

          <div className="box-list">
            {boxes.map((box, idx) => {
              const isSelected = box.id === selectedBox?.id;
              return (
                <div
                  key={box.id}
                  className={`box-list-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectBox(box.id)}
                >
                  <div
                    className="box-color-dot"
                    style={{ backgroundColor: box.color || COLOR_PALETTE[idx % COLOR_PALETTE.length] }}
                  />
                  <div className="box-item-info">
                    <span className="box-item-name">{box.name || `Box ${idx + 1}`}</span>
                    <span className="box-item-coords">
                      {Math.round(box.width * 100)}% × {Math.round(box.height * 100)}%
                    </span>
                  </div>
                  {boxes.length > 1 && (
                    <button
                      className="btn-icon-xs text-danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteBox(box.id);
                      }}
                      title="Delete Box"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Quick Box Slicers */}
          <div className="quick-actions-grid">
            <button
              className="action-card-btn"
              onClick={handleSplit2Col}
              title="Split 2 Columns (Vertical)"
            >
              <Columns size={14} />
              <span>Split 2-Col</span>
            </button>
            <button
              className="action-card-btn"
              onClick={handleSplit2Row}
              title="Split 2 Rows (Horizontal)"
            >
              <Rows size={14} />
              <span>Split 2-Row</span>
            </button>
            <button
              className="action-card-btn"
              onClick={() => selectedBox && onAutoSnapBox(selectedBox.id)}
              title="Auto-snap box to text boundaries"
            >
              <Target size={14} />
              <span>Auto-Snap</span>
            </button>
          </div>
        </div>

        {/* Section 2: Aspect Ratio Lock */}
        <div className="sidebar-section">
          <h3 className="section-title">
            <Ratio size={14} />
            <span>Aspect Ratio</span>
          </h3>
          <div className="ratio-grid">
            {ASPECT_RATIO_PRESETS.map((preset) => {
              const isActive = aspectRatioLock === preset.value;
              return (
                <button
                  key={preset.label}
                  className={`ratio-btn ${isActive ? 'active' : ''}`}
                  onClick={() => onSetAspectRatioLock(preset.value)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 3: Precision Position & Dimensions */}
        {selectedBox && (
          <div className="sidebar-section">
            <h3 className="section-title">
              <Sliders size={14} />
              <span>Box Dimensions (%)</span>
            </h3>
            <div className="coords-grid">
              <div className="coord-field">
                <label>Left (X)</label>
                <div className="input-stepper">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round(selectedBox.x * 100)}
                    onChange={(e) => updateSelectedBoxField('x', Number(e.target.value) / 100)}
                  />
                  <span>%</span>
                </div>
              </div>
              <div className="coord-field">
                <label>Top (Y)</label>
                <div className="input-stepper">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round(selectedBox.y * 100)}
                    onChange={(e) => updateSelectedBoxField('y', Number(e.target.value) / 100)}
                  />
                  <span>%</span>
                </div>
              </div>
              <div className="coord-field">
                <label>Width</label>
                <div className="input-stepper">
                  <input
                    type="number"
                    min="5"
                    max="100"
                    step="1"
                    value={Math.round(selectedBox.width * 100)}
                    onChange={(e) => updateSelectedBoxField('width', Number(e.target.value) / 100)}
                  />
                  <span>%</span>
                </div>
              </div>
              <div className="coord-field">
                <label>Height</label>
                <div className="input-stepper">
                  <input
                    type="number"
                    min="5"
                    max="100"
                    step="1"
                    value={Math.round(selectedBox.height * 100)}
                    onChange={(e) => updateSelectedBoxField('height', Number(e.target.value) / 100)}
                  />
                  <span>%</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 4: Ghost Overlay & Page Inspection */}
        <div className="sidebar-section">
          <div className="section-header-row">
            <h3 className="section-title">
              <Layers size={14} />
              <span>Ghost Overlay Engine</span>
            </h3>
            <button
              className="btn-icon-xs"
              onClick={onRefreshOverlay}
              title="Re-render composite overlay"
            >
              <RefreshCw size={12} />
            </button>
          </div>

          {/* Mode toggle */}
          <div className="toggle-segment">
            <button
              className={`segment-btn ${overlayMode === 'composite' ? 'active' : ''}`}
              onClick={() => onChangeOverlayMode('composite')}
            >
              <Sparkles size={12} />
              <span>Composite Ghost</span>
            </button>
            <button
              className={`segment-btn ${overlayMode === 'single' ? 'active' : ''}`}
              onClick={() => onChangeOverlayMode('single')}
            >
              <Eye size={12} />
              <span>Single Page</span>
            </button>
          </div>

          {overlayMode === 'single' ? (
            <div className="single-page-nav">
              <button
                className="btn-icon-sm"
                onClick={() => onChangeSinglePage(Math.max(1, singlePageNumber - 1))}
                disabled={singlePageNumber <= 1}
              >
                <ChevronLeft size={16} />
              </button>
              <span className="single-page-label">
                Page {singlePageNumber} of {activeCluster?.pages?.length || 1}
              </span>
              <button
                className="btn-icon-sm"
                onClick={() => onChangeSinglePage(Math.min(activeCluster?.pages?.length || 1, singlePageNumber + 1))}
                disabled={singlePageNumber >= (activeCluster?.pages?.length || 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          ) : (
            <>
              {/* Opacity slider */}
              <div className="control-slider-row">
                <div className="slider-label-row">
                  <span>Ghost Opacity</span>
                  <span>{Math.round(overlayOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.2"
                  max="1.0"
                  step="0.05"
                  value={overlayOpacity}
                  onChange={(e) => onChangeOpacity(parseFloat(e.target.value))}
                  className="range-slider"
                />
              </div>

              {/* Sample Depth */}
              <div className="control-slider-row">
                <div className="slider-label-row">
                  <span>Sample Depth</span>
                  <span>{overlaySampleMax >= 100 ? 'All Pages' : `${overlaySampleMax} pgs`}</span>
                </div>
                <input
                  type="range"
                  min="5"
                  max="100"
                  step="5"
                  value={overlaySampleMax}
                  onChange={(e) => onChangeSampleMax(parseInt(e.target.value, 10))}
                  className="range-slider"
                />
              </div>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
