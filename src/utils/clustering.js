/**
 * Parity-Aware Visual Body & Figure Outlier Clustering Engine
 * 
 * Accurately isolates:
 * 1. Physical Page Dimensions (MediaBox / Aspect Ratio).
 * 2. Visual Figures, Diagrams, Drawings & Wide Tables (Separated by Odd/Even baselines):
 *    - Odd pages baseline vs Even pages baseline.
 *    - Detects any figure or drawing extending beyond standard margin boundaries (>18pt).
 * 3. Pure standard body text pages for Odd & Even clusters.
 * 4. Preserved cluster for Excluded pages.
 */

export const CLUSTERING_MODES = {
  AUTO_BRISS: 'auto_briss',
  SINGLE: 'single',
  PER_PAGE: 'per_page',
};

export const COLOR_PALETTE = [
  '#0066cc', // Classic Briss Blue
  '#008844', // Green
  '#d97706', // Amber (Figures / Wide)
  '#9333ea', // Purple (Narrow / Titles)
  '#0891b2', // Cyan
  '#dc2626', // Red
  '#475569', // Slate Gray
];

/**
 * Robust Parity-Separated Outlier Detection
 */
function partitionPagesByVisualOutliers(pagesMetaList) {
  const oddPages = pagesMetaList.filter((p) => p.pageNumber % 2 === 1);
  const evenPages = pagesMetaList.filter((p) => p.pageNumber % 2 === 0);

  const evaluateGroup = (group) => {
    if (!group || group.length < 4) {
      return { standard: group, wide: [], narrow: [] };
    }

    const contentPages = group.filter((p) => p.hasContent !== false);
    if (contentPages.length < 4) {
      return { standard: group, wide: [], narrow: [] };
    }

    const lefts = contentPages.map((p) => p.coreLeft !== undefined ? p.coreLeft : (p.visualLeft || 0)).sort((a, b) => a - b);
    const rights = contentPages.map((p) => p.coreRight !== undefined ? p.coreRight : (p.visualRight || p.width)).sort((a, b) => a - b);
    const widths = contentPages.map((p) => p.coreWidth !== undefined ? p.coreWidth : (p.visualWidth || p.width)).sort((a, b) => a - b);
    const n = contentPages.length;

    const medLeft = lefts[Math.floor(n * 0.5)];
    const medRight = rights[Math.floor(n * 0.5)];
    const medWidth = widths[Math.floor(n * 0.5)];

    const standard = [];
    const wide = [];
    const narrow = [];

    group.forEach((p) => {
      if (p.hasContent === false) {
        standard.push(p);
        return;
      }

      const l = p.coreLeft !== undefined ? p.coreLeft : (p.visualLeft || 0);
      const r = p.coreRight !== undefined ? p.coreRight : (p.visualRight || p.width);
      const w = p.coreWidth !== undefined ? p.coreWidth : (p.visualWidth || p.width);

      // Check if figure / drawing exceeds normal text block boundaries (10pt tolerance)
      const isExtendingLeft = l < medLeft - 10;
      const isExtendingRight = r > medRight + 10;
      const isWideWidth = w > medWidth + 16;
      const isNarrow = w < medWidth * 0.70;

      if (isExtendingLeft || isExtendingRight || isWideWidth) {
        wide.push(p);
      } else if (isNarrow && p.hasContent) {
        narrow.push(p);
      } else {
        standard.push(p);
      }
    });

    return { standard, wide, narrow };
  };

  const oddRes = evaluateGroup(oddPages);
  const evenRes = evaluateGroup(evenPages);

  return {
    oddStandard: oddRes.standard,
    evenStandard: evenRes.standard,
    wideOutliers: [...oddRes.wide, ...evenRes.wide].sort((a, b) => a.pageNumber - b.pageNumber),
    narrowOutliers: [...oddRes.narrow, ...evenRes.narrow].sort((a, b) => a.pageNumber - b.pageNumber),
  };
}

/**
 * Briss Content-Aware Clustering Algorithm
 */
export function generateClusters(
  numPages,
  pagesMeta = [],
  mode = CLUSTERING_MODES.AUTO_BRISS,
  excludedPages = []
) {
  if (numPages <= 0) return { clusters: [], pageAssignments: {} };

  const clusters = [];
  const pageAssignments = {};
  const excludedSet = new Set(excludedPages);

  // Active pages metadata
  const activePagesMeta = pagesMeta.length > 0
    ? pagesMeta.filter((m) => !excludedSet.has(m.pageNumber))
    : Array.from({ length: numPages }, (_, i) => ({
        pageNumber: i + 1,
        width: 595,
        height: 842,
        rotation: 0,
        visualWidth: 380,
        coreWidth: 380,
      })).filter((m) => !excludedSet.has(m.pageNumber));

  // 1. Excluded Pages Cluster (Preserved in full 100% page dimensions)
  if (excludedPages && excludedPages.length > 0) {
    const exClusterId = 'cluster_excluded';
    clusters.push({
      id: exClusterId,
      name: 'Cluster: Excluded Pages (Preserved)',
      isExcluded: true,
      color: '#64748b',
      pages: [...excludedPages].sort((a, b) => a - b),
      boxes: [
        {
          id: `box_${exClusterId}_1`,
          name: 'Full Page',
          x: 0.0,
          y: 0.0,
          width: 1.0,
          height: 1.0,
          order: 0,
        },
      ],
    });
    excludedPages.forEach((p) => {
      pageAssignments[p] = exClusterId;
    });
  }

  // 2. Active pages clustering
  if (mode === CLUSTERING_MODES.AUTO_BRISS) {
    // Group active pages by visual viewport dimensions (5pt tolerance).
    // pagesMeta width/height already reflect page rotation via PDF.js page.getViewport({ scale: 1.0 }) in pdfEngine.js.
    const dimBuckets = new Map();

    activePagesMeta.forEach((meta) => {
      const rawW = meta.width;
      const rawH = meta.height;

      const normW = Math.round(rawW / 5) * 5;
      const normH = Math.round(rawH / 5) * 5;
      const key = `${normW}x${normH}`;

      if (!dimBuckets.has(key)) {
        dimBuckets.set(key, {
          width: rawW,
          height: rawH,
          label: `${Math.round(rawW)} × ${Math.round(rawH)} pt`,
          pagesMeta: [],
        });
      }
      dimBuckets.get(key).pagesMeta.push(meta);
    });

    let clusterIndex = 1;

    // Process each physical dimension bucket
    dimBuckets.forEach((bucket) => {
      const isMultiDim = dimBuckets.size > 1;
      const dimLabel = isMultiDim ? ` [${bucket.label}]` : '';

      // Perform Parity-Separated Visual Outlier Analysis
      const { oddStandard, evenStandard, wideOutliers, narrowOutliers } = partitionPagesByVisualOutliers(bucket.pagesMeta);

      // (A) Dedicated Cluster for Wide Pages with Figures, Diagrams, Tables
      if (wideOutliers.length > 0) {
        const wideClusterId = `cluster_wide_${clusterIndex}`;
        const widePageNums = wideOutliers.map((p) => p.pageNumber);
        clusters.push({
          id: wideClusterId,
          name: `Cluster ${clusterIndex}: Wide Pages (Figures & Tables)${dimLabel}`,
          isOutlier: true,
          outlierType: 'wide',
          color: '#d97706', // Amber warning
          pages: widePageNums,
          width: bucket.width,
          height: bucket.height,
          boxes: [
            {
              id: `box_${wideClusterId}_1`,
              name: 'Wide / Figure Crop',
              x: 0.04,
              y: 0.04,
              width: 0.92,
              height: 0.92,
              order: 0,
            },
          ],
        });
        widePageNums.forEach((p) => { pageAssignments[p] = wideClusterId; });
        clusterIndex++;
      }

      // (B) Dedicated Cluster for Narrow Pages (Titles / Headings)
      if (narrowOutliers.length > 0) {
        const narrowClusterId = `cluster_narrow_${clusterIndex}`;
        const narrowPageNums = narrowOutliers.map((p) => p.pageNumber);
        clusters.push({
          id: narrowClusterId,
          name: `Cluster ${clusterIndex}: Narrow Pages (Titles/Headings)${dimLabel}`,
          isOutlier: true,
          outlierType: 'narrow',
          color: '#9333ea', // Purple
          pages: narrowPageNums,
          width: bucket.width,
          height: bucket.height,
          boxes: [
            {
              id: `box_${narrowClusterId}_1`,
              name: 'Narrow Crop',
              x: 0.15,
              y: 0.15,
              width: 0.70,
              height: 0.70,
              order: 0,
            },
          ],
        });
        narrowPageNums.forEach((p) => { pageAssignments[p] = narrowClusterId; });
        clusterIndex++;
      }

      // (C) Odd Standard Body Text Pages
      const oddPageNums = oddStandard.map((p) => p.pageNumber);
      if (oddPageNums.length > 0) {
        const oddClusterId = `cluster_${clusterIndex}`;
        clusters.push({
          id: oddClusterId,
          name: `Cluster ${clusterIndex}: Odd Pages (Body Text)${dimLabel}`,
          color: COLOR_PALETTE[(clusterIndex - 1) % COLOR_PALETTE.length],
          pages: oddPageNums,
          width: bucket.width,
          height: bucket.height,
          boxes: [
            {
              id: `box_${oddClusterId}_1`,
              name: 'Rect 1',
              x: 0.08,
              y: 0.08,
              width: 0.84,
              height: 0.84,
              order: 0,
            },
          ],
        });
        oddPageNums.forEach((p) => { pageAssignments[p] = oddClusterId; });
        clusterIndex++;
      }

      // (D) Even Standard Body Text Pages
      const evenPageNums = evenStandard.map((p) => p.pageNumber);
      if (evenPageNums.length > 0) {
        const evenClusterId = `cluster_${clusterIndex}`;
        clusters.push({
          id: evenClusterId,
          name: `Cluster ${clusterIndex}: Even Pages (Body Text)${dimLabel}`,
          color: COLOR_PALETTE[(clusterIndex - 1) % COLOR_PALETTE.length],
          pages: evenPageNums,
          width: bucket.width,
          height: bucket.height,
          boxes: [
            {
              id: `box_${evenClusterId}_1`,
              name: 'Rect 1',
              x: 0.08,
              y: 0.08,
              width: 0.84,
              height: 0.84,
              order: 0,
            },
          ],
        });
        evenPageNums.forEach((p) => { pageAssignments[p] = evenClusterId; });
        clusterIndex++;
      }
    });

  } else if (mode === CLUSTERING_MODES.SINGLE) {
    const allPages = activePagesMeta.map((m) => m.pageNumber);
    if (allPages.length > 0) {
      clusters.push({
        id: 'cluster_all',
        name: 'Cluster 1: All Body Pages',
        color: COLOR_PALETTE[0],
        pages: allPages,
        boxes: [
          {
            id: 'box_all_1',
            name: 'Rect 1',
            x: 0.08,
            y: 0.08,
            width: 0.84,
            height: 0.84,
            order: 0,
          },
        ],
      });
      allPages.forEach((p) => { pageAssignments[p] = 'cluster_all'; });
    }
  }

  return { clusters, pageAssignments };
}

/**
 * Format page ranges into readable string (e.g. [1, 2, 3, 5, 7, 8] -> "1-3, 5, 7-8")
 */
export function formatPageRanges(pages) {
  if (!pages || pages.length === 0) return 'None';
  const sorted = [...pages].sort((a, b) => a - b);
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
      prev = cur;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

/**
 * Parse string range (e.g. "1-3, 5, 7-10", "1 2 3", "1; 2; 3") into sorted valid
 * page numbers and a list of rejected tokens.
 */
export function parsePageRangeInput(rangeStr, maxPages) {
  if (typeof rangeStr !== 'string' || !rangeStr.trim()) {
    return { pages: [], invalidTokens: [] };
  }

  const normalized = rangeStr.trim().replace(/\s*-\s*/g, '-');
  const tokens = normalized.split(/[\s,;]+/).filter(Boolean);
  const pageSet = new Set();
  const invalidTokens = [];
  const hasValidMax = Number.isFinite(maxPages) && maxPages >= 1;

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const p = Number(token);
      if (hasValidMax && p >= 1 && p <= maxPages) {
        pageSet.add(p);
      } else {
        invalidTokens.push(token);
      }
    } else if (/^\d+-\d+$/.test(token)) {
      const [startStr, endStr] = token.split('-');
      const start = Number(startStr);
      const end = Number(endStr);
      if (
        hasValidMax &&
        start >= 1 &&
        end >= 1 &&
        start <= maxPages &&
        end <= maxPages
      ) {
        const from = Math.min(start, end);
        const to = Math.max(start, end);
        for (let p = from; p <= to; p++) {
          pageSet.add(p);
        }
      } else {
        invalidTokens.push(token);
      }
    } else {
      invalidTokens.push(token);
    }
  }

  return {
    pages: Array.from(pageSet).sort((a, b) => a - b),
    invalidTokens,
  };
}

/**
 * Parse string range (e.g. "1-3, 5, 7-10") into array of page numbers
 */
export function parsePageRangeString(rangeStr, maxPages) {
  return parsePageRangeInput(rangeStr, maxPages).pages;
}
