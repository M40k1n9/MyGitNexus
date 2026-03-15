import { describe, it, expect } from 'vitest';
import { aggregateTagCounts, aggregateEdgeTypeCounts } from '../../src/core/metrics/coverage.js';

describe('coverage metrics aggregators', () => {
  it('aggregates tag counts from rows with tags arrays', () => {
    const rows = [
      { tags: ['wiring', 'yaml'] },
      { tags: ['wiring', 'yaml', 'RequestSource'] },
      { tags: [] },
      { tags: null },
      { tags: ['RequestSource'] },
    ];
    const counts = aggregateTagCounts(rows);
    expect(counts.wiring).toBe(2);
    expect(counts.yaml).toBe(2);
    expect(counts.RequestSource).toBe(2);
  });

  it('aggregates edge type counts from rows with type/cnt', () => {
    const rows = [
      { type: 'LOAD', cnt: 3 },
      { type: 'STORE', cnt: '2' },
      { type: 'LOAD', cnt: 1 },
    ];
    const counts = aggregateEdgeTypeCounts(rows);
    expect(counts.LOAD).toBe(4);
    expect(counts.STORE).toBe(2);
  });
});
