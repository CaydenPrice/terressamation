import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type Connection,
  type Edge,
  type NodeTypes,
  type OnConnect,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { LayoutTemplate, Maximize2, Minus, Plus, Sparkles, Webhook } from 'lucide-react';
import type { WorkflowEdge, WorkflowNode } from '../../shared/types';
import { getNodeDefFor, getNodeOutputs, getNodeType } from '../../shared/catalog';
import { FlowNode, type RunStatus, type TerressamationFlowNode } from './FlowNode';
import { NodePalette } from './NodePalette';
import {
  NARROW_CANVAS_MAX_WIDTH,
  getTutorialPhoneViewport,
  shouldUseTutorialPhoneView,
  tutorialStartNode,
} from './narrowTutorialView';

const nodeTypes = { terressamation: FlowNode } as unknown as NodeTypes;

interface ChangeSetLike {
  toArray(): Array<{ type: string; id?: string; position?: { x: number; y: number } }>;
}

const ACCENT_HEX: Record<string, string> = {
  coral: '#ff6b45',
  iris: '#6558f5',
  teal: '#0f9d7a',
  amber: '#e39912',
  rose: '#df437b',
  cyan: '#0b8fb0',
  ink: '#181914',
};

export interface CanvasProps {
  workflowId: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  selectedNodeIds: string[];
  selectedEdgeId: string | null;
  runStatusByNode: Record<string, RunStatus>;
  running: boolean;
  /** Called when React Flow selection changes from clicks or a Shift+drag box. */
  onSelectionChange: (nodeIds: string[], edgeIds: string[]) => void;
  onAddNode: (type: string, position?: { x: number; y: number }) => void;
  onOpenTemplates: () => void;
  /** Increment to fit the whole workflow into view (for example after inserting a template). */
  fitSignal: number;
  /** Start tutorial workflows at a readable zoom on phones. */
  tutorialMode?: boolean;
  onConnect: (connection: Connection) => void;
  onApplyPositions: (positions: Record<string, { x: number; y: number }>) => void;
  onBeginDrag: () => void;
  onEndDrag: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function CanvasZoomControls({ onFit }: { onFit: () => void }) {
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  const percent = Math.round(zoom * 100);
  return (
    <div className="canvas-controls" role="group" aria-label="Canvas zoom controls. Pinch or use plus and minus to zoom.">
      <button
        type="button"
        className="canvas-ctl-btn"
        onClick={() => void zoomOut({ duration: 160 })}
        aria-label="Zoom out"
        title="Zoom out (−)"
      >
        <Minus size={15} />
      </button>
      <button
        type="button"
        className="canvas-zoom"
        onClick={() => void zoomTo(1, { duration: 160 })}
        aria-label={`Zoom ${percent} percent. Reset to 100 percent`}
        title="Reset zoom to 100% (0)"
      >
        <span aria-live="polite">{percent}%</span>
      </button>
      <button
        type="button"
        className="canvas-ctl-btn"
        onClick={() => void zoomIn({ duration: 160 })}
        aria-label="Zoom in"
        title="Zoom in (+)"
      >
        <Plus size={15} />
      </button>
      <span className="canvas-ctl-divider" aria-hidden="true" />
      <button
        type="button"
        className="canvas-ctl-btn"
        onClick={onFit}
        aria-label="Fit workflow to screen"
        title="Fit workflow to screen"
      >
        <Maximize2 size={14} />
      </button>
    </div>
  );
}

function CanvasInner({
  workflowId,
  nodes,
  edges,
  selectedNodeIds,
  selectedEdgeId,
  runStatusByNode,
  running,
  onSelectionChange,
  onAddNode,
  onOpenTemplates,
  fitSignal,
  tutorialMode = false,
  onConnect,
  onApplyPositions,
  onBeginDrag,
  onEndDrag,
}: CanvasProps) {
  const { fitView, screenToFlowPosition, zoomIn, zoomOut, zoomTo, setViewport } = useReactFlow();
  const [paletteOpen, setPaletteOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 1600,
  );
  const [dragOver, setDragOver] = useState(false);
  const hasFittedRef = useRef(false);
  const paletteOpenRef = useRef(paletteOpen);
  paletteOpenRef.current = paletteOpen;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const tutorialModeRef = useRef(tutorialMode);
  tutorialModeRef.current = tutorialMode;
  const dragDepthRef = useRef(0);
  const hasNodes = nodes.length > 0;

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  const rfNodes: TerressamationFlowNode[] = useMemo(
    () =>
      nodes.map((node) => ({
        id: node.id,
        type: 'terressamation' as const,
        position: node.position,
        data: { domain: node, runStatus: runStatusByNode[node.id] },
        selected: selectedNodeIds.includes(node.id),
        draggable: true,
        connectable: true,
        deletable: true,
      })),
    [nodes, runStatusByNode, selectedNodeIds],
  );

  const rfEdges: Edge[] = useMemo(
    () =>
      edges.map((edge) => {
        const sourceNode = nodeById.get(edge.source);
        const targetNode = nodeById.get(edge.target);
        const sourceDef = sourceNode ? getNodeDefFor(sourceNode) : undefined;
        const targetDef = targetNode ? getNodeDefFor(targetNode) : undefined;
        const sourceOutputs = sourceNode ? getNodeOutputs(sourceNode, sourceDef) : undefined;
        const sourceHandle = edge.sourceHandle ?? sourceOutputs?.[0]?.id ?? 'main';
        const targetHandle = edge.targetHandle ?? targetDef?.inputs[0]?.id ?? 'main';
        const selected = edge.id === selectedEdgeId;
        const stroke = selected ? '#181914' : edge.sourceHandle === 'error' ? 'var(--danger, #b42318)' : '#514c41';
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          sourceHandle,
          targetHandle,
          type: 'default',
          selected,
          animated: running,
          interactionWidth: 22,
          zIndex: selected ? 6 : 0,
          style: { stroke, strokeWidth: selected ? 2.8 : 1.8 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: stroke,
            width: 15,
            height: 15,
          },
        };
      }),
    [edges, nodeById, running, selectedEdgeId],
  );

  // Fit with pixel padding that leaves room for the floating palette, meta pill,
  // inspector reopen button, minimap, and zoom controls.
  const fitWithChrome = useCallback(
    (duration = 0) =>
      (() => {
        const narrow = typeof window !== 'undefined' && window.innerWidth <= NARROW_CANVAS_MAX_WIDTH;
        if (narrow) {
          return fitView({
            padding: { top: 78, right: 16, bottom: 96, left: 16 },
            maxZoom: 1,
            duration,
          });
        }
        return fitView({
          padding: {
            top: 104,
            right: 28,
            bottom: 96,
            left: paletteOpenRef.current ? 332 : 32,
          },
          maxZoom: 1,
          duration,
        });
      })(),
    [fitView],
  );

  // On phones, open tutorials on the first note at a readable zoom.
  // Manual fit, template inserts, and desktop still use the full-workflow fit.
  const startViewWithChrome = useCallback(
    (duration = 0) => {
      const useTutorialView =
        typeof window !== 'undefined' && shouldUseTutorialPhoneView(window.innerWidth, tutorialModeRef.current);
      if (!useTutorialView) return fitWithChrome(duration);
      const start = tutorialStartNode(nodesRef.current);
      if (!start) return fitWithChrome(duration);
      return setViewport(getTutorialPhoneViewport(start.position), { duration });
    },
    [fitWithChrome, setViewport],
  );

  // Zoom with +, −, and 0 when not typing in a field.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        void zoomIn({ duration: 160 });
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        void zoomOut({ duration: 160 });
      } else if (event.key === '0') {
        event.preventDefault();
        void zoomTo(1, { duration: 160 });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomIn, zoomOut, zoomTo]);

  useEffect(() => {
    if (!hasNodes) {
      hasFittedRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void Promise.resolve(startViewWithChrome(380)).finally(() => {
        hasFittedRef.current = true;
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [workflowId, hasNodes, startViewWithChrome]);

  // Re-fit when the palette opens or closes so nodes never hide behind it.
  useEffect(() => {
    if (!hasFittedRef.current || !hasNodes) return;
    const timer = window.setTimeout(() => {
      void fitWithChrome(260);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [paletteOpen, hasNodes, fitWithChrome]);

  // Fit the flow after an explicit request, such as inserting a template.
  useEffect(() => {
    if (!fitSignal || !hasNodes) return;
    const timer = window.setTimeout(() => {
      void fitWithChrome(320);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fitSignal, hasNodes, fitWithChrome]);

  const handleNodesChange = useCallback(
    (changes: ChangeSetLike) => {
      const positions: Record<string, { x: number; y: number }> = {};
      let hasPositions = false;
      for (const change of changes.toArray()) {
        if (change.type === 'position' && change.id && change.position) {
          positions[change.id] = change.position;
          hasPositions = true;
        }
      }
      if (hasPositions) onApplyPositions(positions);
    },
    [onApplyPositions],
  );

  const handleConnect: OnConnect = useCallback(
    (connection) => {
      onConnect(connection);
    },
    [onConnect],
  );

  const handleSelectionChange = useCallback(
    ({ nodes: selectedNodes, edges: selectedEdges }: { nodes: TerressamationFlowNode[]; edges: Edge[] }) => {
      const nodeIds = selectedNodes.map((node) => node.id);
      const edgeIds = selectedEdges.map((edge) => edge.id);
      const sameNodes =
        nodeIds.length === selectedNodeIds.length && nodeIds.every((id) => selectedNodeIds.includes(id));
      const nextEdgeId = edgeIds.length > 0 ? edgeIds[edgeIds.length - 1] : null;
      if (sameNodes && nextEdgeId === selectedEdgeId) return;
      onSelectionChange(nodeIds, edgeIds);
    },
    [onSelectionChange, selectedEdgeId, selectedNodeIds],
  );

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types);
    if (!types.includes('application/terressamation-node')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!dragOver) setDragOver(true);
  };

  const handleDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types);
    if (!types.includes('application/terressamation-node')) return;
    event.preventDefault();
    dragDepthRef.current += 1;
  };

  const handleDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types);
    if (!types.includes('application/terressamation-node')) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  };

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const type = event.dataTransfer.getData('application/terressamation-node') || event.dataTransfer.getData('text/plain');
    dragDepthRef.current = 0;
    setDragOver(false);
    if (!type || !getNodeType(type)) return;
    event.preventDefault();
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    onAddNode(type, { x: Math.round(point.x - 126), y: Math.round(point.y - 36) });
  };

  const handleTogglePalette = useCallback(() => setPaletteOpen((open) => !open), []);

  const handlePaletteAdd = useCallback(
    (type: string) => {
      if (typeof window !== 'undefined' && window.innerWidth < 1400) setPaletteOpen(false);
      onAddNode(type);
      window.setTimeout(() => {
        void fitWithChrome(280);
      }, 180);
    },
    [fitWithChrome, onAddNode],
  );

  return (
    <div
      className={`canvas-shell ${dragOver ? 'is-drag-over' : ''} ${running ? 'is-running' : ''}`}
      onDragOver={handleDragOver}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-testid="workflow-canvas"
    >
      <ReactFlow<TerressamationFlowNode, Edge>
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onSelectionChange={handleSelectionChange}
        onPaneClick={() => {
          if (selectedNodeIds.length > 0 || selectedEdgeId) onSelectionChange([], []);
        }}
        onConnect={handleConnect}
        onNodeDragStart={onBeginDrag}
        onNodeDragStop={(_event, node, draggedNodes) => {
          const positions: Record<string, { x: number; y: number }> = {};
          for (const dragged of draggedNodes?.length ? draggedNodes : [node]) {
            positions[dragged.id] = dragged.position;
          }
          onApplyPositions(positions);
          onEndDrag();
        }}
        minZoom={0.15}
        maxZoom={2}
        snapToGrid
        snapGrid={[8, 8]}
        defaultEdgeOptions={{ type: 'default' }}
        connectionLineStyle={{ stroke: '#181914', strokeWidth: 2, strokeDasharray: '6 6' }}
        connectionRadius={
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(pointer: coarse)').matches
            ? 40
            : 28
        }
        deleteKeyCode={null}
        multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        selectionKeyCode="Shift"
        panOnScroll={false}
        zoomOnScroll
        zoomOnPinch
        zoomOnDoubleClick={false}
        preventScrolling
        proOptions={{ hideAttribution: true }}
        aria-label="Workflow canvas"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.45} color="#cfc4b0" />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          ariaLabel="Workflow overview map"
          nodeColor={(node) => {
            const domain = (node.data as { domain?: WorkflowNode } | undefined)?.domain;
            const def = domain ? getNodeDefFor(domain) : undefined;
            return ACCENT_HEX[def?.accent ?? 'ink'] ?? ACCENT_HEX.ink;
          }}
          nodeStrokeColor="transparent"
          nodeBorderRadius={5}
          nodeClassName="canvas-minimap-node"
          maskColor="rgba(242, 237, 227, 0.76)"
          maskStrokeColor="rgba(24, 25, 20, 0.12)"
          maskStrokeWidth={1}
          className="canvas-minimap"
        />
      </ReactFlow>

      <NodePalette
        open={paletteOpen}
        onToggle={handleTogglePalette}
        onAddNode={handlePaletteAdd}
        onOpenTemplates={onOpenTemplates}
      />

      {!paletteOpen && (
        <button
          type="button"
          className="tpl-open-btn"
          onClick={onOpenTemplates}
          aria-label="Browse workflow templates"
          title="Browse workflow templates"
        >
          <LayoutTemplate size={15} aria-hidden="true" />
          <span>Templates</span>
        </button>
      )}

      <div className="canvas-meta" aria-live="polite">
        {running && (
          <span className="canvas-running">
            <span className="spinner spinner-sm" aria-hidden="true" />
            Running workflow
          </span>
        )}
        <span className="canvas-meta-count">
          {nodes.length} node{nodes.length === 1 ? '' : 's'}
        </span>
        <span className="canvas-meta-sep" aria-hidden="true" />
        <span className="canvas-meta-count">
          {edges.length} link{edges.length === 1 ? '' : 's'}
        </span>
        {selectedNodeIds.length > 1 && (
          <>
            <span className="canvas-meta-sep" aria-hidden="true" />
            <span className="canvas-meta-count canvas-meta-selected">{selectedNodeIds.length} selected</span>
          </>
        )}
      </div>

      {nodes.length === 0 && (
        <div className="canvas-empty">
          <div className="canvas-empty-card">
            <span className="canvas-empty-icon" aria-hidden="true">
              <Sparkles size={20} />
            </span>
            <p className="canvas-empty-kicker">Blank canvas</p>
            <h2>Start with a step</h2>
            <p className="canvas-empty-text">
              Pick a trigger, or tap a node in the library to add it. Then join the dots to link the steps.
            </p>
            <div className="canvas-empty-actions">
              <button type="button" className="canvas-empty-btn is-primary" onClick={() => onAddNode('trigger.manual')}>
                <Plus size={15} />
                Manual Trigger
              </button>
              <button type="button" className="canvas-empty-btn" onClick={() => onAddNode('trigger.webhook')}>
                <Webhook size={15} />
                Webhook
              </button>
              <button type="button" className="canvas-empty-btn" onClick={() => onAddNode('ai.agent')}>
                <Sparkles size={15} />
                AI Agent
              </button>
              <button type="button" className="canvas-empty-btn" onClick={onOpenTemplates}>
                <LayoutTemplate size={15} />
                Templates
              </button>
            </div>
          </div>
        </div>
      )}

      <CanvasZoomControls onFit={() => void fitWithChrome(320)} />

      <div className="canvas-hint" aria-hidden="true">
        Drag to pan <span>·</span> Scroll or pinch to zoom <span>·</span> Shift-drag to select{' '}
        <span>·</span> <kbd>N</kbd> nodes
      </div>
    </div>
  );
}

/** Canvas wrapper with its own React Flow provider. */
export function Canvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}
