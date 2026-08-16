import React from 'react';

export default function AboutDialog({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <div className="briss-dialog-backdrop" onClick={onClose}>
      <div className="briss-dialog about-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-title-bar">
          <span>About Briss Web</span>
          <button className="dialog-close-x" onClick={onClose}>✕</button>
        </div>

        <div className="dialog-content about-content">
          <div className="about-header">
            <div className="about-logo">⧉</div>
            <div>
              <h2 className="about-title">Briss (Web Edition)</h2>
              <p className="about-version">Version 2.0 • In-Browser Visual PDF Slicer & Multi-Cropper</p>
            </div>
          </div>

          <p className="about-desc">
            Briss is a tool for cropping PDF files. It allows you to visually select regions of interest
            across all pages by creating an overlay of transparent pages grouped into clusters (odd/even).
          </p>

          <div className="about-credits">
            <p><strong>Core Features:</strong></p>
            <ul>
              <li>Multi-page composite overlay (all pages rendered simultaneously)</li>
              <li>Odd / Even page clustering</li>
              <li>Multi-box column splitting (2-column papers to single sequential pages)</li>
              <li>100% Client-side lossless export using pdf-lib and PDF.js</li>
            </ul>
          </div>
        </div>

        <div className="dialog-button-bar">
          <button className="briss-btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
