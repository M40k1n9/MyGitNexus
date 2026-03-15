import { KnowledgeGraph, GraphNode, GraphRelationship } from '../../graph/types.js';
import { generateId } from '../../../lib/utils.js';

type JavaFrameworkWiringEdgeType =
  | 'BIND_MYBATIS_ANNOTATION'
  | 'BIND_SPRING_ANNOTATION'
  | 'BIND_JAXRS_ANNOTATION'
  | 'BIND_JAXWS_ANNOTATION'
  | 'BIND_JDK_HTTPSERVER'
  | 'BIND_NETTY'
  | 'BIND_JFINAL'
  | 'BIND_JBOOT'
  | 'BIND_SOLON';

const addCodeElement = (
  graph: KnowledgeGraph,
  filePath: string,
  name: string,
  startLine: number,
  endLine: number,
  description: string,
  tags: string[],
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
  type: JavaFrameworkWiringEdgeType,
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

const extractDoubleQuotedStrings = (s: string): string[] => {
  const out: string[] = [];
  const re = /"([^"\\]|\\.)*"/g;
  for (const m of s.matchAll(re)) {
    const raw = String(m[0]);
    out.push(raw.slice(1, -1));
  }
  return out;
};

const joinRoutePath = (prefix: string | null, route: string | null): string | null => {
  const a = (prefix ?? '').trim();
  const b = (route ?? '').trim();
  const combined = `${a}${b}`.replace(/\/+/g, '/');
  if (!combined) return null;
  return combined.startsWith('/') ? combined : `/${combined}`;
};

const extractMyBatisPlaceholders = (sql: string): Array<{ raw: string; name: string; kind: 'safe' | 'unsafe' }> => {
  const out: Array<{ raw: string; name: string; kind: 'safe' | 'unsafe' }> = [];
  const re = /(?:#|\$)\{([^}]+)\}/g;
  for (const m of sql.matchAll(re)) {
    const raw = String(m[0]);
    const name = String(m[1] ?? '').trim();
    const kind = raw.startsWith('#{') ? 'safe' : 'unsafe';
    out.push({ raw, name, kind });
  }
  return out;
};

export interface JavaFrameworkWiringStats {
  files: number;
  items: number;
  edges: number;
}

export const processJavaFrameworkWiring = (
  graph: KnowledgeGraph,
  javaFiles: Array<{ path: string; content: string }>,
): JavaFrameworkWiringStats => {
  let items = 0;
  let edges = 0;

  for (const file of javaFiles) {
    const filePath = file.path;
    const content = file.content;
    const fileNodeId = generateId('File', filePath);

    const lines = content.split(/\r?\n/);

    {
      const hasSpringHints = content.includes('org.springframework.web.bind.annotation')
        || content.includes('@RestController')
        || content.includes('@Controller')
        || content.includes('@RequestMapping')
        || content.includes('@GetMapping')
        || content.includes('@PostMapping')
        || content.includes('@PutMapping')
        || content.includes('@DeleteMapping');

      if (hasSpringHints) {
        let isController = false;
        let pendingClassPrefix: string | null = null;
        let classPrefix: string | null = null;

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];

          if (line.includes('@RestController') || line.includes('@Controller')) {
            isController = true;
            continue;
          }

          if (line.includes('@RequestMapping')) {
            const block: string[] = [line];
            let j = i;
            while (j + 1 < lines.length && !block.join('\n').includes(')')) {
              j++;
              block.push(lines[j]);
            }
            i = j;

            const strings = extractDoubleQuotedStrings(block.join('\n'));
            const firstPath = strings[0] ? String(strings[0]).trim() : null;
            const httpMethod = block.join('\n').includes('RequestMethod.POST') ? 'POST'
              : block.join('\n').includes('RequestMethod.PUT') ? 'PUT'
                : block.join('\n').includes('RequestMethod.DELETE') ? 'DELETE'
                  : block.join('\n').includes('RequestMethod.GET') ? 'GET'
                    : 'ANY';

            if (block.join('\n').includes('class ') || block.join('\n').includes('interface ')) {
              classPrefix = firstPath;
            } else {
              pendingClassPrefix = firstPath;
              if (isController) {
                const fullPath = joinRoutePath(classPrefix, firstPath);
                const nodeId = addCodeElement(
                  graph,
                  filePath,
                  `spring:route:${httpMethod}:${fullPath ?? ''}`,
                  i + 1,
                  i + 1,
                  `${httpMethod} ${fullPath ?? ''}`,
                  ['wiring', 'spring', 'SpringControllerArg'],
                );
                addBindEdge(graph, 'BIND_SPRING_ANNOTATION', fileNodeId, nodeId, 1.0, 'spring:annotation');
                items++;
                edges++;
              }
            }
            continue;
          }

          if (pendingClassPrefix && /\b(class|interface)\b/.test(line)) {
            classPrefix = pendingClassPrefix;
            pendingClassPrefix = null;
            continue;
          }

          const mapping = line.match(/^\s*@(GetMapping|PostMapping|PutMapping|DeleteMapping)\b/);
          if (mapping) {
            const kind = mapping[1];
            const httpMethod = kind === 'GetMapping' ? 'GET'
              : kind === 'PostMapping' ? 'POST'
                : kind === 'PutMapping' ? 'PUT'
                  : 'DELETE';
            const block: string[] = [line];
            let j = i;
            while (j + 1 < lines.length && !block.join('\n').includes(')')) {
              j++;
              block.push(lines[j]);
            }
            i = j;
            const strings = extractDoubleQuotedStrings(block.join('\n'));
            const routePath = strings[0] ? String(strings[0]).trim() : null;
            if (isController) {
              const fullPath = joinRoutePath(classPrefix, routePath);
              const nodeId = addCodeElement(
                graph,
                filePath,
                `spring:route:${httpMethod}:${fullPath ?? ''}`,
                i + 1,
                i + 1,
                `${httpMethod} ${fullPath ?? ''}`,
                ['wiring', 'spring', 'SpringControllerArg'],
              );
              addBindEdge(graph, 'BIND_SPRING_ANNOTATION', fileNodeId, nodeId, 1.0, 'spring:annotation');
              items++;
              edges++;
            }
            continue;
          }
        }
      }
    }

    {
      const hasJaxrsHints = content.includes('jakarta.ws.rs')
        || content.includes('javax.ws.rs')
        || content.includes('@Path')
        || content.includes('@GET')
        || content.includes('@POST')
        || content.includes('@PUT')
        || content.includes('@DELETE');

      if (hasJaxrsHints) {
        let classPath: string | null = null;
        let pendingPath: string | null = null;
        let pendingHttp: string | null = null;

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];

          if (line.includes('@Path')) {
            const block: string[] = [line];
            let j = i;
            while (j + 1 < lines.length && !block.join('\n').includes(')')) {
              j++;
              block.push(lines[j]);
            }
            i = j;
            const strings = extractDoubleQuotedStrings(block.join('\n'));
            pendingPath = strings[0] ? String(strings[0]).trim() : null;
            continue;
          }

          const http = line.match(/^\s*@(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/);
          if (http) {
            pendingHttp = http[1];
            continue;
          }

          if (pendingPath && classPath === null && /\bclass\b/.test(line)) {
            classPath = pendingPath;
            pendingPath = null;
            continue;
          }

          if (pendingHttp && line.includes('(')) {
            const fullPath = joinRoutePath(classPath, pendingPath);
            const nodeId = addCodeElement(
              graph,
              filePath,
              `jaxrs:route:${pendingHttp}:${fullPath ?? ''}`,
              i + 1,
              i + 1,
              `${pendingHttp} ${fullPath ?? ''}`,
              ['wiring', 'jaxrs', 'JaxrsArg'],
            );
            addBindEdge(graph, 'BIND_JAXRS_ANNOTATION', fileNodeId, nodeId, 1.0, 'jaxrs:annotation');
            items++;
            edges++;
            pendingHttp = null;
            pendingPath = null;
            continue;
          }
        }
      }
    }

    {
      const hasJaxwsHints = content.includes('jakarta.jws')
        || content.includes('javax.jws')
        || content.includes('@WebService')
        || content.includes('@WebMethod');

      if (hasJaxwsHints) {
        let isService = false;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line.includes('@WebService')) {
            isService = true;
            const nodeId = addCodeElement(
              graph,
              filePath,
              `jaxws:service:${filePath}`,
              i + 1,
              i + 1,
              filePath,
              ['wiring', 'jaxws', 'JaxwsArg'],
            );
            addBindEdge(graph, 'BIND_JAXWS_ANNOTATION', fileNodeId, nodeId, 1.0, 'jaxws:annotation');
            items++;
            edges++;
            continue;
          }

          if (isService && line.includes('@WebMethod')) {
            const block: string[] = [line];
            let j = i;
            while (j + 1 < lines.length && block.length < 5) {
              j++;
              block.push(lines[j]);
              if (lines[j].includes('(')) break;
            }
            i = j;
            const sig = block.join(' ');
            const name = sig.match(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/)?.[1] ?? 'webMethod';
            const nodeId = addCodeElement(
              graph,
              filePath,
              `jaxws:operation:${name}:${i + 1}`,
              i + 1,
              i + 1,
              name,
              ['wiring', 'jaxws', 'JaxwsArg'],
            );
            addBindEdge(graph, 'BIND_JAXWS_ANNOTATION', fileNodeId, nodeId, 1.0, 'jaxws:annotation');
            items++;
            edges++;
            continue;
          }
        }
      }
    }

    {
      const hasHttpServerHints = content.includes('HttpServer')
        || content.includes('HttpExchange')
        || content.includes('createContext(');

      if (hasHttpServerHints) {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const ctx = line.match(/\bcreateContext\s*\(\s*\"([^\"]+)\"/);
          if (ctx) {
            const routePath = String(ctx[1]).trim();
            const nodeId = addCodeElement(
              graph,
              filePath,
              `httpserver:context:${routePath}`,
              i + 1,
              i + 1,
              routePath,
              ['wiring', 'httpserver', 'HttpHandlerArg'],
            );
            addBindEdge(graph, 'BIND_JDK_HTTPSERVER', fileNodeId, nodeId, 1.0, 'httpserver:createContext');
            items++;
            edges++;
          }
        }
      }
    }

    {
      const hasNettyHints = content.includes('io.netty')
        || content.includes('ChannelPipeline')
        || content.includes('.addLast(');

      if (hasNettyHints) {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (!line.includes('addLast')) continue;
          const handler = line.match(/\bnew\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/)?.[1] ?? null;
          const name = handler ? `netty:handler:${handler}` : 'netty:handler:unknown';
          const nodeId = addCodeElement(
            graph,
            filePath,
            name,
            i + 1,
            i + 1,
            handler ?? line.trim(),
            ['wiring', 'netty', 'NettyHandlerArg'],
          );
          addBindEdge(graph, 'BIND_NETTY', fileNodeId, nodeId, 1.0, 'netty:addLast');
          items++;
          edges++;
        }
      }
    }

    {
      const hasJFinalHints = content.includes('com.jfinal.core.Controller')
        || /\bextends\s+Controller\b/.test(content)
        || /\bextends\s+BaseController\b/.test(content);

      if (hasJFinalHints) {
        const className = content.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\b/)?.[1] ?? 'Controller';
        const nodeId = addCodeElement(
          graph,
          filePath,
          `jfinal:controller:${className}`,
          1,
          Math.max(1, lines.length),
          className,
          ['wiring', 'jfinal', 'JfinalControllerArg'],
        );
        addBindEdge(graph, 'BIND_JFINAL', fileNodeId, nodeId, 1.0, 'jfinal:controller');
        items++;
        edges++;
      }
    }

    {
      const hasJBootHints = content.includes('io.jboot.web.controller.JbootController')
        || content.includes('io.jboot.web.controller.annotation.RequestMapping');

      if (hasJBootHints) {
        const className = content.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\b/)?.[1] ?? 'JbootController';
        const nodeId = addCodeElement(
          graph,
          filePath,
          `jboot:controller:${className}`,
          1,
          Math.max(1, lines.length),
          className,
          ['wiring', 'jboot', 'JbootControllerArg'],
        );
        addBindEdge(graph, 'BIND_JBOOT', fileNodeId, nodeId, 1.0, 'jboot:controller');
        items++;
        edges++;
      }
    }

    {
      const hasSolonHints = content.includes('org.noear.solon.annotation')
        || content.includes('@Mapping')
        || content.includes('@Controller');

      if (hasSolonHints) {
        const className = content.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\b/)?.[1] ?? 'Controller';
        const nodeId = addCodeElement(
          graph,
          filePath,
          `solon:controller:${className}`,
          1,
          Math.max(1, lines.length),
          className,
          ['wiring', 'solon', 'SolonControllerArg'],
        );
        addBindEdge(graph, 'BIND_SOLON', fileNodeId, nodeId, 1.0, 'solon:controller');
        items++;
        edges++;
      }
    }

    if (!content.includes('@Select') && !content.includes('@Insert') && !content.includes('@Update') && !content.includes('@Delete')) {
      continue;
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(/^\s*@(Select|Insert|Update|Delete)\b/);
      if (!m) continue;

      const kind = m[1];
      const block: string[] = [line];
      let j = i;
      while (j + 1 < lines.length && !block.join('\n').includes(')')) {
        j++;
        block.push(lines[j]);
      }
      i = j;

      const sqlParts = extractDoubleQuotedStrings(block.join('\n'));
      if (sqlParts.length === 0) continue;
      const sql = sqlParts.join('\n');

      const stmtNodeId = addCodeElement(
        graph,
        filePath,
        `mybatis:annotation:${kind}:${i + 1}`,
        i + 1,
        i + 1,
        sql,
        ['wiring', 'mybatis', 'annotation', `mybatis:${kind.toLowerCase()}`],
      );
      addBindEdge(graph, 'BIND_MYBATIS_ANNOTATION', fileNodeId, stmtNodeId, 1.0, 'mybatis:annotation');
      items++;
      edges++;

      const placeholders = extractMyBatisPlaceholders(sql);
      for (const p of placeholders) {
        const tag = p.kind === 'safe' ? 'MybatisAnnotationSafeArg' : 'MybatisAnnotationUnsafeArg';
        const nodeId = addCodeElement(
          graph,
          filePath,
          `mybatis:annotation:placeholder:${p.raw}`,
          i + 1,
          i + 1,
          p.name || p.raw,
          ['wiring', 'mybatis', 'annotation', tag],
        );
        addBindEdge(graph, 'BIND_MYBATIS_ANNOTATION', fileNodeId, nodeId, 1.0, 'mybatis:annotation');
        addBindEdge(graph, 'BIND_MYBATIS_ANNOTATION', stmtNodeId, nodeId, 0.9, 'mybatis:placeholder');
        items++;
        edges += 2;
      }
    }
  }

  return { files: javaFiles.length, items, edges };
};
