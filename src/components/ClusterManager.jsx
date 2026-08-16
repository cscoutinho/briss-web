import React, { useState } from 'react';
import { 
  BookOpen, 
  FileStack, 
  Maximize2, 
  SlidersHorizontal, 
  Plus, 
  Trash2, 
  Edit3,
  Check
} from 'lucide-react';
import { CLUSTERING_MODES, formatPageRanges, parsePageRangeString, COLOR_PALETTE } from '../utils/clustering';

export default function ClusterManager({
  clusters,
  activeClusterId,
  clusteringMode,
  numPages,
  onChangeMode,
  onSelectCluster,
  onAddCluster,
  onDeleteCluster,
  onUpdateCluster,
}) {
  const [editingClusterId, setEditingClusterId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editRangeStr, setEditRangeStr] = useState('');

  const activeCluster = clusters.find((c) => c.id === activeClusterId) || clusters[0];

  const handleStartEdit = (cluster, e) => {
    e.stopPropagation();
    setEditingClusterId(cluster.id);
    setEditName(cluster.name);
    setEditRangeStr(formatPageRanges(cluster.pages));
  };

  const handleSaveEdit = (clusterId) => {
    const pages = parsePageRangeString(editRangeStr, numPages);
    onUpdateCluster(clusterId, {
      name: editName.trim() || 'Custom Group',
      pages: pages.length > 0 ? pages : [1],
    });
    setEditingClusterId(null);
  };

  return (
    <div className="cluster-manager">
      <div className="cluster-header-row">
        {/* Preset Mode Selector */}
        <div className="mode-selector">
          <button
            className={`mode-btn ${clusteringMode === CLUSTERING_MODES.ODD_EVEN ? 'active' : ''}`}
            onClick={() => onChangeMode(CLUSTERING_MODES.ODD_EVEN)}
            title="Split into Odd and Even pages (standard for books)"
          >
            <BookOpen size={14} />
            <span>Odd / Even</span>
          </button>

          <button
            className={`mode-btn ${clusteringMode === CLUSTERING_MODES.SINGLE ? 'active' : ''}`}
            onClick={() => onChangeMode(CLUSTERING_MODES.SINGLE)}
            title="Apply the same crop box to all pages"
          >
            <FileStack size={14} />
            <span>Single Group</span>
          </button>

          <button
            className={`mode-btn ${clusteringMode === CLUSTERING_MODES.DIMENSIONS ? 'active' : ''}`}
            onClick={() => onChangeMode(CLUSTERING_MODES.DIMENSIONS)}
            title="Cluster pages with matching dimensions"
          >
            <Maximize2 size={14} />
            <span>By Dimensions</span>
          </button>

          <button
            className={`mode-btn ${clusteringMode === CLUSTERING_MODES.CUSTOM ? 'active' : ''}`}
            onClick={() => onChangeMode(CLUSTERING_MODES.CUSTOM)}
            title="Create custom groups and assign page ranges"
          >
            <SlidersHorizontal size={14} />
            <span>Custom</span>
          </button>
        </div>

        {clusteringMode === CLUSTERING_MODES.CUSTOM && (
          <button
            className="btn btn-sm btn-secondary"
            onClick={onAddCluster}
            title="Add new custom cluster group"
          >
            <Plus size={14} />
            <span>Add Group</span>
          </button>
        )}
      </div>

      {/* Cluster Tab Strip */}
      <div className="cluster-tabs-scroll">
        <div className="cluster-tabs">
          {clusters.map((cluster) => {
            const isActive = cluster.id === activeClusterId;
            const isEditing = editingClusterId === cluster.id;

            return (
              <div
                key={cluster.id}
                className={`cluster-tab ${isActive ? 'active' : ''}`}
                onClick={() => onSelectCluster(cluster.id)}
                style={{
                  '--cluster-accent': cluster.color,
                }}
              >
                <div
                  className="cluster-color-indicator"
                  style={{ backgroundColor: cluster.color }}
                />

                {isEditing ? (
                  <div className="cluster-edit-form" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      className="edit-input"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Group name"
                      autoFocus
                    />
                    <input
                      type="text"
                      className="edit-input edit-range"
                      value={editRangeStr}
                      onChange={(e) => setEditRangeStr(e.target.value)}
                      placeholder="e.g. 1-5, 8"
                      title="Page ranges"
                    />
                    <button
                      className="btn-icon-xs"
                      onClick={() => handleSaveEdit(cluster.id)}
                      title="Save"
                    >
                      <Check size={12} />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="cluster-name">{cluster.name}</span>
                    <span className="cluster-page-count">
                      {cluster.pages?.length || 0} {cluster.pages?.length === 1 ? 'pg' : 'pgs'}
                    </span>

                    {clusteringMode === CLUSTERING_MODES.CUSTOM && (
                      <div className="cluster-tab-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          className="btn-icon-xs"
                          onClick={(e) => handleStartEdit(cluster, e)}
                          title="Edit group pages"
                        >
                          <Edit3 size={11} />
                        </button>
                        {clusters.length > 1 && (
                          <button
                            className="btn-icon-xs text-danger"
                            onClick={() => onDeleteCluster(cluster.id)}
                            title="Delete this group"
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Cluster Active Details Bar */}
      {activeCluster && (
        <div className="cluster-info-bar">
          <span className="info-label">Active Group Pages:</span>
          <span className="info-value">
            {formatPageRanges(activeCluster.pages)} ({activeCluster.pages?.length || 0} total)
          </span>
          <span className="info-boxes-count">
            • {activeCluster.boxes?.length || 0} {activeCluster.boxes?.length === 1 ? 'Crop Box' : 'Crop Boxes'}
          </span>
        </div>
      )}
    </div>
  );
}
