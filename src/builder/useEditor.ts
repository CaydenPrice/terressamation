import { useCallback, useEffect, useRef, useState } from 'react';
import type { Connection } from '@xyflow/react';
import type {
  Execution,
  Workflow,
  WorkflowEdge,
  WorkflowInput,
  WorkflowNode,
} from '../../shared/types';
import {
  createNode,
  defaultConfigFor,
  getNodeOutputs,
  getNodeType,
  newId,
  nextNodeName,
} from '../../shared/catalog';
import { api, errorMessage } from '../lib/api';
import { useAppStore } from '../store/appStore';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error';

interface Snapshot {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface AddNodeOptions {
  position?: { x: number; y: number };
  connectFromId?: string | null;
}

export interface EditorApi {
  workflow: Workflow | null;
  loading: boolean;
  loadError: string | null;
  saveStatus: SaveStatus;
  canUndo: boolean;
  canRedo: boolean;
  reload: () => void;
  flushSave: () => Promise<Workflow | null>;
  patchWorkflow: (patch: Partial<Workflow>) => void;
  setActive: (active: boolean) => Promise<boolean>;
  updateNode: (nodeId: string, patch: Partial<WorkflowNode>) => void;
  addNode: (type: string, options?: AddNodeOptions) => WorkflowNode | null;
  insertNodes: (nodes: WorkflowNode[], edges: WorkflowEdge[]) => { nodes: WorkflowNode[]; edges: WorkflowEdge[] } | null;
  connect: (connection: Connection) => boolean;
  deleteNode: (nodeId: string) => void;
  deleteNodes: (nodeIds: string[]) => number;
  removeEdge: (edgeId: string) => void;
  applyPositions: (positions: Record<string, { x: number; y: number }>) => void;
  beginDrag: () => void;
  endDrag: () => void;
  undo: () => void;
  redo: () => void;
}

const EMPTY_NODES: WorkflowNode[] = [];
const EMPTY_EDGES: WorkflowEdge[] = [];
const HISTORY_LIMIT = 50;
const AUTOSAVE_MS = 700;

function workflowInputFrom(workflow: Workflow): WorkflowInput {
  return {
    name: workflow.name,
    description: workflow.description,
    nodes: workflow.nodes,
    edges: workflow.edges,
    active: workflow.active,
    tags: workflow.tags,
    settings: workflow.settings,
  };
}

function hasPath(edges: WorkflowEdge[], from: string, to: string): boolean {
  if (from === to) return true;
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.source);
    if (list) list.push(edge.target);
    else adjacency.set(edge.source, [edge.target]);
  }
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === to) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    const next = adjacency.get(current);
    if (next) stack.push(...next);
  }
  return false;
}

/** Owns workflow loading, immutable graph edits, undo/redo, and autosave. */
export function useEditor(id: string): EditorApi {
  const [workflow, setWorkflowState] = useState<Workflow | null>(null);
  const workflowRef = useRef<Workflow | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');

  const pastRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const transactionRef = useRef<Snapshot | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const dirtyRef = useRef(false);
  const dirtyVersionRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const savingPromiseRef = useRef<Promise<Workflow | null> | null>(null);
  const performSaveRef = useRef<() => Promise<Workflow | null>>(async () => null);

  const setWorkflow = useCallback((next: Workflow) => {
    workflowRef.current = next;
    setWorkflowState(next);
  }, []);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  }, []);

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const recordHistory = useCallback(
    (snapshot?: Snapshot) => {
      const wf = workflowRef.current;
      if (!wf) return;
      const snap = snapshot ?? { nodes: wf.nodes, edges: wf.edges };
      pastRef.current = [...pastRef.current.slice(-(HISTORY_LIMIT - 1)), snap];
      futureRef.current = [];
      syncHistoryFlags();
    },
    [syncHistoryFlags],
  );

  const scheduleAutosave = useCallback(() => {
    clearSaveTimer();
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void performSaveRef.current();
    }, AUTOSAVE_MS);
  }, [clearSaveTimer]);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    dirtyVersionRef.current += 1;
    setSaveStatus('unsaved');
    scheduleAutosave();
  }, [scheduleAutosave]);

  const performSave = useCallback(async (): Promise<Workflow | null> => {
    clearSaveTimer();
    const wf = workflowRef.current;
    if (!wf) return null;
    if (savingPromiseRef.current) return savingPromiseRef.current;
    if (!dirtyRef.current) return wf;

    const versionAtStart = dirtyVersionRef.current;
    setSaveStatus('saving');

    const promise = (async (): Promise<Workflow | null> => {
      try {
        const saved = await api.saveWorkflow(wf.id, workflowInputFrom(wf));
        useAppStore.getState().upsertWorkflow(saved);

        // Keep any edits made while the request was in flight.
        if (workflowRef.current && workflowRef.current.id === saved.id) {
          const merged: Workflow = {
            ...workflowRef.current,
            createdAt: saved.createdAt,
            updatedAt: saved.updatedAt,
          };
          setWorkflow(merged);
        }

        if (dirtyVersionRef.current === versionAtStart) {
          dirtyRef.current = false;
          setSaveStatus('saved');
        } else {
          setSaveStatus('unsaved');
          scheduleAutosave();
        }
        return saved;
      } catch (err) {
        setSaveStatus('error');
        useAppStore.getState().toast(errorMessage(err), 'error');
        return null;
      } finally {
        savingPromiseRef.current = null;
      }
    })();

    savingPromiseRef.current = promise;
    return promise;
  }, [clearSaveTimer, scheduleAutosave, setWorkflow]);

  performSaveRef.current = performSave;

  const flushSave = useCallback(async (): Promise<Workflow | null> => {
    clearSaveTimer();
    const wf = workflowRef.current;
    if (!wf) return null;
    if (savingPromiseRef.current) await savingPromiseRef.current;
    if (dirtyRef.current) return performSaveRef.current();
    return workflowRef.current;
  }, [clearSaveTimer]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  /* ------------------------------- Loading ------------------------------- */

  useEffect(() => {
    let active = true;
    clearSaveTimer();
    pastRef.current = [];
    futureRef.current = [];
    transactionRef.current = null;
    dirtyRef.current = false;
    setCanUndo(false);
    setCanRedo(false);
    setSaveStatus('saved');
    setLoadError(null);

    if (!id) {
      workflowRef.current = null;
      setWorkflowState(null);
      setLoading(false);
      setLoadError('This workflow has no id.');
      return () => {
        active = false;
      };
    }

    setLoading(true);
    api
      .getWorkflow(id)
      .then((wf) => {
        if (!active) return;
        workflowRef.current = wf;
        setWorkflowState(wf);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        workflowRef.current = null;
        setWorkflowState(null);
        setLoadError(errorMessage(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, reloadKey, clearSaveTimer]);

  // Warn on tab close while edits are not saved. Best-effort save on unmount.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      const wf = workflowRef.current;
      if (wf && dirtyRef.current) {
        void api.saveWorkflow(wf.id, workflowInputFrom(wf)).catch(() => undefined);
      }
    };
  }, []);

  /* ------------------------------ Workflow ------------------------------- */

  const patchWorkflow = useCallback(
    (patch: Partial<Workflow>) => {
      const wf = workflowRef.current;
      if (!wf) return;
      const { id: _ignoredId, createdAt: _ignoredCreatedAt, ...rest } = patch;
      setWorkflow({ ...wf, ...rest });
      markDirty();
    },
    [markDirty, setWorkflow],
  );

  const setActive = useCallback(
    async (active: boolean): Promise<boolean> => {
      const wf = workflowRef.current;
      if (!wf) return false;
      setWorkflow({ ...wf, active });
      markDirty();
      const saved = await flushSave();
      return Boolean(saved);
    },
    [flushSave, markDirty, setWorkflow],
  );

  /* ------------------------------- History ------------------------------- */

  const undo = useCallback(() => {
    const wf = workflowRef.current;
    if (!wf) return;
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push({ nodes: wf.nodes, edges: wf.edges });
    syncHistoryFlags();
    transactionRef.current = null;
    setWorkflow({ ...wf, nodes: previous.nodes, edges: previous.edges });
    markDirty();
  }, [markDirty, setWorkflow, syncHistoryFlags]);

  const redo = useCallback(() => {
    const wf = workflowRef.current;
    if (!wf) return;
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push({ nodes: wf.nodes, edges: wf.edges });
    syncHistoryFlags();
    transactionRef.current = null;
    setWorkflow({ ...wf, nodes: next.nodes, edges: next.edges });
    markDirty();
  }, [markDirty, setWorkflow, syncHistoryFlags]);

  /* -------------------------------- Nodes -------------------------------- */

  const updateNode = useCallback(
    (nodeId: string, patch: Partial<WorkflowNode>) => {
      const wf = workflowRef.current;
      if (!wf) return;
      const index = wf.nodes.findIndex((node) => node.id === nodeId);
      if (index === -1) return;
      const current = wf.nodes[index];
      const next: WorkflowNode = {
        ...current,
        ...patch,
        id: current.id,
        type: current.type,
        config: patch.config ? { ...patch.config } : current.config,
        position: patch.position ? { ...patch.position } : current.position,
      };
      recordHistory();
      const nodes = wf.nodes.slice();
      nodes[index] = next;
      // Turning off the error output removes its branch edges so they cannot act like normal links.
      const wasErrorOutput = current.settings?.onError === 'errorOutput';
      const nowErrorOutput = next.settings?.onError === 'errorOutput';
      const edges =
        wasErrorOutput && !nowErrorOutput
          ? wf.edges.filter((edge) => !(edge.source === nodeId && edge.sourceHandle === 'error'))
          : wf.edges;
      setWorkflow({ ...wf, nodes, edges });
      markDirty();
    },
    [markDirty, recordHistory, setWorkflow],
  );

  const addNode = useCallback(
    (type: string, options: AddNodeOptions = {}): WorkflowNode | null => {
      const wf = workflowRef.current;
      if (!wf) return null;
      const def = getNodeType(type);
      if (!def) {
        useAppStore.getState().toast(`Unknown node type: ${type}`, 'error');
        return null;
      }

      const source = options.connectFromId
        ? wf.nodes.find((node) => node.id === options.connectFromId) ?? null
        : null;
      const sourceDef = source ? getNodeType(source.type) : undefined;
      // Click-to-add auto-wires from the selected node; dropping at a cursor position does not.
      const autoConnect = Boolean(
        source && sourceDef && sourceDef.outputs.length > 0 && def.inputs.length > 0 && !options.position,
      );

      let position = options.position;
      if (!position) {
        if (autoConnect && source) {
          position = { x: source.position.x + 330, y: source.position.y };
        } else if (source) {
          position = { x: source.position.x + 330, y: source.position.y + 60 };
        } else if (wf.nodes.length > 0) {
          let rightmost = wf.nodes[0];
          for (const node of wf.nodes) {
            if (node.position.x > rightmost.position.x) rightmost = node;
          }
          position = { x: rightmost.position.x + 330, y: rightmost.position.y };
        } else {
          position = { x: 180, y: 160 };
        }
      }

      const created = createNode(type, position, {
        name: nextNodeName(def.label, wf.nodes),
        config: defaultConfigFor(type),
      });

      const nodes = [...wf.nodes, created];
      let edges = wf.edges;

      if (autoConnect && source && sourceDef) {
        const sourceHandle = sourceDef.outputs[0]?.id ?? 'main';
        const targetHandle = def.inputs[0]?.id ?? 'main';
        const duplicate = edges.some(
          (edge) =>
            edge.source === source.id &&
            edge.target === created.id &&
            (edge.sourceHandle ?? 'main') === sourceHandle &&
            (edge.targetHandle ?? 'main') === targetHandle,
        );
        if (!duplicate) {
          const baseId = `edge_${source.id}_${sourceHandle}_${created.id}_${targetHandle}`;
          edges = [
            ...edges,
            {
              id: edges.some((edge) => edge.id === baseId) ? `${baseId}_${Date.now().toString(36)}` : baseId,
              source: source.id,
              sourceHandle,
              target: created.id,
              targetHandle,
            },
          ];
        }
      }

      recordHistory();
      setWorkflow({ ...wf, nodes, edges });
      markDirty();
      return created;
    },
    [markDirty, recordHistory, setWorkflow],
  );

  /**
   * Insert a batch of nodes and edges as one history snapshot (used by paste and
   * duplicate). IDs that collide with existing nodes or edges are regenerated so
   * a paste can never overwrite or merge into existing steps.
   */
  const insertNodes = useCallback(
    (incomingNodes: WorkflowNode[], incomingEdges: WorkflowEdge[]): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } | null => {
      const wf = workflowRef.current;
      if (!wf || !Array.isArray(incomingNodes) || incomingNodes.length === 0) return null;

      const usedNodeIds = new Set(wf.nodes.map((node) => node.id));
      const nodeIdMap = new Map<string, string>();
      const nodes: WorkflowNode[] = [];
      for (const node of incomingNodes) {
        if (!node || typeof node.id !== 'string' || !node.id) continue;
        let id = node.id;
        while (usedNodeIds.has(id)) id = newId('node');
        usedNodeIds.add(id);
        nodeIdMap.set(node.id, id);
        nodes.push({ ...node, id, position: { ...node.position } });
      }
      if (nodes.length === 0) return null;

      const usedEdgeIds = new Set(wf.edges.map((edge) => edge.id));
      const existingPairs = new Set(
        wf.edges.map((edge) => `${edge.source}|${edge.sourceHandle ?? 'main'}|${edge.target}|${edge.targetHandle ?? 'main'}`),
      );
      const edges: WorkflowEdge[] = [];
      for (const edge of Array.isArray(incomingEdges) ? incomingEdges : []) {
        if (!edge) continue;
        const source = nodeIdMap.get(edge.source) ?? edge.source;
        const target = nodeIdMap.get(edge.target) ?? edge.target;
        if (!usedNodeIds.has(source) || !usedNodeIds.has(target) || source === target) continue;
        const pair = `${source}|${edge.sourceHandle ?? 'main'}|${target}|${edge.targetHandle ?? 'main'}`;
        if (existingPairs.has(pair)) continue;
        let id = typeof edge.id === 'string' && edge.id ? edge.id : newId('edge');
        while (usedEdgeIds.has(id)) id = newId('edge');
        usedEdgeIds.add(id);
        existingPairs.add(pair);
        edges.push({ ...edge, id, source, target });
      }

      recordHistory();
      setWorkflow({ ...wf, nodes: [...wf.nodes, ...nodes], edges: [...wf.edges, ...edges] });
      markDirty();
      return { nodes, edges };
    },
    [markDirty, recordHistory, setWorkflow],
  );

  /** Delete several nodes and their attached edges as one undoable step. */
  const deleteNodes = useCallback(
    (nodeIds: string[]): number => {
      const wf = workflowRef.current;
      if (!wf) return 0;
      const ids = new Set(nodeIds.filter((id): id is string => typeof id === 'string' && id.length > 0));
      if (ids.size === 0) return 0;
      const remaining = wf.nodes.filter((node) => !ids.has(node.id));
      const removed = wf.nodes.length - remaining.length;
      if (removed === 0) return 0;
      recordHistory();
      setWorkflow({
        ...wf,
        nodes: remaining,
        edges: wf.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target)),
      });
      markDirty();
      return removed;
    },
    [markDirty, recordHistory, setWorkflow],
  );

  const deleteNode = useCallback(
    (nodeId: string) => {
      deleteNodes([nodeId]);
    },
    [deleteNodes],
  );

  const removeEdge = useCallback(
    (edgeId: string) => {
      const wf = workflowRef.current;
      if (!wf) return;
      if (!wf.edges.some((edge) => edge.id === edgeId)) return;
      recordHistory();
      setWorkflow({ ...wf, edges: wf.edges.filter((edge) => edge.id !== edgeId) });
      markDirty();
    },
    [markDirty, recordHistory, setWorkflow],
  );

  const connect = useCallback(
    (connection: Connection): boolean => {
      const wf = workflowRef.current;
      if (!wf) return false;
      const { source, target } = connection;
      if (!source || !target) return false;

      const toast = useAppStore.getState().toast;
      if (source === target) {
        toast('A node cannot connect to itself.', 'info');
        return false;
      }

      const sourceNode = wf.nodes.find((node) => node.id === source);
      const targetNode = wf.nodes.find((node) => node.id === target);
      const sourceDef = sourceNode ? getNodeType(sourceNode.type) : undefined;
      const targetDef = targetNode ? getNodeType(targetNode.type) : undefined;
      if (!sourceNode || !targetNode || !sourceDef || !targetDef) return false;

      const sourceOutputs = getNodeOutputs(sourceNode, sourceDef);
      if (sourceOutputs.length === 0) {
        toast(`${sourceNode.name} has no output to connect from.`, 'info');
        return false;
      }
      if (targetDef.inputs.length === 0) {
        toast(`${targetNode.name} is a trigger and cannot take an input.`, 'info');
        return false;
      }

      const requestedSource = connection.sourceHandle ?? sourceOutputs[0].id;
      const requestedTarget = connection.targetHandle ?? targetDef.inputs[0].id;
      const sourceHandle = sourceOutputs.some((port) => port.id === requestedSource)
        ? requestedSource
        : sourceOutputs[0].id;
      const targetHandle = targetDef.inputs.some((port) => port.id === requestedTarget)
        ? requestedTarget
        : targetDef.inputs[0].id;

      const duplicate = wf.edges.some(
        (edge) =>
          edge.source === source &&
          edge.target === target &&
          (edge.sourceHandle ?? 'main') === sourceHandle &&
          (edge.targetHandle ?? 'main') === targetHandle,
      );
      if (duplicate) {
        toast('Those ports are already connected.', 'info');
        return false;
      }

      if (hasPath(wf.edges, target, source)) {
        toast('That connection would create a loop.', 'info');
        return false;
      }

      const baseId = `edge_${source}_${sourceHandle}_${target}_${targetHandle}`;
      let edgeId = baseId;
      let suffix = 2;
      while (wf.edges.some((edge) => edge.id === edgeId)) {
        edgeId = `${baseId}_${suffix}`;
        suffix += 1;
      }

      recordHistory();
      setWorkflow({
        ...wf,
        edges: [
          ...wf.edges,
          {
            id: edgeId,
            source,
            target,
            sourceHandle,
            targetHandle,
          },
        ],
      });
      markDirty();
      return true;
    },
    [markDirty, recordHistory, setWorkflow],
  );

  /* ------------------------------ Dragging ------------------------------- */

  const applyPositions = useCallback(
    (positions: Record<string, { x: number; y: number }>) => {
      const wf = workflowRef.current;
      if (!wf) return;
      let changed = false;
      const nodes = wf.nodes.map((node) => {
        const next = positions[node.id];
        if (!next) return node;
        if (next.x === node.position.x && next.y === node.position.y) return node;
        changed = true;
        return { ...node, position: { x: next.x, y: next.y } };
      });
      if (!changed) return;
      setWorkflow({ ...wf, nodes });
      markDirty();
    },
    [markDirty, setWorkflow],
  );

  const beginDrag = useCallback(() => {
    const wf = workflowRef.current;
    if (!wf) return;
    transactionRef.current = { nodes: wf.nodes, edges: wf.edges };
  }, []);

  const endDrag = useCallback(() => {
    const before = transactionRef.current;
    transactionRef.current = null;
    const wf = workflowRef.current;
    if (!before || !wf) return;
    if (before.nodes !== wf.nodes) {
      recordHistory(before);
    }
  }, [recordHistory]);

  return {
    workflow,
    loading,
    loadError,
    saveStatus,
    canUndo,
    canRedo,
    reload,
    flushSave,
    patchWorkflow,
    setActive,
    updateNode,
    addNode,
    insertNodes,
    connect,
    deleteNode,
    deleteNodes,
    removeEdge,
    applyPositions,
    beginDrag,
    endDrag,
    undo,
    redo,
  };
}
