import React from 'react';
import { X, Layers, Check } from 'lucide-react';
import { COLOR_PALETTE } from '../utils/clustering';

export default function PageThumbnailDrawer({
  isOpen,
  onClose,
  numPages,
  clusters,
  pageAssignments,
  onAssignPageToCluster,
  onSelectCluster,
  activeClusterId,
}) {
  if (!isOpen) return null;

  const clusterMap = new Map();
  clusters.forEach((c) => clusterMap.set(c.id, c));

  return (
    <div className="thumbnail-drawer">
      <div className="drawer-header">
        <div className="drawer-title-wrap">
          <Layers size={16} />
          <h3 className="drawer-title">Document Pages ({numPages})</h3>
        </div>
        <button className="btn-icon-sm" onClick={onClose} title="Close Pages Drawer">
          <X size={16} />
        </button>
      </div>

      <div className="drawer-content">
        <p className="drawer-desc">
          Click any page to switch to its group, or change its cluster assignment.
        </p>

        <div className="pages-grid">
          {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
            const clusterId = pageAssignments[pageNum] || clusters[0]?.id;
            const cluster = clusterMap.get(clusterId) || clusters[0];
            const isCurrentActive = cluster?.id === activeClusterId;

            return (
              <div
                key={pageNum}
                className={`page-card ${isCurrentActive ? 'current-group' : ''}`}
                onClick={() => cluster && onSelectCluster(cluster.id)}
              >
                <div className="page-card-preview">
                  <div className="page-sheet-mockup">
                    <div className="mockup-header" />
                    <div className="mockup-line" style={{ width: '80%' }} />
                    <div className="mockup-line" style={{ width: '60%' }} />
                    <div className="mockup-line" style={{ width: '70%' }} />
                  </div>
                  <div
                    className="page-cluster-badge"
                    style={{ backgroundColor: cluster?.color || '#3b82f6' }}
                  >
                    {cluster?.name || 'Group'}
                  </div>
                </div>

                <div className="page-card-footer">
                  <span className="page-num">Page {pageNum}</span>
                  <select
                    className="cluster-reassign-select"
                    value={clusterId}
                    onChange={(e) => {
                      e.stopPropagation();
                      onAssignPageToCluster(pageNum, e.target.value);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {clusters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
