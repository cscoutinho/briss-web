import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateClusters,
  CLUSTERING_MODES,
  parsePageRangeInput,
  parsePageRangeString,
} from './clustering.js';

describe('generateClusters - visual dimension bucketing', () => {
  it('separates portrait (0°) and rotated landscape (90° and 270°) pages into distinct dimension buckets', () => {
    const pagesMeta = [
      {
        pageNumber: 1,
        width: 600,
        height: 800,
        rotation: 0,
        hasContent: true,
        visualWidth: 400,
        coreWidth: 400,
      },
      {
        pageNumber: 2,
        // Already rotated by PDF.js page.getViewport({ scale: 1.0 })
        width: 800,
        height: 600,
        rotation: 90,
        hasContent: true,
        visualWidth: 600,
        coreWidth: 600,
      },
      {
        pageNumber: 3,
        // Already rotated by PDF.js page.getViewport({ scale: 1.0 })
        width: 800,
        height: 600,
        rotation: 270,
        hasContent: true,
        visualWidth: 600,
        coreWidth: 600,
      },
    ];

    const { clusters, pageAssignments } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    const portraitClusters = clusters.filter((c) => c.name.includes('[600 × 800 pt]'));
    const landscapeClusters = clusters.filter((c) => c.name.includes('[800 × 600 pt]'));

    assert.equal(portraitClusters.length, 1);
    assert.deepEqual(portraitClusters[0].pages, [1]);
    assert.equal(portraitClusters[0].width, 600);
    assert.equal(portraitClusters[0].height, 800);

    // Page 2 (even) and Page 3 (odd) both fall into the 800x600 visual bucket
    assert.equal(landscapeClusters.length, 2);
    const landscapePages = landscapeClusters.flatMap((c) => c.pages).sort((a, b) => a - b);
    assert.deepEqual(landscapePages, [2, 3]);
    landscapeClusters.forEach((c) => {
      assert.equal(c.width, 800);
      assert.equal(c.height, 600);
    });

    assert.notEqual(pageAssignments[1], pageAssignments[2]);
    assert.notEqual(pageAssignments[1], pageAssignments[3]);
  });

  it('keeps 0° and 180° pages with the same dimensions in a single dimension bucket', () => {
    const pagesMeta = [
      {
        pageNumber: 1,
        width: 600,
        height: 800,
        rotation: 0,
        hasContent: true,
        visualWidth: 400,
        coreWidth: 400,
      },
      {
        pageNumber: 2,
        width: 600,
        height: 800,
        rotation: 180,
        hasContent: true,
        visualWidth: 400,
        coreWidth: 400,
      },
    ];

    const { clusters } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    // Only one dimension bucket => no multi-dimension bracket suffix in cluster names
    assert.equal(clusters.length, 2); // Odd + Even standard clusters in the same bucket
    clusters.forEach((c) => {
      assert.equal(c.width, 600);
      assert.equal(c.height, 800);
      assert.ok(!c.name.includes('['), `Unexpected dimension label in "${c.name}"`);
    });
  });

  it('handles negative rotation metadata (e.g. -90°) without swapping visual dimensions', () => {
    const pagesMeta = [
      {
        pageNumber: 1,
        width: 600,
        height: 800,
        rotation: 0,
        hasContent: true,
        visualWidth: 400,
        coreWidth: 400,
      },
      {
        pageNumber: 2,
        width: 800,
        height: 600,
        rotation: -90,
        hasContent: true,
        visualWidth: 600,
        coreWidth: 600,
      },
    ];

    const { clusters } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    const labels = clusters.map((c) => c.name);
    assert.ok(labels.some((name) => name.includes('[600 × 800 pt]')));
    assert.ok(labels.some((name) => name.includes('[800 × 600 pt]')));
  });

  it('preserves 5pt rounding tolerance when bucketing dimensions', () => {
    const pagesMeta = [
      {
        pageNumber: 1,
        width: 600,
        height: 800,
        rotation: 0,
        hasContent: true,
        visualWidth: 400,
        coreWidth: 400,
      },
      {
        pageNumber: 3,
        width: 602,
        height: 798,
        rotation: 0,
        hasContent: true,
        visualWidth: 400,
        coreWidth: 400,
      },
    ];

    const { clusters } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    assert.equal(clusters.length, 1);
    assert.deepEqual(clusters[0].pages, [1, 3]);
    assert.ok(!clusters[0].name.includes('['));
  });

  it('preserves safe fallback behavior when pagesMeta is empty', () => {
    const { clusters, pageAssignments } = generateClusters(
      2,
      [],
      CLUSTERING_MODES.AUTO_BRISS
    );

    assert.equal(clusters.length, 2);
    assert.equal(clusters[0].width, 595);
    assert.equal(clusters[0].height, 842);
    assert.ok(pageAssignments[1]);
    assert.ok(pageAssignments[2]);
  });
});

function makeBodyPage(pageNumber, overrides = {}) {
  return {
    pageNumber,
    width: 595,
    height: 842,
    rotation: 0,
    hasContent: true,
    visualLeft: 90,
    visualRight: 470,
    visualWidth: 380,
    coreLeft: 90,
    coreRight: 470,
    coreWidth: 380,
    ...overrides,
  };
}

function makeBlankPage(pageNumber, width = 595, height = 842) {
  return {
    pageNumber,
    width,
    height,
    rotation: 0,
    hasContent: false,
    visualLeft: 0,
    visualRight: width,
    visualWidth: width,
    coreLeft: 0,
    coreRight: width,
    coreWidth: width,
  };
}

describe('generateClusters - blank page outlier exclusion', () => {
  it('keeps a blank page in its normal odd body cluster in an 8-page PDF', () => {
    const pagesMeta = [
      makeBodyPage(1),
      makeBodyPage(2),
      makeBlankPage(3),
      makeBodyPage(4),
      makeBodyPage(5),
      makeBodyPage(6),
      makeBodyPage(7),
      makeBodyPage(8),
    ];

    const { clusters, pageAssignments } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    const wideClusters = clusters.filter((c) => c.outlierType === 'wide');
    const narrowClusters = clusters.filter((c) => c.outlierType === 'narrow');
    const oddCluster = clusters.find((c) => c.name.includes('Odd Pages'));
    const evenCluster = clusters.find((c) => c.name.includes('Even Pages'));

    assert.equal(wideClusters.length, 0);
    assert.equal(narrowClusters.length, 0);
    assert.deepEqual(oddCluster.pages, [1, 3, 5, 7]);
    assert.deepEqual(evenCluster.pages, [2, 4, 6, 8]);
    assert.equal(pageAssignments[3], oddCluster.id);
  });

  it('prevents multiple blank odd pages from skewing parity medians in a 10-page PDF', () => {
    const pagesMeta = [
      makeBlankPage(1),
      makeBodyPage(2),
      makeBlankPage(3),
      makeBodyPage(4),
      makeBlankPage(5),
      makeBodyPage(6),
      makeBodyPage(7),
      makeBodyPage(8),
      makeBodyPage(9),
      makeBodyPage(10),
    ];

    const { clusters, pageAssignments } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    const wideClusters = clusters.filter((c) => c.outlierType === 'wide');
    const narrowClusters = clusters.filter((c) => c.outlierType === 'narrow');
    const oddCluster = clusters.find((c) => c.name.includes('Odd Pages'));
    const evenCluster = clusters.find((c) => c.name.includes('Even Pages'));

    assert.equal(wideClusters.length, 0);
    assert.equal(narrowClusters.length, 0);
    assert.deepEqual(oddCluster.pages, [1, 3, 5, 7, 9]);
    assert.deepEqual(evenCluster.pages, [2, 4, 6, 8, 10]);
    assert.equal(pageAssignments[7], oddCluster.id);
    assert.equal(pageAssignments[9], oddCluster.id);
  });

  it('handles all-blank parity groups without creating outlier clusters', () => {
    const pagesMeta = [
      makeBlankPage(1),
      makeBlankPage(2),
      makeBlankPage(3),
      makeBlankPage(4),
      makeBlankPage(5),
      makeBlankPage(6),
      makeBlankPage(7),
      makeBlankPage(8),
    ];

    const { clusters } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    assert.equal(clusters.filter((c) => c.isOutlier).length, 0);
    const oddCluster = clusters.find((c) => c.name.includes('Odd Pages'));
    const evenCluster = clusters.find((c) => c.name.includes('Even Pages'));
    assert.deepEqual(oddCluster.pages, [1, 3, 5, 7]);
    assert.deepEqual(evenCluster.pages, [2, 4, 6, 8]);
  });

  it('keeps blank pages in standard body while still isolating genuine wide and narrow outliers', () => {
    const pagesMeta = [
      makeBodyPage(1),
      makeBodyPage(2),
      makeBlankPage(3),
      makeBodyPage(4),
      makeBodyPage(5),
      makeBodyPage(6),
      makeBodyPage(7),
      makeBodyPage(8),
      makeBodyPage(9, {
        visualLeft: 30,
        visualRight: 565,
        visualWidth: 535,
        coreLeft: 30,
        coreRight: 565,
        coreWidth: 535,
      }),
      makeBodyPage(10),
      makeBodyPage(11, {
        visualLeft: 180,
        visualRight: 380,
        visualWidth: 200,
        coreLeft: 180,
        coreRight: 380,
        coreWidth: 200,
      }),
      makeBlankPage(12),
    ];

    const { clusters, pageAssignments } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    const wideCluster = clusters.find((c) => c.outlierType === 'wide');
    const narrowCluster = clusters.find((c) => c.outlierType === 'narrow');
    const oddCluster = clusters.find((c) => c.name.includes('Odd Pages'));
    const evenCluster = clusters.find((c) => c.name.includes('Even Pages'));

    assert.ok(wideCluster);
    assert.ok(narrowCluster);
    assert.deepEqual(wideCluster.pages, [9]);
    assert.deepEqual(narrowCluster.pages, [11]);
    assert.deepEqual(oddCluster.pages, [1, 3, 5, 7]);
    assert.deepEqual(evenCluster.pages, [2, 4, 6, 8, 10, 12]);
    assert.equal(pageAssignments[3], oddCluster.id);
    assert.equal(pageAssignments[12], evenCluster.id);
    assert.equal(pageAssignments[9], wideCluster.id);
    assert.equal(pageAssignments[11], narrowCluster.id);
  });

  it('keeps pages with omitted hasContent eligible for outlier detection', () => {
    const makeFallbackPage = (pageNumber, overrides = {}) => {
      const page = makeBodyPage(pageNumber, overrides);
      delete page.hasContent;
      return page;
    };

    const pagesMeta = [
      makeFallbackPage(1),
      makeFallbackPage(2),
      makeFallbackPage(3),
      makeFallbackPage(4),
      makeFallbackPage(5),
      makeFallbackPage(6),
      makeFallbackPage(7, {
        visualLeft: 30,
        visualRight: 565,
        visualWidth: 535,
        coreLeft: 30,
        coreRight: 565,
        coreWidth: 535,
      }),
      makeFallbackPage(8),
    ];

    const { clusters } = generateClusters(
      pagesMeta.length,
      pagesMeta,
      CLUSTERING_MODES.AUTO_BRISS
    );

    const wideCluster = clusters.find((c) => c.outlierType === 'wide');
    const oddCluster = clusters.find((c) => c.name.includes('Odd Pages'));
    assert.ok(wideCluster);
    assert.deepEqual(wideCluster.pages, [7]);
    assert.deepEqual(oddCluster.pages, [1, 3, 5]);
  });
});

describe('parsePageRangeInput and parsePageRangeString', () => {
  it('parses comma, semicolon, space, and hyphen-spaced delimiters cleanly', () => {
    assert.deepEqual(parsePageRangeInput('1, 2, 5-7', 10), {
      pages: [1, 2, 5, 6, 7],
      invalidTokens: [],
    });
    assert.deepEqual(parsePageRangeInput('1 2 3', 10), {
      pages: [1, 2, 3],
      invalidTokens: [],
    });
    assert.deepEqual(parsePageRangeInput('1; 2; 3', 10), {
      pages: [1, 2, 3],
      invalidTokens: [],
    });
    assert.deepEqual(parsePageRangeInput('1-3 5-7', 10), {
      pages: [1, 2, 3, 5, 6, 7],
      invalidTokens: [],
    });
    assert.deepEqual(parsePageRangeInput('1 - 3; 5 - 7, 9', 10), {
      pages: [1, 2, 3, 5, 6, 7, 9],
      invalidTokens: [],
    });
  });

  it('expands reversed valid in-bounds ranges', () => {
    assert.deepEqual(parsePageRangeInput('5-3', 10), {
      pages: [3, 4, 5],
      invalidTokens: [],
    });
    assert.deepEqual(parsePageRangeInput('8 - 6, 2', 10), {
      pages: [2, 6, 7, 8],
      invalidTokens: [],
    });
  });

  it('treats empty or whitespace-only input as valid with no pages', () => {
    assert.deepEqual(parsePageRangeInput('', 10), {
      pages: [],
      invalidTokens: [],
    });
    assert.deepEqual(parsePageRangeInput('   \t\n  ', 10), {
      pages: [],
      invalidTokens: [],
    });
    assert.deepEqual(parsePageRangeInput('', 0), {
      pages: [],
      invalidTokens: [],
    });
  });

  it('rejects malformed and out-of-range tokens strictly without clamping', () => {
    assert.deepEqual(parsePageRangeInput('1-3-5', 10), {
      pages: [],
      invalidTokens: ['1-3-5'],
    });
    assert.deepEqual(parsePageRangeInput('1abc', 10), {
      pages: [],
      invalidTokens: ['1abc'],
    });
    assert.deepEqual(parsePageRangeInput('2-5xyz', 10), {
      pages: [],
      invalidTokens: ['2-5xyz'],
    });
    assert.deepEqual(parsePageRangeInput('0-3', 10), {
      pages: [],
      invalidTokens: ['0-3'],
    });
    assert.deepEqual(parsePageRangeInput('abc', 10), {
      pages: [],
      invalidTokens: ['abc'],
    });
    assert.deepEqual(parsePageRangeInput('5-15', 10), {
      pages: [],
      invalidTokens: ['5-15'],
    });
    assert.deepEqual(parsePageRangeInput('0, 11, -3, 4-', 10), {
      pages: [],
      invalidTokens: ['0', '11', '-3', '4-'],
    });
  });

  it('returns valid pages alongside invalid tokens for mixed input', () => {
    assert.deepEqual(parsePageRangeInput('1, 3-4, 5-15, abc', 10), {
      pages: [1, 3, 4],
      invalidTokens: ['5-15', 'abc'],
    });
  });

  it('rejects any numeric token when maxPages <= 0', () => {
    assert.deepEqual(parsePageRangeInput('1, 2-3', 0), {
      pages: [],
      invalidTokens: ['1', '2-3'],
    });
    assert.deepEqual(parsePageRangeInput('1', -5), {
      pages: [],
      invalidTokens: ['1'],
    });
  });

  it('parsePageRangeString delegates to parsePageRangeInput and returns sorted number[]', () => {
    assert.deepEqual(parsePageRangeString('5-3 1; 2', 10), [1, 2, 3, 4, 5]);
    assert.deepEqual(parsePageRangeString('1, 5-15, abc', 10), [1]);
    assert.deepEqual(parsePageRangeString('', 10), []);
  });
});
