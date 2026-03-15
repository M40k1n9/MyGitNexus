import { KnowledgeGraph, GraphNode, GraphRelationship } from '../../graph/types.js';
import { generateId } from '../../../lib/utils.js';

const addVarNode = (
  graph: KnowledgeGraph,
  filePath: string,
  varName: string,
  line: number,
  tags: string[],
): string => {
  const nodeId = generateId('CodeElement', `${filePath}:java:var:${varName}`);
  if (!graph.getNode(nodeId)) {
    const node: GraphNode = {
      id: nodeId,
      label: 'CodeElement',
      properties: {
        name: `java:var:${varName}`,
        filePath,
        startLine: line,
        endLine: line,
        tags,
      },
    };
    graph.addNode(node);
  }
  return nodeId;
};

const addFlowEdges = (
  graph: KnowledgeGraph,
  sourceId: string,
  targetId: string,
  line: number,
  reason: string,
) => {
  const types: Array<GraphRelationship['type']> = ['DEFUSE', 'LOAD', 'STORE'];
  for (const t of types) {
    graph.addRelationship({
      id: generateId(String(t), `${sourceId}->${targetId}:${line}`),
      type: t,
      sourceId,
      targetId,
      confidence: 0.7,
      reason,
    });
  }
};

const detectRequestSource = (rhs: string): boolean => {
  return /(\bgetParameter\s*\()|(\bgetHeader\s*\()|(\bgetCookies\s*\()|(\bgetPart\s*\()|(\bgetParts\s*\()|(\breadValue\s*\()|(\bparseRequest\s*\()/.test(rhs);
};

const javaKeywords = new Set([
  'abstract','assert','boolean','break','byte','case','catch','char','class','const','continue','default','do','double','else','enum','extends','final','finally','float','for','goto','if','implements','import','instanceof','int','interface','long','native','new','package','private','protected','public','return','short','static','strictfp','super','switch','synchronized','this','throw','throws','transient','try','void','volatile','while',
  'true','false','null',
]);

const addLambdaNode = (
  graph: KnowledgeGraph,
  filePath: string,
  line: number,
): string => {
  const nodeId = generateId('CodeElement', `${filePath}:java:lambda:${line}`);
  if (!graph.getNode(nodeId)) {
    graph.addNode({
      id: nodeId,
      label: 'CodeElement',
      properties: {
        name: `java:lambda@${line}`,
        filePath,
        startLine: line,
        endLine: line,
        tags: ['lambda'],
      },
    });
  }
  return nodeId;
};

const addLambdaParamNode = (
  graph: KnowledgeGraph,
  filePath: string,
  line: number,
  paramName: string,
): string => {
  const nodeId = generateId('CodeElement', `${filePath}:java:lambda:param:${paramName}:${line}`);
  if (!graph.getNode(nodeId)) {
    graph.addNode({
      id: nodeId,
      label: 'CodeElement',
      properties: {
        name: `java:lambda:param:${paramName}@${line}`,
        filePath,
        startLine: line,
        endLine: line,
        tags: ['lambda','param'],
      },
    });
  }
  return nodeId;
};

const parseLambdaParams = (leftOfArrow: string): string[] => {
  const afterEq = leftOfArrow.includes('=')
    ? leftOfArrow.slice(leftOfArrow.lastIndexOf('=') + 1)
    : leftOfArrow;
  const paramPart = afterEq.trim();
  if (!paramPart) return [];
  if (paramPart.startsWith('(') && paramPart.includes(')')) {
    const inner = paramPart.slice(1, paramPart.indexOf(')'));
    return inner
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => s.split(/\s+/).filter(Boolean).pop() ?? '')
      .filter(Boolean);
  }
  const m = paramPart.match(/\b([A-Za-z_][A-Za-z0-9_]*)\b\s*$/);
  return m ? [m[1]] : [];
};

const parseIdentifiers = (s: string): string[] => {
  const m = s.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g);
  return m ? m : [];
};

export const processJavaDataflow = (
  graph: KnowledgeGraph,
  files: Array<{ path: string; content: string }>
): void => {
  const ident = '[A-Za-z_][A-Za-z0-9_]*';
  const declAssign = new RegExp(`^\\s*(?:${ident}(?:\\s*<[^>]+>)?\\s+)+(${ident})\\s*=\\s*([^;]+);\\s*$`);
  const simpleAssign = new RegExp(`^\\s*(${ident})\\s*=\\s*([^;]+);\\s*$`);
  const rhsIdent = new RegExp(`^\\s*(${ident})\\s*$`);

  for (const file of files) {
    if (!file.path.endsWith('.java')) continue;
    const lines = file.content.split(/\r?\n/);

    const tagsByVar = new Map<string, Set<string>>();
    const firstLineByVar = new Map<string, number>();
    const flows: Array<{ src: string; dst: string; line: number; reason: string }> = [];

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const line = lines[i];

      if (line.includes('->')) {
        const idx = line.indexOf('->');
        const left = line.slice(0, idx);
        const right = line.slice(idx + 2);
        const params = parseLambdaParams(left);
        const lambdaId = addLambdaNode(graph, file.path, lineNo);
        const paramSet = new Set(params);
        for (const p of params) {
          const pId = addLambdaParamNode(graph, file.path, lineNo, p);
          graph.addRelationship({
            id: generateId('LAMBDA_PARAM', `${lambdaId}->${pId}`),
            type: 'LAMBDA_PARAM',
            sourceId: lambdaId,
            targetId: pId,
            confidence: 1.0,
            reason: 'java-lambda',
          });
        }

        const ids = parseIdentifiers(right);
        for (const id of ids) {
          if (paramSet.has(id)) continue;
          if (javaKeywords.has(id)) continue;
          const vId = addVarNode(graph, file.path, id, lineNo, []);
          graph.addRelationship({
            id: generateId('LAMBDA_CAPTURE', `${vId}->${lambdaId}`),
            type: 'LAMBDA_CAPTURE',
            sourceId: vId,
            targetId: lambdaId,
            confidence: 0.7,
            reason: 'java-lambda',
          });
        }
      }

      let dst: string | null = null;
      let rhs: string | null = null;

      const mDecl = line.match(declAssign);
      if (mDecl) {
        dst = mDecl[1];
        rhs = mDecl[2];
      } else {
        const mSimple = line.match(simpleAssign);
        if (mSimple && !line.includes('==')) {
          dst = mSimple[1];
          rhs = mSimple[2];
        }
      }

      if (!dst || !rhs) continue;
      if (!firstLineByVar.has(dst)) firstLineByVar.set(dst, lineNo);

      if (detectRequestSource(rhs)) {
        const set = tagsByVar.get(dst) ?? new Set<string>();
        set.add('RequestSource');
        tagsByVar.set(dst, set);
      }
      if (/invocation\s*\.\s*getStack\s*\(\)\s*\.\s*getContext\s*\(\)\s*\.\s*get\s*\(/.test(rhs)) {
        const set = tagsByVar.get(dst) ?? new Set<string>();
        set.add('InvocationStackContextGetSource');
        tagsByVar.set(dst, set);
      }

      const mRhs = rhs.match(rhsIdent);
      if (!mRhs) continue;
      const src = mRhs[1];
      if (!firstLineByVar.has(src)) firstLineByVar.set(src, lineNo);
      flows.push({ src, dst, line: lineNo, reason: 'java-assign' });
    }

    const idByVar = new Map<string, string>();
    const ensureVar = (name: string, line: number): string => {
      const existing = idByVar.get(name);
      if (existing) return existing;
      const tags = Array.from(tagsByVar.get(name) ?? []);
      const nodeId = addVarNode(graph, file.path, name, line, tags);
      idByVar.set(name, nodeId);
      return nodeId;
    };

    for (const f of flows) {
      const srcLine = firstLineByVar.get(f.src) ?? f.line;
      const dstLine = firstLineByVar.get(f.dst) ?? f.line;
      const srcId = ensureVar(f.src, srcLine);
      const dstId = ensureVar(f.dst, dstLine);
      addFlowEdges(graph, srcId, dstId, f.line, f.reason);
    }
  }
};

export const materializeCallDataflowEdges = (graph: KnowledgeGraph): void => {
  const calls: Array<{ sourceId: string; targetId: string; confidence: number; reason: string }> = [];
  graph.forEachRelationship(r => {
    if (r.type !== 'CALLS') return;
    calls.push({
      sourceId: r.sourceId,
      targetId: r.targetId,
      confidence: r.confidence,
      reason: r.reason,
    });
  });

  for (const c of calls) {
    graph.addRelationship({
      id: generateId('CALL', `${c.sourceId}->${c.targetId}`),
      type: 'CALL',
      sourceId: c.sourceId,
      targetId: c.targetId,
      confidence: c.confidence,
      reason: c.reason,
    });
    graph.addRelationship({
      id: generateId('CALLIMPL', `${c.sourceId}->${c.targetId}`),
      type: 'CALLIMPL',
      sourceId: c.sourceId,
      targetId: c.targetId,
      confidence: c.confidence,
      reason: c.reason,
    });
  }
};
