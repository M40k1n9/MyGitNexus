import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Share2 } from 'lucide-react';
import { useAppState } from '../hooks/useAppState';

type NeighborhoodNode = {
  id: string;
  label: string;
  properties?: {
    name?: string;
    filePath?: string;
    startLine?: number;
    endLine?: number;
    tags?: string[];
  } & Record<string, unknown>;
  tags?: string[];
  name?: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
};

type NeighborhoodRelationship = {
  id?: string;
  sourceId: string;
  targetId: string;
  type: string;
  hop?: number;
};

type NeighborhoodResponse = {
  nodes: NeighborhoodNode[];
  relationships: NeighborhoodRelationship[];
  nodeHops?: Record<string, number>;
  meta?: Record<string, unknown>;
};

const getNodeName = (n: NeighborhoodNode | undefined): string => {
  if (!n) return 'Unknown';
  return (
    n.properties?.name ??
    n.name ??
    n.properties?.filePath ??
    n.filePath ??
    n.id
  );
};

const getNodeFilePath = (n: NeighborhoodNode | undefined): string | undefined => {
  return n?.properties?.filePath ?? n?.filePath;
};

const getNodeStartLine = (n: NeighborhoodNode | undefined): number | undefined => {
  const v = n?.properties?.startLine ?? n?.startLine;
  return typeof v === 'number' ? v : undefined;
};

const getNodeEndLine = (n: NeighborhoodNode | undefined): number | undefined => {
  const v = n?.properties?.endLine ?? n?.endLine;
  return typeof v === 'number' ? v : undefined;
};

const getNodeTags = (n: NeighborhoodNode | undefined): string[] => {
  const tags = (n?.properties as any)?.tags ?? n?.tags;
  return Array.isArray(tags) ? tags.filter((t) => typeof t === 'string' && t.trim().length > 0) : [];
};

export const DataflowPanel = () => {
  const {
    selectedNode,
    addCodeReference,
    serverBaseUrl,
    availableRepos,
    projectName,
  } = useAppState();

  const [k] = useState(2);
  const [data, setData] = useState<NeighborhoodResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [coverage, setCoverage] = useState<Record<string, unknown> | null>(null);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [isCoverageLoading, setIsCoverageLoading] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);

  const repoParam = useMemo(() => {
    if (!projectName) return null;
    const match = availableRepos.find(r => r.name === projectName);
    return match?.name ?? null;
  }, [availableRepos, projectName]);

  useEffect(() => {
    if (!serverBaseUrl || !selectedNode) {
      setData(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    const ctrl = new AbortController();
    const url = new URL(`${serverBaseUrl}/dataflow/neighborhood`);
    url.searchParams.set('nodeId', selectedNode.id);
    url.searchParams.set('k', String(k));
    url.searchParams.set('direction', 'both');
    url.searchParams.set('maxNodes', '250');
    url.searchParams.set('maxEdges', '500');
    if (repoParam) url.searchParams.set('repo', repoParam);

    setIsLoading(true);
    setError(null);

    fetch(url.toString(), { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `Server returned ${res.status}`);
        }
        return res.json() as Promise<NeighborhoodResponse>;
      })
      .then((json) => {
        setData(json);
        setIsLoading(false);
      })
      .catch((e) => {
        if (e?.name === 'AbortError') return;
        setError(e instanceof Error ? e.message : String(e));
        setIsLoading(false);
      });

    return () => ctrl.abort();
  }, [serverBaseUrl, selectedNode, k, repoParam]);

  useEffect(() => {
    if (!serverBaseUrl || !showCoverage) return;
    const ctrl = new AbortController();
    const url = new URL(`${serverBaseUrl}/coverage`);
    if (repoParam) url.searchParams.set('repo', repoParam);
    setIsCoverageLoading(true);
    setCoverageError(null);
    fetch(url.toString(), { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `Server returned ${res.status}`);
        }
        return res.json() as Promise<Record<string, unknown>>;
      })
      .then((json) => {
        setCoverage(json);
        setIsCoverageLoading(false);
      })
      .catch((e) => {
        if (e?.name === 'AbortError') return;
        setCoverageError(e instanceof Error ? e.message : String(e));
        setIsCoverageLoading(false);
      });
    return () => ctrl.abort();
  }, [serverBaseUrl, showCoverage, repoParam]);

  const nodeById = useMemo(() => {
    const map = new Map<string, NeighborhoodNode>();
    for (const n of data?.nodes ?? []) map.set(n.id, n);
    return map;
  }, [data?.nodes]);

  const grouped = useMemo(() => {
    const groups = new Map<number, NeighborhoodRelationship[]>();
    for (const r of data?.relationships ?? []) {
      const hop = typeof r.hop === 'number' && Number.isFinite(r.hop) ? r.hop : 1;
      const list = groups.get(hop) ?? [];
      list.push(r);
      groups.set(hop, list);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  }, [data?.relationships]);

  const handleNodeClick = (nodeId: string) => {
    const node = nodeById.get(nodeId);
    const filePath = getNodeFilePath(node);
    if (!node || !filePath) return;
    const startLine = getNodeStartLine(node);
    const endLine = getNodeEndLine(node);
    addCodeReference({
      filePath,
      startLine: typeof startLine === 'number' ? Math.max(0, startLine - 1) : undefined,
      endLine: typeof endLine === 'number' ? Math.max(0, endLine - 1) : undefined,
      nodeId: node.id,
      label: node.label,
      name: getNodeName(node),
      source: 'user',
    });
  };

  const renderNodeInline = (nodeId: string) => {
    const node = nodeById.get(nodeId);
    const name = getNodeName(node);
    const filePath = getNodeFilePath(node);
    const tags = getNodeTags(node);
    const isClickable = !!filePath;

    return (
      <span className="inline-flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={() => isClickable && handleNodeClick(nodeId)}
          disabled={!isClickable}
          className={[
            'max-w-[210px] truncate text-left',
            isClickable
              ? 'text-text-primary hover:text-accent underline-offset-2 hover:underline'
              : 'text-text-secondary cursor-default',
          ].join(' ')}
          title={filePath ? `${name} • ${filePath}` : name}
        >
          {name}
        </button>
        {tags.length > 0 && (
          <span className="inline-flex items-center gap-1 flex-wrap">
            {tags.slice(0, 3).map((t) => (
              <span
                key={t}
                className="text-[10px] px-1.5 py-0.5 rounded bg-surface border border-border-subtle text-text-muted"
              >
                {t}
              </span>
            ))}
            {tags.length > 3 && (
              <span className="text-[10px] text-text-muted">+{tags.length - 3}</span>
            )}
          </span>
        )}
      </span>
    );
  };

  if (!serverBaseUrl) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 text-center">
        <div className="w-14 h-14 mb-4 flex items-center justify-center bg-surface rounded-xl">
          <Share2 className="w-7 h-7 text-text-muted" />
        </div>
        <h3 className="text-base font-medium text-text-primary mb-2">Dataflow</h3>
        <p className="text-sm text-text-secondary max-w-xs">
          Connect to the server to fetch hop-based neighborhood edges.
        </p>
      </div>
    );
  }

  if (!selectedNode) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 text-center">
        <div className="w-14 h-14 mb-4 flex items-center justify-center bg-surface rounded-xl">
          <Share2 className="w-7 h-7 text-text-muted" />
        </div>
        <h3 className="text-base font-medium text-text-primary mb-2">Select a node</h3>
        <p className="text-sm text-text-secondary max-w-xs">
          Choose a node in the graph to see incoming/outgoing relationships grouped by hop.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-border-subtle bg-elevated/40">
        <div className="flex items-center gap-2">
          <Share2 className="w-4 h-4 text-violet-300" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-text-primary truncate">
              {selectedNode.properties.name}
            </div>
            <div className="text-[11px] text-text-muted truncate">
              {selectedNode.label} • {selectedNode.id}
            </div>
          </div>
          <div className="text-[11px] px-2 py-1 rounded-full bg-surface border border-border-subtle text-text-muted">
            k={k}
          </div>
          <button
            type="button"
            onClick={() => setShowCoverage(v => !v)}
            className="text-[11px] px-2 py-1 rounded-full bg-surface border border-border-subtle text-text-muted hover:text-text-primary"
          >
            Coverage
          </button>
        </div>
      </div>

      {showCoverage && (
        <div className="px-4 py-3 border-b border-border-subtle bg-surface/60">
          {isCoverageLoading && (
            <div className="text-xs text-text-muted flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Loading coverage...
            </div>
          )}
          {coverageError && !isCoverageLoading && (
            <div className="text-xs text-rose-200 truncate">{coverageError}</div>
          )}
          {coverage && !isCoverageLoading && (
            <pre className="text-[11px] leading-4 text-text-secondary overflow-auto max-h-40 whitespace-pre-wrap">
              {JSON.stringify(coverage, null, 2)}
            </pre>
          )}
        </div>
      )}

      {isLoading && (
        <div className="px-4 py-4 text-sm text-text-muted flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading neighborhood...
        </div>
      )}

      {error && !isLoading && (
        <div className="px-4 py-3 bg-rose-500/10 border-b border-rose-500/30 text-rose-100 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          <span className="truncate">{error}</span>
        </div>
      )}

      {!isLoading && !error && data && data.relationships.length === 0 && (
        <div className="px-4 py-4 text-sm text-text-secondary">
          No dataflow relationships found for this node.
        </div>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {!isLoading && !error && grouped.length > 0 && (
          <div className="p-4 space-y-5">
            {grouped.map(([hop, rels]) => (
              <div key={hop} className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                    Hop {hop}
                  </div>
                  <div className="text-xs text-text-muted">
                    {rels.length} edge{rels.length !== 1 ? 's' : ''}
                  </div>
                </div>
                <div className="bg-surface/40 border border-border-subtle rounded-xl overflow-hidden">
                  <div className="divide-y divide-border-subtle">
                    {rels.map((r, idx) => (
                      <div key={r.id ?? `${hop}-${idx}`} className="px-3 py-2.5 hover:bg-hover transition-colors">
                        <div className="flex items-center gap-2 text-sm min-w-0">
                          <div className="min-w-0 flex-1 flex items-center gap-2">
                            {renderNodeInline(r.sourceId)}
                            <span className="text-text-muted">→</span>
                            {renderNodeInline(r.targetId)}
                          </div>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-accent/10 text-accent border border-accent/20 flex-shrink-0">
                            {r.type}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
