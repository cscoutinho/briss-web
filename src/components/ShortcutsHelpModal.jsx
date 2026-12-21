import React from 'react';
import { Keyboard, Sparkles, Columns, BookOpen, Smartphone } from 'lucide-react';

export default function ShortcutsHelpModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <div className="briss-dialog-backdrop" onClick={onClose}>
      <div
        className="briss-dialog help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-title-bar">
          <span id="help-dialog-title" className="help-dialog-title">
            <Sparkles size={14} />
            <span>How Briss Web Works</span>
          </span>
          <button
            type="button"
            className="dialog-close-x"
            onClick={onClose}
            title="Close Help"
            aria-label="Close Help"
          >
            ✕
          </button>
        </div>

        <div className="dialog-content help-content">
          <div className="help-grid">
            <div className="help-card">
              <div className="help-icon-wrap">
                <BookOpen size={20} />
              </div>
              <div className="help-info">
                <h3>Ghost Multi-Page Overlay</h3>
                <p>
                  Briss blends multiple PDF pages on top of each other using the <em>darken</em> composite algorithm.
                  This ensures that all headers, footers, and text across the entire book or chapter are visible simultaneously so you never accidentally crop out any content.
                </p>
              </div>
            </div>

            <div className="help-card">
              <div className="help-icon-wrap">
                <Columns size={20} />
              </div>
              <div className="help-info">
                <h3>Multi-Box Slicing (2-Column & Book Scans)</h3>
                <p>
                  Draw multiple crop boxes on the same page cluster! Briss will automatically duplicate the pages and assign Box 1 to the first slice and Box 2 to the second slice, converting 2-column papers into comfortable single-column reading streams.
                </p>
              </div>
            </div>

            <div className="help-card">
              <div className="help-icon-wrap">
                <Smartphone size={20} />
              </div>
              <div className="help-info">
                <h3>Mobile & Touch Friendly</h3>
                <p>
                  On phones and tablets, drag the crop handles or pinch to zoom. Use the auto-snap tool to automatically hug text boundaries with a single tap.
                </p>
              </div>
            </div>

            <div className="help-card">
              <div className="help-icon-wrap">
                <Keyboard size={20} />
              </div>
              <div className="help-info">
                <h3>Keyboard Shortcuts</h3>
                <ul className="shortcuts-list">
                  <li><kbd>Arrow Keys</kbd> Nudge selected box by 0.5%</li>
                  <li><kbd>Shift + Arrows</kbd> Fast nudge by 3%</li>
                  <li><kbd>[</kbd> / <kbd>]</kbd> Move selected slice earlier / later</li>
                  <li><kbd>Delete / Backspace</kbd> Remove selected box</li>
                  <li><kbd>+</kbd> / <kbd>-</kbd> Zoom in / Zoom out</li>
                  <li><kbd>0</kbd> Reset zoom to 100%</li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div className="dialog-button-bar">
          <button type="button" className="briss-btn btn-primary" onClick={onClose}>
            Got it, Let&apos;s Crop!
          </button>
        </div>
      </div>
    </div>
  );
}
