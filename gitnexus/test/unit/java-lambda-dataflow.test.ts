import { describe, it, expect } from 'vitest';
import { createKnowledgeGraph } from '../../src/core/graph/graph.js';
import { processJavaDataflow } from '../../src/core/ingestion/dataflow/java-dataflow-processor.js';

describe('processJavaDataflow lambda support', () => {
  it('emits LAMBDA_PARAM and LAMBDA_CAPTURE edges', () => {
    const graph = createKnowledgeGraph();
    const filePath = 'src/Lambda.java';

    const content = [
      'class Lambda {',
      '  void f() {',
      '    String outer = "x";',
      '    java.util.function.Function<String,String> fn = s -> outer + s;',
      '  }',
      '}',
      '',
    ].join('\n');

    processJavaDataflow(graph, [{ path: filePath, content }]);

    const hasParam = graph.relationships.some(r => r.type === 'LAMBDA_PARAM');
    const hasCapture = graph.relationships.some(r => r.type === 'LAMBDA_CAPTURE');
    expect(hasParam).toBe(true);
    expect(hasCapture).toBe(true);
  });
});
