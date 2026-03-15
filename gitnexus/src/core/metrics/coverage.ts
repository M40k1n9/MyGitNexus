export const aggregateTagCounts = (rows: Array<{ tags?: unknown }>): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const tags = (row as any)?.tags;
    if (!Array.isArray(tags)) continue;
    for (const t of tags) {
      if (typeof t !== 'string') continue;
      const key = t.trim();
      if (!key) continue;
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
};

export const aggregateEdgeTypeCounts = (rows: Array<{ type?: unknown; cnt?: unknown }>): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const type = (row as any)?.type;
    if (typeof type !== 'string' || !type.trim()) continue;
    const n = Number((row as any)?.cnt);
    const inc = Number.isFinite(n) ? n : 0;
    counts[type] = (counts[type] ?? 0) + inc;
  }
  return counts;
};
