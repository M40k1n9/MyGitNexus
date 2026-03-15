import { describe, it, expect } from 'vitest';
import { createKnowledgeGraph } from '../../src/core/graph/graph.js';
import type { GraphNode } from '../../src/core/graph/types.js';

import { processJavaDataflow } from '../../src/core/ingestion/dataflow/java-dataflow-processor.js';

const addFileNode = (graph: ReturnType<typeof createKnowledgeGraph>, filePath: string) => {
  const node: GraphNode = {
    id: `File:${filePath}`,
    label: 'File',
    properties: { name: filePath.split('/').pop() ?? filePath, filePath },
  };
  graph.addNode(node);
};

describe('processJavaDataflow', () => {
  it('emits DEFUSE/LOAD/STORE edges for simple assignments and tags request sources', () => {
    const graph = createKnowledgeGraph();
    const filePath = 'src/Test.java';
    addFileNode(graph, filePath);

    const content = [
      'class Test {',
      '  void f(javax.servlet.http.HttpServletRequest request) {',
      '    String a = request.getParameter("x");',
      '    String b = a;',
      '  }',
      '}',
      '',
    ].join('\n');

    processJavaDataflow(graph, [{ path: filePath, content }]);

    const aNode = graph.nodes.find(n => n.label === 'CodeElement' && n.properties.name.includes('java:var:a'));
    const bNode = graph.nodes.find(n => n.label === 'CodeElement' && n.properties.name.includes('java:var:b'));
    expect(aNode).toBeTruthy();
    expect(bNode).toBeTruthy();

    expect((aNode as any).properties.tags).toContain('RequestSource');

    const hasDefuse = graph.relationships.some(r => r.type === 'DEFUSE' && r.sourceId === (aNode as any).id && r.targetId === (bNode as any).id);
    const hasLoad = graph.relationships.some(r => r.type === 'LOAD' && r.sourceId === (aNode as any).id && r.targetId === (bNode as any).id);
    const hasStore = graph.relationships.some(r => r.type === 'STORE' && r.sourceId === (aNode as any).id && r.targetId === (bNode as any).id);
    expect(hasDefuse).toBe(true);
    expect(hasLoad).toBe(true);
    expect(hasStore).toBe(true);
  });
});
