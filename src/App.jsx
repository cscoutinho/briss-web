import React, { useState, useEffect, useCallback, useRef } from 'react';
import confetti from 'canvas-confetti';

import MenuBar from './components/MenuBar';
import Toolbar from './components/Toolbar';
import BrissCanvas from './components/BrissCanvas';
import StatusBar from './components/StatusBar';
import CropDialog from './components/CropDialog';
import CroppedPreviewModal from './components/CroppedPreviewModal';
import AboutDialog from './components/AboutDialog';
import ShortcutsHelpModal from './components/ShortcutsHelpModal';
import ExcludePagesDialog from './components/ExcludePagesDialog';

import {
  loadPdf,
  generateCompositeOverlay,
  detectContentBounds,
  exportCroppedPdf,
} from './utils/pdfEngine';

import {
  generateClusters,
  CLUSTERING_MODES,
} from './utils/clustering';

import {
  getOrderedBoxes,
  normalizeBoxOrder,
  reorderBox,
} from './utils/boxOrder';

import { computeDefaultBoxBounds } from './utils/aspectRatio';

import './App.css';

const EMPTY_EXCLUDED_PAGES = [];

function destroyPdfDocument(pdfJsDoc) {
  if (!pdfJsDoc || typeof pdfJsDoc.destroy !== 'function') return;
  try {
    const result = pdfJsDoc.destroy();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Ignore cleanup errors during PDF.js teardown
  }
}

export default function App() {
  // Document State
  const [pdfData, setPdfData] = useState(null);
  const [pendingPdfData, setPendingPdfData] = useState(null); // For pre-load Exclude Pages dialog
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [docError, setDocError] = useState(null);

  // Clustering & Cropping State
  const [clusteringMode, setClusteringMode] = useState(CLUSTERING_MODES.AUTO_BRISS);
  const [excludedPages, setExcludedPages] = useState([]);
  const [clusters, setClusters] = useState([]);
  const [pageAssignments, setPageAssignments] = useState({});
  const [selectedClusterId, setSelectedClusterId] = useState(null);
  const [selectedBoxId, setSelectedBoxId] = useState(null);
  const [aspectRatioLock, setAspectRatioLock] = useState(null);

  // Map of clusterId -> HTMLCanvasElement
  const [clusterCanvases, setClusterCanvases] = useState({});
  const [isLoadingOverlay, setIsLoadingOverlay] = useState(false);
  const [overlayProgress, setOverlayProgress] = useState(0);

  // Viewport Zoom
  const [zoom, setZoom] = useState(0.75);

  // Dialog States
  const [isCropDialogOpen, setIsCropDialogOpen] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isExcludePagesOpen, setIsExcludePagesOpen] = useState(false);
  const [isInitialLoadExclude, setIsInitialLoadExclude] = useState(false);

  // Export State
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  const fileInputRef = useRef(null);
  const pdfDataRef = useRef(null);
  const pendingPdfDataRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      const activePdfJsDoc = pdfDataRef.current?.pdfJsDoc;
      const pendingPdfJsDoc = pendingPdfDataRef.current?.pdfJsDoc;
      pdfDataRef.current = null;
      pendingPdfDataRef.current = null;
      destroyPdfDocument(activePdfJsDoc);
      if (pendingPdfJsDoc && pendingPdfJsDoc !== activePdfJsDoc) {
        destroyPdfDocument(pendingPdfJsDoc);
      }
    };
  }, []);

  // Step 2 of Briss workflow: User confirms excluded pages -> Generate clusters & render overlays
  const commitDocumentLoad = useCallback((parsed, exPages) => {
    const prevPdfJsDoc = pdfDataRef.current?.pdfJsDoc;
    const prevPendingPdfJsDoc = pendingPdfDataRef.current?.pdfJsDoc;

    if (prevPdfJsDoc && prevPdfJsDoc !== parsed?.pdfJsDoc) {
      destroyPdfDocument(prevPdfJsDoc);
    }
    if (
      prevPendingPdfJsDoc &&
      prevPendingPdfJsDoc !== parsed?.pdfJsDoc &&
      prevPendingPdfJsDoc !== prevPdfJsDoc
    ) {
      destroyPdfDocument(prevPendingPdfJsDoc);
    }

    pdfDataRef.current = parsed;
    pendingPdfDataRef.current = null;

    setClusterCanvases({});
    setPdfData(parsed);
    setExcludedPages(exPages);

    const { clusters: initClusters, pageAssignments: initAssignments } = generateClusters(
      parsed.numPages,
      parsed.pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS,
      exPages
    );

    setClusters(initClusters);
    setPageAssignments(initAssignments);
    setClusteringMode(CLUSTERING_MODES.AUTO_BRISS);
    setSelectedClusterId(initClusters[0]?.id || null);
    setSelectedBoxId(getOrderedBoxes(initClusters[0]?.boxes)[0]?.id || null);
    setPendingPdfData(null);
    setIsInitialLoadExclude(false);
  }, []);

  // Step 1 of Briss workflow: Pick file -> Parse metadata -> Show Exclude Pages dialog BEFORE processing
  const handleSelectFile = useCallback(async (fileOrBuffer, customName = null, skipPreDialog = false) => {
    try {
      setIsLoadingDoc(true);
      setDocError(null);

      const parsed = await loadPdf(fileOrBuffer);
      if (!isMountedRef.current) {
        destroyPdfDocument(parsed?.pdfJsDoc);
        return;
      }

      if (customName) parsed.fileName = customName;

      if (skipPreDialog) {
        commitDocumentLoad(parsed, []);
      } else {
        // Open the Classic Briss Exclude Pages Dialog before rendering clusters
        const prevPendingPdfJsDoc = pendingPdfDataRef.current?.pdfJsDoc;
        if (
          prevPendingPdfJsDoc &&
          prevPendingPdfJsDoc !== parsed?.pdfJsDoc &&
          prevPendingPdfJsDoc !== pdfDataRef.current?.pdfJsDoc
        ) {
          destroyPdfDocument(prevPendingPdfJsDoc);
        }
        pendingPdfDataRef.current = parsed;
        setPendingPdfData(parsed);
        setIsInitialLoadExclude(true);
        setIsExcludePagesOpen(true);
      }
    } catch (err) {
      console.error('Failed to load PDF:', err);
      if (isMountedRef.current) {
        setDocError(err.message || 'Failed to open PDF document');
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingDoc(false);
      }
    }
  }, [commitDocumentLoad]);

  // Re-cluster when mode or excludedPages change
  const handleRecluster = (mode, exPages) => {
    const activePdf = pdfData || pendingPdfData;
    if (!activePdf) return;
    const { clusters: newClusters, pageAssignments: newAssignments } = generateClusters(
      activePdf.numPages,
      activePdf.pagesMeta,
      mode,
      exPages
    );
    setClusters(newClusters);
    setPageAssignments(newAssignments);
    setSelectedClusterId(newClusters[0]?.id || null);
    setSelectedBoxId(getOrderedBoxes(newClusters[0]?.boxes)[0]?.id || null);
  };

  // Close Exclude Pages Dialog (cancelling initial load if pending)
  const handleCloseExcludePages = useCallback(() => {
    setIsExcludePagesOpen(false);
    const pending = pendingPdfDataRef.current;
    if (isInitialLoadExclude && pending) {
      // User cancelled initial load
      pendingPdfDataRef.current = null;
      setPendingPdfData(null);
      setIsInitialLoadExclude(false);
      if (pending.pdfJsDoc !== pdfDataRef.current?.pdfJsDoc) {
        destroyPdfDocument(pending.pdfJsDoc);
      }
    }
  }, [isInitialLoadExclude]);

  // Apply Excluded Pages (from Pre-Load Dialog or Menu Bar)
  const handleApplyExcludedPages = (pages) => {
    const pending = pendingPdfDataRef.current;
    if (isInitialLoadExclude && pending) {
      commitDocumentLoad(pending, pages);
    } else {
      setExcludedPages(pages);
      handleRecluster(clusteringMode, pages);
    }
    setIsExcludePagesOpen(false);
    setIsInitialLoadExclude(false);
  };

  // Change Clustering Mode
  const handleChangeClusteringMode = (mode) => {
    setClusteringMode(mode);
    handleRecluster(mode, excludedPages);
  };

  // Generate Overlays for ALL clusters simultaneously so they appear side-by-side
  useEffect(() => {
    if (!pdfData || !pdfData.pdfJsDoc || clusters.length === 0) return;

    let isMounted = true;
    setIsLoadingOverlay(true);
    setOverlayProgress(0);

    const loadAllClusterOverlays = async () => {
      const newCanvases = {};
      const totalClusters = clusters.length;

      for (let i = 0; i < totalClusters; i++) {
        const cluster = clusters[i];
        if (!cluster.pages || cluster.pages.length === 0) continue;

        try {
          const result = await generateCompositeOverlay({
            pdfDoc: pdfData.pdfJsDoc,
            pageNumbers: cluster.pages,
            scale: 1.3,
            opacity: 0.85,
            sampleMax: 60,
            onProgress: (p) => {
              const overall = Math.round(((i + p / 100) / totalClusters) * 100);
              if (isMounted) setOverlayProgress(overall);
            },
          });
          if (result && result.canvas) {
            newCanvases[cluster.id] = result.canvas;
          }
        } catch (err) {
          console.warn(`Error generating overlay for cluster ${cluster.id}:`, err);
        }
      }

      if (isMounted) {
        setClusterCanvases(newCanvases);
        setIsLoadingOverlay(false);
        setOverlayProgress(100);
      }
    };

    loadAllClusterOverlays();

    return () => {
      isMounted = false;
    };
  }, [pdfData, clusters.map((c) => `${c.id}_${c.pages?.join(',')}`).join('|')]);

  // Update Boxes in a specific cluster
  const handleUpdateClusterBoxes = (clusterId, newBoxes) => {
    const normalizedBoxes = normalizeBoxOrder(newBoxes);
    setClusters((prev) =>
      prev.map((c) => (c.id === clusterId ? { ...c, boxes: normalizedBoxes } : c))
    );
  };

  // Selection Handler
  const handleSelectBox = (clusterId, boxId) => {
    setSelectedClusterId(clusterId);
    setSelectedBoxId(boxId);
  };

  // Auto-Snap a specific box
  const handleAutoSnapBox = (clusterId, boxId) => {
    const canvas = clusterCanvases[clusterId];
    if (!canvas) return;

    setClusters((prev) =>
      prev.map((c) => {
        if (c.id !== clusterId) return c;
        const isMultiBox = c.boxes.length > 1;
        return {
          ...c,
          boxes: c.boxes.map((b) => {
            if (b.id !== boxId) return b;
            const bounds = detectContentBounds(canvas, 0.035, isMultiBox ? b : undefined);
            return bounds ? { ...b, ...bounds } : b;
          }),
        };
      })
    );
  };

  // Auto-Snap All Boxes in All Clusters
  const handleAutoCropAll = () => {
    setClusters((prev) =>
      prev.map((cluster) => {
        if (cluster.isExcluded) return cluster; // Don't shrink full-page excluded cluster
        const canvas = clusterCanvases[cluster.id];
        if (!canvas || cluster.boxes.length === 0) return cluster;
        const isMultiBox = cluster.boxes.length > 1;
        return {
          ...cluster,
          boxes: cluster.boxes.map((b) => {
            const bounds = detectContentBounds(canvas, 0.035, isMultiBox ? b : undefined);
            return bounds ? { ...b, ...bounds } : b;
          }),
        };
      })
    );
  };

  // Auto-Crop Selected Box
  const handleAutoCropSelected = () => {
    if (selectedClusterId && selectedBoxId) {
      handleAutoSnapBox(selectedClusterId, selectedBoxId);
    }
  };

  // Split Selected Box into 2 Columns (Vertical Split)
  const handleSplit2Col = () => {
    if (!selectedClusterId || !selectedBoxId) return;
    const targetCluster = clusters.find((c) => c.id === selectedClusterId);
    if (!targetCluster) return;
    const orderedBoxes = getOrderedBoxes(targetCluster.boxes);
    const targetBox = orderedBoxes.find((b) => b.id === selectedBoxId);
    if (!targetBox) return;

    const halfW = Number((targetBox.width / 2).toFixed(4));
    const box1 = { ...targetBox, width: halfW, name: `${targetBox.name} Left` };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `${targetBox.name} Right`,
      x: Number((targetBox.x + halfW).toFixed(4)),
      y: targetBox.y,
      width: halfW,
      height: targetBox.height,
    };
    const updated = orderedBoxes.flatMap((b) => (b.id === selectedBoxId ? [box1, box2] : [b]));
    handleUpdateClusterBoxes(selectedClusterId, updated);
    handleSelectBox(selectedClusterId, box1.id);
  };

  // Split Selected Box into 2 Rows (Horizontal Split)
  const handleSplit2Row = () => {
    if (!selectedClusterId || !selectedBoxId) return;
    const targetCluster = clusters.find((c) => c.id === selectedClusterId);
    if (!targetCluster) return;
    const orderedBoxes = getOrderedBoxes(targetCluster.boxes);
    const targetBox = orderedBoxes.find((b) => b.id === selectedBoxId);
    if (!targetBox) return;

    const halfH = Number((targetBox.height / 2).toFixed(4));
    const box1 = { ...targetBox, height: halfH, name: `${targetBox.name} Top` };
    const box2 = {
      id: `box_${Date.now()}`,
      name: `${targetBox.name} Bottom`,
      x: targetBox.x,
      y: Number((targetBox.y + halfH).toFixed(4)),
      width: targetBox.width,
      height: halfH,
    };
    const updated = orderedBoxes.flatMap((b) => (b.id === selectedBoxId ? [box1, box2] : [b]));
    handleUpdateClusterBoxes(selectedClusterId, updated);
    handleSelectBox(selectedClusterId, box1.id);
  };

  // Add New Box to Selected Cluster
  const handleAddNewBox = () => {
    const targetCluster = clusters.find((c) => c.id === selectedClusterId) || clusters[0];
    if (!targetCluster) return;
    const orderedBoxes = getOrderedBoxes(targetCluster.boxes);
    const defaultBounds = computeDefaultBoxBounds({
      aspectRatioLock,
      canvas: clusterCanvases[targetCluster.id],
    });

    const newBox = {
      id: `box_${Date.now()}`,
      name: `Rect ${orderedBoxes.length + 1}`,
      ...defaultBounds,
      order: orderedBoxes.length,
    };
    handleUpdateClusterBoxes(targetCluster.id, [...orderedBoxes, newBox]);
    handleSelectBox(targetCluster.id, newBox.id);
  };

  // Reorder Selected Box Earlier (-1) or Later (+1)
  const handleReorderSelectedBox = (direction) => {
    if (!selectedClusterId || !selectedBoxId) return;
    const targetCluster = clusters.find((c) => c.id === selectedClusterId);
    if (!targetCluster) return;

    const reordered = reorderBox(targetCluster.boxes, selectedBoxId, direction);
    if (!reordered) return;
    handleUpdateClusterBoxes(selectedClusterId, reordered);
  };

  // Delete Selected Box
  const handleDeleteSelectedBox = () => {
    if (!selectedClusterId || !selectedBoxId) return;
    const targetCluster = clusters.find((c) => c.id === selectedClusterId);
    const orderedBoxes = getOrderedBoxes(targetCluster?.boxes);
    if (!targetCluster || orderedBoxes.length <= 1) return;

    const remaining = orderedBoxes.filter((b) => b.id !== selectedBoxId);
    handleUpdateClusterBoxes(selectedClusterId, remaining);
    handleSelectBox(selectedClusterId, remaining[0].id);
  };

  // Reset All Clusters to 1 Rectangle and sync selectedBoxId
  const handleResetAllToOneBox = () => {
    const resetClusters = clusters.map((c) => {
      const orderedBoxes = getOrderedBoxes(c.boxes);
      const retainedBox =
        orderedBoxes.length > 0
          ? orderedBoxes[0]
          : {
              id: `box_${c.id}_1`,
              name: 'Rect 1',
              x: 0.08,
              y: 0.08,
              width: 0.84,
              height: 0.84,
            };
      return {
        ...c,
        boxes: normalizeBoxOrder([retainedBox]),
      };
    });

    setClusters(resetClusters);

    const activeCluster = selectedClusterId
      ? resetClusters.find((c) => c.id === selectedClusterId)
      : null;
    setSelectedBoxId(activeCluster?.boxes[0]?.id || null);
  };

  // Export PDF Handler
  const handleConfirmCrop = async (outputFileName) => {
    if (!pdfData || !pdfData.rawBytes) return;

    try {
      setIsExporting(true);
      setExportProgress(0);

      const croppedBytes = await exportCroppedPdf({
        rawBytes: pdfData.rawBytes,
        pdfJsDoc: pdfData.pdfJsDoc,
        isEncrypted: Boolean(pdfData.isEncrypted),
        clusters,
        pageAssignments,
        safetyPaddingPoints: 4,
        onProgress: (p) => setExportProgress(p),
      });

      if (!(croppedBytes instanceof Uint8Array) || croppedBytes.length === 0) {
        throw new Error('Export produced an empty PDF.');
      }

      const blob = new Blob([croppedBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = outputFileName || `${pdfData.fileName.replace(/\.pdf$/i, '')}_cropped.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setIsCropDialogOpen(false);

      try {
        confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
      } catch (_) {}
    } catch (err) {
      console.error('Export failed:', err);
      alert(`Export error: ${err.message || err}`);
    } finally {
      setIsExporting(false);
      setExportProgress(0);
    }
  };

  // Keyboard Shortcuts
  useEffect(() => {
    const isAnyModalOpen =
      isCropDialogOpen ||
      isPreviewOpen ||
      isAboutOpen ||
      isHelpOpen ||
      isExcludePagesOpen;

    const handleKeyDown = (e) => {
      if (isAnyModalOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (isHelpOpen) {
            setIsHelpOpen(false);
          } else if (isAboutOpen) {
            setIsAboutOpen(false);
          } else if (isPreviewOpen) {
            setIsPreviewOpen(false);
          } else if (isCropDialogOpen) {
            if (!isExporting) setIsCropDialogOpen(false);
          } else if (isExcludePagesOpen) {
            handleCloseExcludePages();
          }
        }
        return;
      }

      if (e.key === 'Escape' && docError) {
        e.preventDefault();
        setDocError(null);
        return;
      }

      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
        return;
      }

      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') || e.key === 'Enter') {
        e.preventDefault();
        if (pdfData) setIsCropDialogOpen(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (pdfData) setIsPreviewOpen(true);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        handleDeleteSelectedBox();
        return;
      }

      if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(2.5, Number((z + 0.1).toFixed(2))));
        return;
      }
      if (e.key === '-') {
        setZoom((z) => Math.max(0.2, Number((z - 0.1).toFixed(2))));
        return;
      }
      if (e.key === '0') {
        setZoom(1.0);
        return;
      }

      if ((e.key === '[' || e.key === ']') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!selectedClusterId || !selectedBoxId) return;
        e.preventDefault();
        handleReorderSelectedBox(e.key === '[' ? -1 : 1);
        return;
      }

      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        if (!selectedClusterId || !selectedBoxId) return;
        const targetCluster = clusters.find((c) => c.id === selectedClusterId);
        if (!targetCluster) return;
        const orderedBoxes = getOrderedBoxes(targetCluster.boxes);
        const box = orderedBoxes.find((b) => b.id === selectedBoxId);
        if (!box) return;

        e.preventDefault();
        const step = e.shiftKey ? 0.03 : 0.005;
        let dx = 0;
        let dy = 0;
        if (e.key === 'ArrowLeft') dx = -step;
        if (e.key === 'ArrowRight') dx = step;
        if (e.key === 'ArrowUp') dy = -step;
        if (e.key === 'ArrowDown') dy = step;

        const updated = orderedBoxes.map((b) => {
          if (b.id !== selectedBoxId) return b;
          return {
            ...b,
            x: Math.max(0, Math.min(1 - b.width, Number((b.x + dx).toFixed(4)))),
            y: Math.max(0, Math.min(1 - b.height, Number((b.y + dy).toFixed(4)))),
          };
        });
        handleUpdateClusterBoxes(selectedClusterId, updated);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    pdfData,
    selectedClusterId,
    selectedBoxId,
    clusters,
    isCropDialogOpen,
    isPreviewOpen,
    isAboutOpen,
    isHelpOpen,
    isExcludePagesOpen,
    isExporting,
    docError,
    handleCloseExcludePages,
  ]);

  const activeDoc = pendingPdfData || pdfData;

  return (
    <div className="briss-app-window">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) handleSelectFile(file);
        }}
      />

      {/* Classic Desktop Menu Bar */}
      <MenuBar
        onLoadFile={() => fileInputRef.current?.click()}
        onOpenExcludePages={() => {
          if (!pdfData) return;
          setIsInitialLoadExclude(false);
          setIsExcludePagesOpen(true);
        }}
        onCropPdf={() => setIsCropDialogOpen(true)}
        onPreview={() => setIsPreviewOpen(true)}
        onAutoCropAll={handleAutoCropAll}
        onAutoCropCurrent={handleAutoCropSelected}
        onSplit2Col={handleSplit2Col}
        onSplit2Row={handleSplit2Row}
        onDeleteSelectedBox={handleDeleteSelectedBox}
        onAddNewBox={handleAddNewBox}
        onZoomIn={() => setZoom((z) => Math.min(2.5, Number((z + 0.1).toFixed(2))))}
        onZoomOut={() => setZoom((z) => Math.max(0.2, Number((z - 0.1).toFixed(2))))}
        onZoomFit={() => setZoom(0.75)}
        onZoomReset={() => setZoom(1.0)}
        clusteringMode={clusteringMode}
        onChangeClusteringMode={handleChangeClusteringMode}
        aspectRatioLock={aspectRatioLock}
        onSetAspectRatioLock={setAspectRatioLock}
        onOpenAbout={() => setIsAboutOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        hasDocument={Boolean(pdfData)}
        hasSelectedBox={Boolean(selectedBoxId)}
      />

      {/* Classic Briss Toolbar */}
      <Toolbar
        onLoadFile={() => fileInputRef.current?.click()}
        onCropPdf={() => setIsCropDialogOpen(true)}
        onPreview={() => setIsPreviewOpen(true)}
        onAutoCropAll={handleAutoCropAll}
        onAddNewBox={handleAddNewBox}
        onSplit2Col={handleSplit2Col}
        onZoomIn={() => setZoom((z) => Math.min(2.5, Number((z + 0.1).toFixed(2))))}
        onZoomOut={() => setZoom((z) => Math.max(0.2, Number((z - 0.1).toFixed(2))))}
        onZoomFit={() => setZoom(0.75)}
        onOpenHelp={() => setIsHelpOpen(true)}
        hasDocument={Boolean(pdfData)}
        hasSelectedBox={Boolean(selectedBoxId)}
        zoomPercent={Math.round(zoom * 100)}
      />

      {/* Main Workspace with Side-by-Side Clusters */}
      <main className="briss-workspace-area">
        {docError && pdfData && !isLoadingDoc && (
          <div className="briss-error-banner" role="alert">
            <span className="briss-error-banner-message">
              Error opening file: {docError}
            </span>
            <div className="briss-error-banner-actions">
              <button
                type="button"
                className="briss-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose Another PDF File
              </button>
              <button
                type="button"
                className="briss-btn briss-error-dismiss-btn"
                onClick={() => setDocError(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {isLoadingDoc ? (
          <div className="briss-center-notice">
            <div className="briss-spinner" />
            <p>Loading document metadata...</p>
          </div>
        ) : pdfData ? (
          <BrissCanvas
            clusters={clusters}
            clusterCanvases={clusterCanvases}
            selectedBoxId={selectedBoxId}
            selectedClusterId={selectedClusterId}
            onSelectBox={handleSelectBox}
            onUpdateClusterBoxes={handleUpdateClusterBoxes}
            onAutoSnapBox={handleAutoSnapBox}
            zoom={zoom}
            aspectRatioLock={aspectRatioLock}
            isLoadingOverlay={isLoadingOverlay}
            overlayProgress={overlayProgress}
          />
        ) : docError ? (
          <div className="briss-center-notice error" role="alert">
            <p>Error opening file: {docError}</p>
            <div className="briss-center-notice-actions">
              <button
                type="button"
                className="briss-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose Another PDF File
              </button>
              <button
                type="button"
                className="briss-btn"
                onClick={() => setDocError(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : (
          <div className="briss-center-notice">
            <p>No document loaded. Use <strong>File → Load File</strong> or click below to start.</p>
            <button
              className="briss-btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              Load PDF File
            </button>
          </div>
        )}
      </main>

      {/* Classic Desktop Status Bar */}
      <StatusBar
        fileName={pdfData?.fileName}
        numPages={pdfData?.numPages || 0}
        clusters={clusters}
        selectedClusterId={selectedClusterId}
        selectedBoxId={selectedBoxId}
        zoomPercent={Math.round(zoom * 100)}
        isExporting={isExporting}
        exportProgress={exportProgress}
      />

      {/* Exclude Pages Dialog (Pre-load initial dialog or live re-cluster) */}
      <ExcludePagesDialog
        isOpen={isExcludePagesOpen}
        onClose={handleCloseExcludePages}
        fileName={activeDoc?.fileName}
        numPages={activeDoc?.numPages || 0}
        currentExcludedPages={isInitialLoadExclude ? EMPTY_EXCLUDED_PAGES : excludedPages}
        onApplyExcludedPages={handleApplyExcludedPages}
        isInitialLoad={isInitialLoadExclude}
      />

      {/* Crop Dialog */}
      <CropDialog
        isOpen={isCropDialogOpen}
        onClose={() => setIsCropDialogOpen(false)}
        fileName={pdfData?.fileName}
        numPages={pdfData?.numPages || 0}
        clusters={clusters}
        pageAssignments={pageAssignments}
        onConfirmCrop={handleConfirmCrop}
        onResetAllToOneBox={handleResetAllToOneBox}
        isExporting={isExporting}
        exportProgress={exportProgress}
        isEncrypted={Boolean(pdfData?.isEncrypted)}
      />

      {/* Preview Dialog */}
      <CroppedPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        pdfJsDoc={pdfData?.pdfJsDoc}
        clusters={clusters}
        pageAssignments={pageAssignments}
        numPages={pdfData?.numPages || 0}
        onExport={() => {
          setIsPreviewOpen(false);
          setIsCropDialogOpen(true);
        }}
        isExporting={isExporting}
      />

      {/* About Dialog */}
      <AboutDialog
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
      />

      {/* Instructions Help Dialog */}
      <ShortcutsHelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
      />
    </div>
  );
}
