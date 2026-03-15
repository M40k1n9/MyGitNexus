import { KnowledgeGraph, GraphNode, GraphRelationship } from '../../graph/types.js';
import { generateId } from '../../../lib/utils.js';

type WiringEdgeType =
  | 'BIND_WEBXML'
  | 'BIND_STRUTS_XML'
  | 'BIND_DUBBO_XML'
  | 'BIND_MOTAN_XML'
  | 'BIND_MYBATIS_XML'
  | 'BIND_MYBATIS_ANNOTATION'
  | 'BIND_THRIFT_IDL'
  | 'BIND_JSP'
  | 'BIND_JSF'
  | 'BIND_CXF_XML'
  | 'BIND_YAML'
  | 'BIND_PROPERTIES'
  | 'BIND_POM'
  | 'BIND_GRADLE';

const addCodeElement = (
  graph: KnowledgeGraph,
  filePath: string,
  name: string,
  startLine: number,
  endLine: number,
  description: string,
  tags: string[]
): string => {
  const nodeId = generateId('CodeElement', `${filePath}:${name}:${startLine}`);
  const node: GraphNode = {
    id: nodeId,
    label: 'CodeElement',
    properties: {
      name,
      filePath,
      startLine,
      endLine,
      description,
      tags,
    },
  };
  graph.addNode(node);
  return nodeId;
};

const addBindEdge = (
  graph: KnowledgeGraph,
  type: WiringEdgeType,
  sourceId: string,
  targetId: string,
  confidence: number,
  reason: string,
): void => {
  const relId = generateId(type, `${sourceId}->${targetId}`);
  const rel: GraphRelationship = {
    id: relId,
    type,
    sourceId,
    targetId,
    confidence,
    reason,
  };
  graph.addRelationship(rel);
};

const parseProperties = (content: string): Array<{ key: string; value: string; line: number }> => {
  const out: Array<{ key: string; value: string; line: number }> = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
    const m = trimmed.match(/^([^:=\s]+)\s*[:=]\s*(.*)$/);
    if (!m) continue;
    out.push({ key: m[1], value: m[2] ?? '', line: i + 1 });
  }
  return out;
};

const parseYamlFlat = (content: string): Array<{ key: string; value: string; line: number }> => {
  const out: Array<{ key: string; value: string; line: number }> = [];
  const lines = content.split(/\r?\n/);
  const stack: Array<{ indent: number; key: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const m = raw.match(/^(\s*)([^#:\s][^:]*):\s*(.*)$/);
    if (!m) continue;
    const indent = m[1].length;
    const keyPart = String(m[2]).trim();
    const valuePart = String(m[3] ?? '').trim();

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    stack.push({ indent, key: keyPart });
    const fullKey = stack.map(s => s.key).join('.');
    out.push({ key: fullKey, value: valuePart, line: i + 1 });
  }
  return out;
};

const parseWebXmlClasses = (content: string): Array<{ fqn: string; line: number; kind: 'servlet' | 'filter' }> => {
  const out: Array<{ fqn: string; line: number; kind: 'servlet' | 'filter' }> = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m1 = line.match(/<servlet-class>\s*([^<\s]+)\s*<\/servlet-class>/);
    if (m1) out.push({ fqn: m1[1], line: i + 1, kind: 'servlet' });
    const m2 = line.match(/<filter-class>\s*([^<\s]+)\s*<\/filter-class>/);
    if (m2) out.push({ fqn: m2[1], line: i + 1, kind: 'filter' });
  }
  return out;
};

const parseXmlAttrFqns = (content: string, attr: string): Array<{ fqn: string; line: number }> => {
  const out: Array<{ fqn: string; line: number }> = [];
  const lines = content.split(/\r?\n/);
  const re = new RegExp(`\\b${attr}\\s*=\\s*"([^"]+)"`);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const fqn = m[1].trim();
    if (!fqn.includes('.')) continue;
    out.push({ fqn, line: i + 1 });
  }
  return out;
};

const parseMyBatisNamespace = (content: string): { ns: string | null; line: number } => {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < Math.min(lines.length, 80); i++) {
    const m = lines[i].match(/\bnamespace\s*=\s*"([^"]+)"/);
    if (m) return { ns: m[1].trim(), line: i + 1 };
  }
  return { ns: null, line: 1 };
};

const parseMyBatisStatementIds = (content: string): Array<{ id: string; line: number; kind: string }> => {
  const out: Array<{ id: string; line: number; kind: string }> = [];
  const lines = content.split(/\r?\n/);
  const re = /<(select|update|insert|delete)\b[^>]*\bid\s*=\s*"([^"]+)"/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    out.push({ kind: m[1], id: m[2].trim(), line: i + 1 });
  }
  return out;
};

const parseThriftServices = (content: string): Array<{ service: string; line: number }> => {
  const out: Array<{ service: string; line: number }> = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*service\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/);
    if (m) out.push({ service: m[1], line: i + 1 });
  }
  return out;
};

const parseThriftRpcs = (content: string): Array<{ service: string | null; rpc: string; line: number; returnType: string }> => {
  const out: Array<{ service: string | null; rpc: string; line: number; returnType: string }> = [];
  const lines = content.split(/\r?\n/);
  let currentService: string | null = null;
  let braceDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const svc = line.match(/^\s*service\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/);
    if (svc) {
      currentService = svc[1];
      braceDepth = 1;
      continue;
    }

    if (currentService) {
      if (line.includes('{')) braceDepth++;
      if (line.includes('}')) braceDepth--;
      if (braceDepth <= 0) {
        currentService = null;
        braceDepth = 0;
        continue;
      }

      const rpc = line.match(/^\s*([A-Za-z_][A-Za-z0-9_.<>]*)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (rpc) out.push({ service: currentService, returnType: rpc[1], rpc: rpc[2], line: i + 1 });
    }
  }

  return out;
};

const parseFacesManagedBeans = (content: string): Array<{ name: string; cls: string; line: number }> => {
  const out: Array<{ name: string; cls: string; line: number }> = [];
  const lines = content.split(/\r?\n/);

  let currentName: { value: string; line: number } | null = null;
  let currentClass: { value: string; line: number } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const name = line.match(/<managed-bean-name>\s*([^<\s]+)\s*<\/managed-bean-name>/);
    if (name) currentName = { value: name[1].trim(), line: i + 1 };
    const cls = line.match(/<managed-bean-class>\s*([^<\s]+)\s*<\/managed-bean-class>/);
    if (cls) currentClass = { value: cls[1].trim(), line: i + 1 };

    if (currentName && currentClass) {
      out.push({ name: currentName.value, cls: currentClass.value, line: Math.min(currentName.line, currentClass.line) });
      currentName = null;
      currentClass = null;
    }
  }
  return out;
};

const buildClassIndex = (graph: KnowledgeGraph): Map<string, string[]> => {
  const idx = new Map<string, string[]>();
  graph.forEachNode(n => {
    if (n.label !== 'Class') return;
    const name = n.properties.name;
    if (!name) return;
    const list = idx.get(name) ?? [];
    list.push(n.id);
    idx.set(name, list);
  });
  return idx;
};

export interface WiringStats {
  files: number;
  items: number;
  edges: number;
}

export const processWiring = (
  graph: KnowledgeGraph,
  files: Array<{ path: string; content: string }>
): WiringStats => {
  const classIdx = buildClassIndex(graph);
  let items = 0;
  let edges = 0;

  for (const file of files) {
    const filePath = file.path;
    const content = file.content;
    const fileNodeId = generateId('File', filePath);

    if (filePath.endsWith('.properties')) {
      const kvs = parseProperties(content);
      for (const kv of kvs) {
        const nodeId = addCodeElement(graph, filePath, `properties:${kv.key}`, kv.line, kv.line, kv.value, ['wiring', 'properties']);
        addBindEdge(graph, 'BIND_PROPERTIES', fileNodeId, nodeId, 1.0, 'properties');
        items++;
        edges++;
      }
      continue;
    }

    if (filePath.endsWith('.yml') || filePath.endsWith('.yaml')) {
      const kvs = parseYamlFlat(content);
      for (const kv of kvs) {
        const nodeId = addCodeElement(graph, filePath, `yaml:${kv.key}`, kv.line, kv.line, kv.value, ['wiring', 'yaml']);
        addBindEdge(graph, 'BIND_YAML', fileNodeId, nodeId, 1.0, 'yaml');
        items++;
        edges++;
      }
      continue;
    }

    if (filePath.endsWith('pom.xml')) {
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m = line.match(/<dependency>\s*$/);
        if (!m) continue;
        const start = i;
        const block: string[] = [];
        for (let j = i; j < Math.min(lines.length, i + 30); j++) {
          block.push(lines[j]);
          if (lines[j].includes('</dependency>')) { i = j; break; }
        }
        const blockStr = block.join('\n');
        const g = blockStr.match(/<groupId>\s*([^<\s]+)\s*<\/groupId>/)?.[1] ?? '';
        const a = blockStr.match(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/)?.[1] ?? '';
        const v = blockStr.match(/<version>\s*([^<\s]+)\s*<\/version>/)?.[1] ?? '';
        const coord = [g, a, v].filter(Boolean).join(':');
        if (!coord) continue;
        const nodeId = addCodeElement(graph, filePath, `pom:dep:${coord}`, start + 1, i + 1, coord, ['wiring', 'pom', 'dependency']);
        addBindEdge(graph, 'BIND_POM', fileNodeId, nodeId, 1.0, 'pom');
        items++;
        edges++;
      }
      continue;
    }

    if (filePath.endsWith('.gradle') || filePath.endsWith('.gradle.kts')) {
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m = line.match(/\b(implementation|api|compileOnly|runtimeOnly|testImplementation)\b\s*\(?\s*['\"]([^'\"]+)['\"]/);
        if (!m) continue;
        const coord = m[2];
        const nodeId = addCodeElement(graph, filePath, `gradle:dep:${coord}`, i + 1, i + 1, coord, ['wiring', 'gradle', 'dependency']);
        addBindEdge(graph, 'BIND_GRADLE', fileNodeId, nodeId, 1.0, 'gradle');
        items++;
        edges++;
      }
      continue;
    }

    if (filePath.endsWith('web.xml')) {
      const classes = parseWebXmlClasses(content);
      for (const cls of classes) {
        const nodeId = addCodeElement(graph, filePath, `webxml:${cls.kind}:${cls.fqn}`, cls.line, cls.line, cls.fqn, ['wiring', 'webxml', cls.kind]);
        addBindEdge(graph, 'BIND_WEBXML', fileNodeId, nodeId, 1.0, 'webxml');
        items++;
        edges++;

        const simple = cls.fqn.split('.').pop() ?? '';
        const matches = simple ? (classIdx.get(simple) ?? []) : [];
        if (matches.length === 1) {
          addBindEdge(graph, 'BIND_WEBXML', fileNodeId, matches[0], 0.8, 'webxml:class');
          edges++;
        } else if (matches.length > 1) {
          for (const id of matches.slice(0, 5)) {
            addBindEdge(graph, 'BIND_WEBXML', fileNodeId, id, 0.25, 'webxml:ambiguous');
            edges++;
          }
        }
      }
      continue;
    }

    if (filePath.endsWith('struts.xml')) {
      const classRefs = parseXmlAttrFqns(content, 'class');
      for (const ref of classRefs) {
        const nodeId = addCodeElement(graph, filePath, `struts:class:${ref.fqn}`, ref.line, ref.line, ref.fqn, ['wiring', 'struts']);
        addBindEdge(graph, 'BIND_STRUTS_XML', fileNodeId, nodeId, 1.0, 'struts');
        items++;
        edges++;

        const simple = ref.fqn.split('.').pop() ?? '';
        const matches = simple ? (classIdx.get(simple) ?? []) : [];
        if (matches.length === 1) {
          addBindEdge(graph, 'BIND_STRUTS_XML', fileNodeId, matches[0], 0.6, 'struts:class');
          edges++;
        }
      }
      continue;
    }

    if (filePath.endsWith('.xml') && filePath.toLowerCase().includes('dubbo')) {
      const ifaces = parseXmlAttrFqns(content, 'interface');
      for (const ref of ifaces) {
        const nodeId = addCodeElement(graph, filePath, `dubbo:interface:${ref.fqn}`, ref.line, ref.line, ref.fqn, ['wiring', 'dubbo']);
        addBindEdge(graph, 'BIND_DUBBO_XML', fileNodeId, nodeId, 1.0, 'dubbo');
        items++;
        edges++;
      }
      continue;
    }

    if (filePath.endsWith('.xml') && filePath.toLowerCase().includes('motan')) {
      const ifaces = parseXmlAttrFqns(content, 'interface');
      for (const ref of ifaces) {
        const nodeId = addCodeElement(graph, filePath, `motan:interface:${ref.fqn}`, ref.line, ref.line, ref.fqn, ['wiring', 'motan']);
        addBindEdge(graph, 'BIND_MOTAN_XML', fileNodeId, nodeId, 1.0, 'motan');
        items++;
        edges++;
      }
      continue;
    }

    if (filePath.endsWith('.thrift')) {
      const services = parseThriftServices(content);
      for (const svc of services) {
        const nodeId = addCodeElement(
          graph,
          filePath,
          `thrift:service:${svc.service}`,
          svc.line,
          svc.line,
          svc.service,
          ['wiring', 'thrift', 'service'],
        );
        addBindEdge(graph, 'BIND_THRIFT_IDL', fileNodeId, nodeId, 1.0, 'thrift');
        items++;
        edges++;
      }

      const rpcs = parseThriftRpcs(content);
      for (const rpc of rpcs) {
        const full = rpc.service ? `${rpc.service}.${rpc.rpc}` : rpc.rpc;
        const nodeId = addCodeElement(
          graph,
          filePath,
          `thrift:rpc:${full}`,
          rpc.line,
          rpc.line,
          `${rpc.returnType} ${full}`,
          ['wiring', 'thrift', 'rpc'],
        );
        addBindEdge(graph, 'BIND_THRIFT_IDL', fileNodeId, nodeId, 1.0, 'thrift');
        items++;
        edges++;
      }
      continue;
    }

    if (filePath.endsWith('.jsp') || filePath.endsWith('.jspx')) {
      const nodeId = addCodeElement(
        graph,
        filePath,
        `jsp:${filePath}`,
        1,
        Math.max(1, content.split(/\r?\n/).length),
        filePath,
        ['wiring', 'jsp'],
      );
      addBindEdge(graph, 'BIND_JSP', fileNodeId, nodeId, 1.0, 'jsp');
      items++;
      edges++;
      continue;
    }

    if (filePath.endsWith('faces-config.xml')) {
      const beans = parseFacesManagedBeans(content);
      for (const b of beans) {
        const nodeId = addCodeElement(
          graph,
          filePath,
          `jsf:managed-bean:${b.name}`,
          b.line,
          b.line,
          b.cls,
          ['wiring', 'jsf', 'managed-bean'],
        );
        addBindEdge(graph, 'BIND_JSF', fileNodeId, nodeId, 1.0, 'jsf');
        items++;
        edges++;

        const simple = b.cls.split('.').pop() ?? '';
        const matches = simple ? (classIdx.get(simple) ?? []) : [];
        if (matches.length === 1) {
          addBindEdge(graph, 'BIND_JSF', fileNodeId, matches[0], 0.5, 'jsf:class');
          edges++;
        }
      }
      continue;
    }

    if (filePath.endsWith('.xhtml')) {
      const nodeId = addCodeElement(
        graph,
        filePath,
        `jsf:xhtml:${filePath}`,
        1,
        Math.max(1, content.split(/\r?\n/).length),
        filePath,
        ['wiring', 'jsf', 'xhtml'],
      );
      addBindEdge(graph, 'BIND_JSF', fileNodeId, nodeId, 1.0, 'jsf');
      items++;
      edges++;
      continue;
    }

    if (filePath.endsWith('.xml') && filePath.toLowerCase().includes('cxf')) {
      const refs = [
        ...parseXmlAttrFqns(content, 'implementor'),
        ...parseXmlAttrFqns(content, 'serviceClass'),
        ...parseXmlAttrFqns(content, 'class'),
      ];
      for (const ref of refs) {
        const nodeId = addCodeElement(graph, filePath, `cxf:class:${ref.fqn}`, ref.line, ref.line, ref.fqn, ['wiring', 'cxf']);
        addBindEdge(graph, 'BIND_CXF_XML', fileNodeId, nodeId, 1.0, 'cxf');
        items++;
        edges++;

        const simple = ref.fqn.split('.').pop() ?? '';
        const matches = simple ? (classIdx.get(simple) ?? []) : [];
        if (matches.length === 1) {
          addBindEdge(graph, 'BIND_CXF_XML', fileNodeId, matches[0], 0.6, 'cxf:class');
          edges++;
        }
      }
      continue;
    }

    if (filePath.endsWith('.xml') && (filePath.toLowerCase().includes('mybatis') || filePath.toLowerCase().includes('mapper'))) {
      const { ns, line } = parseMyBatisNamespace(content);
      if (ns) {
        const nsNodeId = addCodeElement(graph, filePath, `mybatis:namespace:${ns}`, line, line, ns, ['wiring', 'mybatis']);
        addBindEdge(graph, 'BIND_MYBATIS_XML', fileNodeId, nsNodeId, 1.0, 'mybatis');
        items++;
        edges++;
      }
      const stmts = parseMyBatisStatementIds(content);
      for (const stmt of stmts) {
        const full = ns ? `${ns}.${stmt.id}` : stmt.id;
        const stmtNodeId = addCodeElement(graph, filePath, `mybatis:${stmt.kind}:${full}`, stmt.line, stmt.line, full, ['wiring', 'mybatis', stmt.kind]);
        addBindEdge(graph, 'BIND_MYBATIS_XML', fileNodeId, stmtNodeId, 1.0, 'mybatis');
        items++;
        edges++;
      }
      continue;
    }
  }

  return { files: files.length, items, edges };
};
