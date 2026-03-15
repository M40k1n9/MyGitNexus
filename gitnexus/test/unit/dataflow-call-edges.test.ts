import { describe, it, expect } from 'vitest';
import { createKnowledgeGraph } from '../../src/core/graph/graph.js';
import type { GraphNode } from '../../src/core/graph/types.js';

import { materializeCallDataflowEdges } from '../../src/core/ingestion/dataflow/java-dataflow-processor.js';

describe('materializeCallDataflowEdges', () => {
  it('adds CALL and CALLIMPL edges mirroring CALLS', () => {
    const graph = createKnowledgeGraph();
    const m1: GraphNode = { id: 'Method:src/A.java:f', label: 'Method', properties: { name: 'f', filePath: 'src/A.java' } };
    const m2: GraphNode = { id: 'Method:src/B.java:g', label: 'Method', properties: { name: 'g', filePath: 'src/B.java' } };
    graph.addNode(m1);
    graph.addNode(m2);
    graph.addRelationship({
      id: 'CALLS:1',
      type: 'CALLS',
      sourceId: m1.id,
      targetId: m2.id,
      confidence: 1,
      reason: 'test',
    });

    materializeCallDataflowEdges(graph);

    const hasCall = graph.relationships.some(r => r.type === 'CALL' && r.sourceId === m1.id && r.targetId === m2.id);
    const hasCallImpl = graph.relationships.some(r => r.type === 'CALLIMPL' && r.sourceId === m1.id && r.targetId === m2.id);
    expect(hasCall).toBe(true);
    expect(hasCallImpl).toBe(true);
  });
});
