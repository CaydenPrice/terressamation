import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Connection } from '@xyflow/react';
import {
  ArrowLeft,
  CircleAlert,
  PanelRightOpen,
  RefreshCw,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import type { Execution } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import { exportN8nJson, exportTerressamationJson, type WorkflowFileFormat } from '../lib/n8n';
import { useAppStore } from '../store/appStore';
import { Modal } from '../components/Modal';
import { Logo } from '../components/Logo';
import { BuilderTopbar } from './BuilderTopbar';
import { Canvas } from './Canvas';
import { Inspector } from './Inspector';
import { RunPanel } from './RunPanel';
import { useEditor } from './useEditor';
import type { RunStatus } from './FlowNode';
import './builder.css';

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'workflow'
  );
}

function BuilderSkeleton() {
  return (
    <div className="builder builder-loading" aria-busy="true" aria-label="Loading workflow">
      <div className="builder-skel-bar">
        <span className="skeleton builder-skel-logo" />
        <span className="skeleton builder-skel-name" />
        <span className="builder-skel-spacer" />
        <span className="skeleton builder-skel-btn" />
        <span className="skeleton builder-skel-btn is-wide" />
      </div>
      <div className="builder-loading-body">
        <div className="skeleton builder-skel-palette" />
        <div className="builder-skel-canvas">
          <span className="skeleton builder-skel-node" />
          <span className="skeleton builder-skel-node is-mid" />
          <span className="skeleton builder-skel-node is-end" />
        </div>
        <div className="skeleton builder-skel-panel" />
      </div>
    </div>
  );
}

export function Builder() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const editor = useEditor(id ?? '');
  const {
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
    connect,
    deleteNode,
    removeEdge,
    applyPositions,
    beginDrag,
    endDrag,
    undo,
    redo,
  } = editor;

  const credentials = useAppStore((state) => state.credentials);
  const loadCredentials = useAppStore((state) => state.loadCredentials);
  const recordExecution = useAppStore((state) => state.recordExecution);
  const toast = useAppStore((state) => state.toast);

  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1080px)').matches,
  );
  const [inspectorOpen, setInspectorOpen] = useState(
    () => typeof window === 'undefined' || !window.matchMedia('(max-width: 1080px)').matches,
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [running, setRunning] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [execution, setExecution] = useState<Execution | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [runPanelOpen, setRunPanelOpen] = useState(false);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const runBusyRef = useRef(false);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
  const modKey = isMac ? '⌘' : 'Ctrl';

  useEffect(() => {
    void loadCredentials();
  }, [loadCredentials]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1080px)');
    const onChange = (event: MediaQueryListEvent) => setIsNarrow(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  // Drop selection when undo/redo or deletion removes the selected element.
  useEffect(() => {
    if (!workflow) return;
    if (selectedNodeId && !workflow.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
    if (selectedEdgeId && !workflow.edges.some((edge) => edge.id === selectedEdgeId)) {
      setSelectedEdgeId(null);
    }
  }, [workflow, selectedNodeId, selectedEdgeId]);

  const selectedNode = useMemo(
    () => (selectedNodeId && workflow ? workflow.nodes.find((node) => node.id === selectedNodeId) ?? null : null),
    [selectedNodeId, workflow],
  );

  const latestStep = useMemo(() => {
    if (!execution || !selectedNodeId) return null;
    let found: Execution['steps'][number] | null = null;
    for (const step of execution.steps) {
      if (step.nodeId === selectedNodeId) found = step;
    }
    return found;
  }, [execution, selectedNodeId]);

  const runStatusByNode = useMemo(() => {
    const map: Record<string, RunStatus> = {};
    if (running) {
      for (const node of workflow?.nodes ?? []) map[node.id] = 'running';
      return map;
    }
    if (execution) {
      for (const step of execution.steps) map[step.nodeId] = step.status;
    }
    return map;
  }, [running, execution, workflow?.nodes]);

  const handleSelectNode = useCallback((nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    if (nodeId) {
      setSelectedEdgeId(null);
      setInspectorOpen(true);
    }
  }, []);

  const handleSelectEdge = useCallback((edgeId: string | null) => {
    setSelectedEdgeId(edgeId);
    if (edgeId) setSelectedNodeId(null);
  }, []);

  const handleAddNode = useCallback(
    (type: string, position?: { x: number; y: number }) => {
      const created = addNode(type, { position, connectFromId: selectedNodeId });
      if (created) {
        setSelectedNodeId(created.id);
        setSelectedEdgeId(null);
        setInspectorOpen(true);
      }
    },
    [addNode, selectedNodeId],
  );

  const handleConnect = useCallback(
    (connection: Connection) => {
      connect(connection);
    },
    [connect],
  );

  const closeInspector = useCallback(() => {
    setInspectorOpen(false);
    setSelectedNodeId(null);
  }, []);

  const handleRun = useCallback(
    async (focus: string | null = null) => {
      if (runBusyRef.current || !workflow) return;
      if (workflow.nodes.length === 0) {
        toast('Add a node before running the workflow.', 'info');
        return;
      }
      runBusyRef.current = true;
      setRunning(true);
      setIsTesting(Boolean(focus));
      setRunError(null);
      setFocusNodeId(focus);
      setRunPanelOpen(true);
      setExecution(null);
      try {
        const saved = await flushSave();
        if (!saved) {
          setRunError('Your latest changes could not be saved, so the run was stopped. Check that the Terressamation server is running, then try again.');
          return;
        }
        const result = await api.runWorkflow(saved.id, {});
        setExecution(result);
        recordExecution(result);
      } catch (err) {
        setRunError(errorMessage(err));
      } finally {
        runBusyRef.current = false;
        setRunning(false);
        setIsTesting(false);
      }
    },
    [workflow, flushSave, recordExecution, toast],
  );

  const handleBack = useCallback(async () => {
    await flushSave();
    navigate('/');
  }, [flushSave, navigate]);

  const handleOpenConnections = useCallback(async () => {
    await flushSave();
    navigate('/connections');
  }, [flushSave, navigate]);

  const handleToggleActive = useCallback(async () => {
    if (!workflow) return;
    const next = !workflow.active;
    const ok = await setActive(next);
    if (ok) {
      toast(
        next
          ? BROWSER_EDITION
            ? 'Workflow is live. Local form and chat links, the webhook tester, and schedules while this tab is open are now active.'
            : 'Workflow is live. Webhooks and schedules are now active.'
          : BROWSER_EDITION
            ? 'Workflow moved to draft. Local triggers and schedules are paused.'
            : 'Workflow moved to draft. Webhooks and schedules are paused.',
        'success',
      );
    }
  }, [workflow, setActive, toast]);

  const handleRename = useCallback(
    (name: string) => {
      if (!workflow) return;
      patchWorkflow({ name });
    },
    [workflow, patchWorkflow],
  );

  const handleExport = useCallback(
    (format: WorkflowFileFormat = 'terressamation') => {
      if (!workflow) return;
      const json = format === 'n8n' ? exportN8nJson(workflow) : exportTerressamationJson(workflow);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const filename = `${slugify(workflow.name)}.${format === 'n8n' ? 'n8n' : 'terressamation'}.json`;
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(
        format === 'n8n' ? `Exported ${filename} for n8n` : `Exported ${filename}`,
        'success',
      );
    },
    [workflow, toast],
  );

  const handleOpenExecution = useCallback((opened: Execution) => {
    setExecution(opened);
    setRunError(null);
    setFocusNodeId(null);
    setRunPanelOpen(true);
  }, []);

  const handleDeleteFromInspector = useCallback(
    (nodeId: string) => {
      deleteNode(nodeId);
      setSelectedNodeId((current) => (current === nodeId ? null : current));
      setSelectedEdgeId(null);
      toast('Node removed. Undo with Ctrl/⌘+Z.', 'info');
    },
    [deleteNode, toast],
  );

  const handleChangeWorkflow = useCallback(
    (patch: Parameters<typeof patchWorkflow>[0]) => {
      patchWorkflow(patch);
    },
    [patchWorkflow],
  );

  const handleTestStep = useCallback(
    (nodeId: string) => {
      void handleRun(nodeId);
    },
    [handleRun],
  );

  const handleSelectNodeFromRun = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setInspectorOpen(true);
  }, []);

  // Global shortcuts. Undo/redo/delete ignore text fields; save/run always work.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (mod && key === 's') {
        event.preventDefault();
        void flushSave();
        return;
      }
      if (mod && event.key === 'Enter') {
        event.preventDefault();
        void handleRun(null);
        return;
      }
      if (isTypingTarget(event.target)) return;

      if (!mod && !event.altKey && (event.key === '?' || (event.key === '/' && event.shiftKey))) {
        event.preventDefault();
        setShortcutsOpen((open) => !open);
        return;
      }
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (!mod && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (selectedEdgeId) {
          event.preventDefault();
          removeEdge(selectedEdgeId);
          setSelectedEdgeId(null);
        } else if (selectedNodeId) {
          event.preventDefault();
          deleteNode(selectedNodeId);
          setSelectedNodeId(null);
          toast('Node removed. Undo with Ctrl/⌘+Z.', 'info');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushSave, handleRun, undo, redo, selectedNodeId, selectedEdgeId, deleteNode, removeEdge, toast]);

  if (loading) return <BuilderSkeleton />;

  if (loadError || !workflow) {
    return (
      <div className="builder builder-fallback">
        <div className="builder-fallback-bar">
          <button type="button" className="tb-soft-btn" onClick={() => navigate('/')}>
            <ArrowLeft size={15} />
            <span>Studio</span>
          </button>
          <Logo size={27} wordmark />
        </div>
        <div className="builder-fallback-card" role="alert">
          <span className="builder-fallback-icon" aria-hidden="true">
            <WorkflowIcon size={26} />
          </span>
          <p className="tb-history-eyebrow">Workflow unavailable</p>
          <h1>{loadError === 'Workflow not found' || /not found/i.test(loadError ?? '') ? 'We could not find that workflow.' : 'We could not open this workflow.'}</h1>
          <p className="builder-fallback-text">
            {loadError ?? 'The workflow may have been deleted, or the link is incomplete.'}
          </p>
          <div className="builder-fallback-actions">
            <button type="button" className="tb-run" onClick={() => navigate('/')}>
              <ArrowLeft size={15} />
              <span>Back to Studio</span>
            </button>
            <button type="button" className="tb-soft-btn" onClick={reload}>
              <RefreshCw size={15} />
              <span>Try again</span>
            </button>
          </div>
          <p className="builder-fallback-hint">
            <CircleAlert size={13} aria-hidden="true" /> If the server restarted, make sure it is running on its usual port.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="builder">
      <BuilderTopbar
        workflow={workflow}
        saveStatus={saveStatus}
        canUndo={canUndo}
        canRedo={canRedo}
        running={running}
        onBack={() => void handleBack()}
        onRename={handleRename}
        onUndo={undo}
        onRedo={redo}
        onRun={() => void handleRun(null)}
        onToggleActive={() => void handleToggleActive()}
        onExport={handleExport}
        onOpenExecution={handleOpenExecution}
        onBeforeNavigate={async () => {
          await flushSave();
        }}
        onShowShortcuts={() => setShortcutsOpen(true)}
        onRestored={() => reload()}
      />

      <div className="builder-body">
        <div className="builder-canvas-area">
          <Canvas
            workflowId={workflow.id}
            nodes={workflow.nodes}
            edges={workflow.edges}
            selectedNodeId={selectedNodeId}
            selectedEdgeId={selectedEdgeId}
            runStatusByNode={runStatusByNode}
            running={running}
            onSelectNode={handleSelectNode}
            onSelectEdge={handleSelectEdge}
            onAddNode={handleAddNode}
            onConnect={handleConnect}
            onApplyPositions={applyPositions}
            onBeginDrag={beginDrag}
            onEndDrag={endDrag}
          />

          {!inspectorOpen && (
            <button
              type="button"
              className="inspector-reopen"
              onClick={() => setInspectorOpen(true)}
              aria-label="Open inspector"
              title="Open inspector"
            >
              <PanelRightOpen size={16} />
              <span>Inspector</span>
            </button>
          )}

          <RunPanel
            open={runPanelOpen}
            workflow={workflow}
            execution={execution}
            running={running}
            error={runError}
            focusNodeId={focusNodeId}
            onSelectNode={handleSelectNodeFromRun}
            onClose={() => {
              setRunPanelOpen(false);
              setFocusNodeId(null);
            }}
            onRunAgain={() => void handleRun(null)}
          />
        </div>

        {inspectorOpen && (
          <>
            {isNarrow && (
              <button
                type="button"
                className="inspector-backdrop"
                onClick={closeInspector}
                aria-label="Close inspector"
                tabIndex={-1}
              />
            )}
            <div className={`inspector-shell ${isNarrow ? 'is-overlay' : ''}`}>
              <Inspector
                node={selectedNode}
                workflow={workflow}
                credentials={credentials}
                latestStep={latestStep}
                isTesting={running && isTesting}
                onChangeNode={updateNode}
                onDeleteNode={handleDeleteFromInspector}
                onClose={closeInspector}
                onTestStep={handleTestStep}
                onChangeWorkflow={handleChangeWorkflow}
                onOpenConnections={() => void handleOpenConnections()}
              />
            </div>
          </>
        )}
      </div>

      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        eyebrow="Builder help"
        title="Keyboard shortcuts"
        width={520}
      >
        <div className="shortcut-list">
          {[
            { label: 'Run workflow', keys: [modKey, 'Enter'] },
            { label: 'Save changes', keys: [modKey, 'S'] },
            { label: 'Undo', keys: [modKey, 'Z'] },
            { label: 'Redo', keys: [modKey, 'Shift', 'Z'] },
            { label: 'Delete selected step or link', keys: ['Delete'] },
            { label: 'Open or close node library', keys: ['N'] },
            { label: 'Search nodes', keys: ['/'] },
            { label: 'Show this help', keys: ['?'] },
            { label: 'Close a panel or dialog', keys: ['Esc'] },
          ].map((row) => (
            <div className="shortcut-row" key={row.label}>
              <span>{row.label}</span>
              <span className="shortcut-keys">
                {row.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
        <div className="shortcut-tip">
          <strong>Canvas basics</strong>
          <p>Drag from a port to connect steps. Scroll to zoom, drag the background to pan, and use the zoom controls to fit the whole flow.</p>
        </div>
      </Modal>
    </div>
  );
}
