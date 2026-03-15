import { describe, it, expect } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';

import { runPipelineFromRepo } from '../../src/core/ingestion/pipeline.js';

describe('pipeline Java dataflow integration', () => {
  it('emits Java DEFUSE edges and RequestSource tag', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-java-df-${Date.now()}`);
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });

    const javaPath = path.join(tmpDir, 'src', 'Test.java');
    const relPath = 'src/Test.java';
    const content = [
      'class Test {',
      '  void f(javax.servlet.http.HttpServletRequest request) {',
      '    String a = request.getParameter("x");',
      '    String b = a;',
      '    g();',
      '  }',
      '  void g() {}',
      '}',
      '',
    ].join('\n');
    await fs.writeFile(javaPath, content, 'utf-8');

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});

      const aNode = result.graph.nodes.find(n => n.label === 'CodeElement' && n.properties.filePath === relPath && n.properties.name.includes('java:var:a'));
      const bNode = result.graph.nodes.find(n => n.label === 'CodeElement' && n.properties.filePath === relPath && n.properties.name.includes('java:var:b'));
      expect(aNode).toBeTruthy();
      expect(bNode).toBeTruthy();

      expect((aNode as any).properties.tags).toContain('RequestSource');

      const hasDefuse = result.graph.relationships.some(r => r.type === 'DEFUSE' && r.sourceId === (aNode as any).id && r.targetId === (bNode as any).id);
      expect(hasDefuse).toBe(true);

      const hasCall = result.graph.relationships.some(r => r.type === 'CALL');
      expect(hasCall).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);
});
