import type { CSSProperties } from 'react';
import type { WorkflowEdge, WorkflowNode } from '../../../shared/types';
import { getNodeType } from '../../../shared/catalog';
import { IconForName } from './icons';

interface MiniFlowProps {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

interface Point {
  node: WorkflowNode;
  x: number;
  y: number;
}

const Y_FOR_COUNT: Record<number, number[]> = {
  1: [50],
  2: [57, 43],
  3: [58, 42, 55],
  4: [56, 41, 59, 46],
};

function findPrimaryPath(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowNode[] {
  if (nodes.length === 0) return [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, WorkflowEdge[]>();
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target) || edge.source === edge.target) continue;
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge);
    outgoing.set(edge.source, list);
  }

  const start = nodes.find((node) => getNodeType(node.type)?.trigger) ?? nodes[0];
  let best: WorkflowNode[] = [];
  let bestScore = -1;
  let explored = 0;

  const pathScore = (path: WorkflowNode[]) => {
    const aiCount = path.filter((node) => getNodeType(node.type)?.category === 'ai').length;
    return path.length * 10 + aiCount * 2;
  };

  const visit = (id: string, path: WorkflowNode[], seen: Set<string>) => {
    if (explored > 96) return;
    const nextEdges = outgoing.get(id) ?? [];
    const openEdges = nextEdges.filter((edge) => !seen.has(edge.target));
    if (openEdges.length === 0) {
      explored += 1;
      const score = pathScore(path);
      if (score > bestScore) {
        best = path;
        bestScore = score;
      }
      return;
    }
    for (const edge of openEdges) {
      const target = byId.get(edge.target);
      if (!target) continue;
      const nextSeen = new Set(seen);
      nextSeen.add(target.id);
      visit(target.id, [...path, target], nextSeen);
    }
  };

  visit(start.id, [start], new Set([start.id]));

  if (best.length === 0) return nodes.slice(0, 4);
  if (best.length <= 4) return best;
  // Keep the story clear on small previews: start, two middle beats, end.
  const last = best.length - 1;
  const indexes = [0, Math.round(last / 3), Math.round((last * 2) / 3), last];
  const sampled: WorkflowNode[] = [];
  for (const index of indexes) {
    const node = best[index];
    if (node && !sampled.some((item) => item.id === node.id)) sampled.push(node);
  }
  return sampled;
}

export function MiniFlow({ nodes, edges, size = 'md', className = '' }: MiniFlowProps) {
  const flowNodes = nodes.filter((node) => node.type !== 'core.note');
  const path = findPrimaryPath(flowNodes, edges);
  if (path.length === 0) {
    return (
      <div className={`mini-flow mini-flow--empty ${className}`.trim()} role="img" aria-label="Empty workflow">
        <span className="mini-empty-pill">No steps yet</span>
      </div>
    );
  }

  const count = path.length;
  // Pin the first and last pills to the inside edges so cards never clip them.
  const xs =
    count === 1
      ? [50]
      : count === 2
        ? [3.5, 96.5]
        : path.map((_, index) => {
            if (index === 0) return 3.5;
            if (index === count - 1) return 96.5;
            return 10 + (index * 80) / (count - 1);
          });
  const ys = Y_FOR_COUNT[count] ?? Y_FOR_COUNT[4];
  const points: Point[] = path.map((node, index) => ({ node, x: xs[index], y: ys[index] }));

  const segments = points.slice(0, -1).map((from, index) => {
    const to = points[index + 1];
    const mid = (from.x + to.x) / 2;
    return {
      key: `${from.node.id}-${to.node.id}`,
      d: `M ${from.x} ${from.y} C ${mid} ${from.y}, ${mid} ${to.y}, ${to.x} ${to.y}`,
    };
  });

  return (
    <div
      className={`mini-flow mini-flow--${size} ${className}`.trim()}
      role="img"
      aria-label={`Workflow preview with ${flowNodes.length} step${flowNodes.length === 1 ? '' : 's'}: ${path
        .map((node) => node.name)
        .join(' to ')}`}
    >
      <svg className="mini-flow-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {segments.map((segment, index) => (
          <path
            key={segment.key}
            d={segment.d}
            pathLength={1}
            className={index === 0 ? 'mini-flow-line mini-flow-line--strong' : 'mini-flow-line'}
          />
        ))}
      </svg>

      {points.map(({ node, x, y }, index) => {
        const def = getNodeType(node.type);
        const accent = def?.accent ?? 'ink';
        return (
          <div
            key={node.id}
            className={`mini-node mini-accent-${accent}`}
            style={{ left: `${x}%`, top: `${y}%` } as CSSProperties}
            data-first={index === 0 && count > 1 ? 'true' : undefined}
            data-last={index === count - 1 && count > 1 ? 'true' : undefined}
          >
            <span className="mini-node-icon">
              <IconForName name={def?.icon ?? 'Boxes'} size={12} strokeWidth={2.3} />
            </span>
            <span className="mini-node-label">{node.name}</span>
          </div>
        );
      })}
    </div>
  );
}
