import React, { useState, useEffect } from 'react';
import { parsePageRangeInput } from '../utils/clustering';

export default function ExcludePagesDialog({
  isOpen,
  onClose,
  fileName,
  numPages,
  currentExcludedPages = [],
  onApplyExcludedPages,
  isInitialLoad = false,
}) {
  const [inputVal, setInputVal] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setInputVal((currentExcludedPages || []).join(', '));
      setErrorMsg('');
    }
  }, [isOpen, currentExcludedPages]);

  if (!isOpen) return null;

  const handleApply = (e) => {
    if (e) e.preventDefault();
    const { pages, invalidTokens } = parsePageRangeInput(inputVal, numPages);
    if (invalidTokens.length > 0) {
      const tokenList = invalidTokens.map((token) => `"${token}"`).join(', ');
      const boundsText = numPages > 0 ? `1..${numPages}` : 'valid page bounds';
      setErrorMsg(
        `Invalid page ${invalidTokens.length === 1 ? 'entry' : 'entries'}: ${tokenList}. Enter page numbers or ranges within ${boundsText} (e.g. 1, 2, 5-7).`
      );
      return;
    }
    setErrorMsg('');
    onApplyExcludedPages(pages);
    onClose();
  };

  return (
    <div className="briss-dialog-backdrop" onClick={onClose}>
      <div className="briss-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-title-bar">
          <span>{isInitialLoad ? 'Load PDF — Exclude Pages' : 'Exclude Pages from Clustering'}</span>
          <button className="dialog-close-x" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleApply} className="dialog-form">
          <div className="dialog-content">
            {isInitialLoad && (
              <div className="dialog-file-info-header">
                <strong>{fileName || 'document.pdf'}</strong>
                <span>({numPages} total pages)</span>
              </div>
            )}

            <p>
              Enter pages to exclude from regular clustering (e.g. cover page, blank pages, or table of contents).
            </p>

            <div className="dialog-row">
              <label htmlFor="exclude-pages-input">Pages to Exclude (e.g. 1, 2, 5-7):</label>
              <input
                id="exclude-pages-input"
                type="text"
                className={`dialog-input${errorMsg ? ' dialog-input-error' : ''}`}
                value={inputVal}
                onChange={(e) => {
                  setInputVal(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="e.g. 1, 2 (or leave empty for none)"
                aria-invalid={Boolean(errorMsg)}
                aria-describedby={errorMsg ? 'exclude-pages-error' : undefined}
                autoFocus
              />
              {errorMsg && (
                <p id="exclude-pages-error" className="dialog-error-text" role="alert">
                  {errorMsg}
                </p>
              )}
            </div>

            <div className="dialog-info-box">
              <p className="dialog-subtext">
                Excluded pages will be placed into their own dedicated cluster with full-page dimensions (preserved uncropped in the final PDF).
              </p>
            </div>
          </div>

          <div className="dialog-button-bar">
            <button type="button" className="briss-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="briss-btn btn-primary">
              {isInitialLoad ? 'Load & Render Clusters' : 'Apply & Re-Cluster'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
