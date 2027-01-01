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
import type { Execution, Item, WorkflowTemplate } from '../../shared/types';
import { validatePinnedData } from '../../shared/pin-data';
import { api, errorMessage } from '../lib/api';
import { BROWSER_EDITION } from '../lib/edition';
import {
  exportN8nJson,
  exportTerressamationJson,
  scanExportedSecrets,
  type ExportSecretFinding,
  type WorkflowFileFormat,
} from '../lib/n8n';
import { useAppStore } from '../store/appStore';
import { Modal } from '../components/Modal';
import { Logo } from '../components/Logo';
import { BuilderTopbar } from './BuilderTopbar';
import { Canvas } from './Canvas';
import { Inspector } from './Inspector';
import { RunPanel } from './RunPanel';
import { TemplateDrawer } from './TemplateDrawer';
import { templateInsertPayload } from './templateInsert';
import { useEditor } from './useEditor';
import {
  copySelection,
  duplicateSelection,
  instantiateClipboard,
  DUPLICATE_OFFSET,
  PASTE_OFFSET_STEP,
  type ClipboardPayload,
} from './clipboard';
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

function downloadExportFile(json: string, filename: string): void {
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    insertNodes,
    connect,
    deleteNodes,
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
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const clipboardRef = useRef<ClipboardPayload | null>(null);
  const pasteCountRef = useRef(0);
  const selectedNodeId = selectedNodeIds.length > 0 ? selectedNodeIds[selectedNodeIds.length - 1] : null;

  const [running, setRunning] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [execution, setExecution] = useState<Execution | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [runPanelOpen, setRunPanelOpen] = useState(false);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [pendingExport, setPendingExport] = useState<{
    format: WorkflowFileFormat;
    json: string;
    filename: string;
    warnings: ExportSecretFinding[];
  } | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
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

  // Drop selection when undo/redo, deletion, or restore removes selected elements.
  useEffect(() => {
    if (!workflow) return;
    const existingNodes = new Set(workflow.nodes.map((node) => node.id));
    setSelectedNodeIds((previous) => {
      const next = previous.filter((id) => existingNodes.has(id));
      return next.length === previous.length ? previous : next;
    });
    if (selectedEdgeId && !workflow.edges.some((edge) => edge.id === selectedEdgeId)) {
      setSelectedEdgeId(null);
    }
  }, [workflow, selectedEdgeId]);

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

  /** Selection comes from React Flow clicks and Shift+drag boxes; nodes win over edges. */
  const handleCanvasSelectionChange = useCallback((nodeIds: string[], edgeIds: string[]) => {
    if (nodeIds.length > 0) {
      setSelectedNodeIds(nodeIds);
      setSelectedEdgeId(null);
      setInspectorOpen(true);
      return;
    }
    setSelectedNodeIds([]);
    setSelectedEdgeId(edgeIds.length > 0 ? edgeIds[edgeIds.length - 1] : null);
  }, []);

  const handleAddNode = useCallback(
    (type: string, position?: { x: number; y: number }) => {
      const created = addNode(type, { position, connectFromId: selectedNodeId });
      if (created) {
        setSelectedNodeIds([created.id]);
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
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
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

  const finishExport = useCallback(
    (format: WorkflowFileFormat, json: string, filename: string) => {
      downloadExportFile(json, filename);
      toast(format === 'n8n' ? `Exported ${filename} for n8n` : `Exported ${filename}`, 'success');
    },
    [toast],
  );

  const handleExport = useCallback(
    (format: WorkflowFileFormat = 'terressamation') => {
      if (!workflow) return;
      const json = format === 'n8n' ? exportN8nJson(workflow) : exportTerressamationJson(workflow);
      const filename = `${slugify(workflow.name)}.${format === 'n8n' ? 'n8n' : 'terressamation'}.json`;
      const warnings = scanExportedSecrets(json);
      if (warnings.length > 0) {
        setPendingExport({ format, json, filename, warnings });
        return;
      }
      finishExport(format, json, filename);
    },
    [workflow, finishExport],
  );

  const handleOpenExecution = useCallback((opened: Execution) => {
    setExecution(opened);
    setRunError(null);
    setFocusNodeId(null);
    setRunPanelOpen(true);
  }, []);

  const handleDeleteFromInspector = useCallback(
    (nodeId: string) => {
      const removed = deleteNodes([nodeId]);
      setSelectedNodeIds((previous) => previous.filter((id) => id !== nodeId));
      setSelectedEdgeId(null);
      if (removed > 0) toast('Node removed. Undo with Ctrl/⌘+Z.', 'info');
    },
    [deleteNodes, toast],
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
    setSelectedNodeIds([nodeId]);
    setSelectedEdgeId(null);
    setInspectorOpen(true);
  }, []);

  const handlePinNode = useCallback(
    (nodeId: string, items: Item[] | null) => {
      const node = workflow?.nodes.find((entry) => entry.id === nodeId);
      if (!node) return;
      if (items === null) {
        updateNode(nodeId, { pinnedData: undefined });
        toast(`Pinned data removed from ${node.name}.`, 'info');
        return;
      }
      const checked = validatePinnedData(items);
      if (!checked.ok) {
        toast(checked.error, 'error');
        return;
      }
      updateNode(nodeId, { pinnedData: checked.value });
      toast(`Pinned output for ${node.name}. Manual tests use it; live runs ignore it.`, 'success');
    },
    [workflow, updateNode, toast],
  );

  const handleInsertTemplate = useCallback(
    (template: WorkflowTemplate) => {
      if (!workflow) return;
      const payload = templateInsertPayload(template, workflow);
      const inserted = insertNodes(payload.nodes, payload.edges);
      if (!inserted) {
        toast('Could not insert this template. Try again.', 'error');
        return;
      }
      const ids = inserted.nodes.map((node) => node.id);
      setSelectedNodeIds(ids);
      setSelectedEdgeId(null);
      setInspectorOpen(true);
      setTemplatesOpen(false);
      setFitSignal((value) => value + 1);
      toast(
        `Inserted template “${template.name}” (${ids.length} step${ids.length === 1 ? '' : 's'}). Undo with ${modKey}Z.`,
        'success',
      );
    },
    [workflow, insertNodes, toast, modKey],
  );

  /* --------------------------- Copy, paste, duplicate ----------------------- */

  const copySelected = useCallback(
    (cut = false): boolean => {
      if (!workflow || selectedNodeIds.length === 0) return false;
      const payload = copySelection(workflow.nodes, workflow.edges, selectedNodeIds);
      if (payload.nodes.length === 0) return false;
      clipboardRef.current = payload;
      pasteCountRef.current = 0;
      if (cut) {
        const removed = deleteNodes(selectedNodeIds);
        if (removed > 0) {
          setSelectedNodeIds([]);
          setSelectedEdgeId(null);
          toast(`${removed} step${removed === 1 ? '' : 's'} cut. Paste with ${modKey}V.`, 'info');
        }
      }
      return true;
    },
    [workflow, selectedNodeIds, deleteNodes, toast, modKey],
  );

  const pasteClipboard = useCallback((): boolean => {
    if (!workflow || !clipboardRef.current || clipboardRef.current.nodes.length === 0) return false;
    pasteCountRef.current += 1;
    const offset = {
      x: PASTE_OFFSET_STEP.x * pasteCountRef.current,
      y: PASTE_OFFSET_STEP.y * pasteCountRef.current,
    };
    const existingIds = new Set<string>([
      ...workflow.nodes.map((node) => node.id),
      ...workflow.edges.map((edge) => edge.id),
    ]);
    const next = instantiateClipboard(clipboardRef.current, existingIds, offset);
    if (next.nodes.length === 0) return false;
    const inserted = insertNodes(next.nodes, next.edges);
    if (!inserted) return false;
    const ids = inserted.nodes.map((node) => node.id);
    setSelectedNodeIds(ids);
    setSelectedEdgeId(null);
    setInspectorOpen(true);
    toast(`Pasted ${ids.length} step${ids.length === 1 ? '' : 's'}.`, 'info');
    return true;
  }, [workflow, insertNodes, toast]);

  const duplicateSelected = useCallback((): boolean => {
    if (!workflow || selectedNodeIds.length === 0) return false;
    const existingIds = new Set<string>([
      ...workflow.nodes.map((node) => node.id),
      ...workflow.edges.map((edge) => edge.id),
    ]);
    const next = duplicateSelection(workflow.nodes, workflow.edges, selectedNodeIds, DUPLICATE_OFFSET, {
      existingIds,
    });
    if (next.nodes.length === 0) return false;
    const inserted = insertNodes(next.nodes, next.edges);
    if (!inserted) return false;
    const ids = inserted.nodes.map((node) => node.id);
    setSelectedNodeIds(ids);
    setSelectedEdgeId(null);
    setInspectorOpen(true);
    toast(`Duplicated ${ids.length} step${ids.length === 1 ? '' : 's'}.`, 'info');
    return true;
  }, [workflow, selectedNodeIds, insertNodes, toast]);

  const deleteSelected = useCallback(() => {
    if (!workflow) return;
    if (selectedEdgeId) {
      removeEdge(selectedEdgeId);
      setSelectedEdgeId(null);
      return;
    }
    if (selectedNodeIds.length === 0) return;
    const removed = deleteNodes(selectedNodeIds);
    const deleted = new Set(selectedNodeIds);
    setSelectedNodeIds((previous) => previous.filter((id) => !deleted.has(id)));
    if (removed > 0) {
      toast(
        removed === 1
          ? 'Node removed. Undo with Ctrl/⌘+Z.'
          : `${removed} steps removed. Undo with Ctrl/⌘+Z.`,
        'info',
      );
    }
  }, [workflow, selectedEdgeId, selectedNodeIds, removeEdge, deleteNodes, toast]);

  // Global shortcuts. Undo/redo/delete ignore text fields; save/run always work.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (templatesOpen) return;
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
      if (mod && !event.altKey && key === 'c') {
        if (selectedNodeIds.length === 0) return;
        event.preventDefault();
        copySelected(false);
        return;
      }
      if (mod && !event.altKey && key === 'x') {
        if (selectedNodeIds.length === 0) return;
        event.preventDefault();
        copySelected(true);
        return;
      }
      if (mod && !event.altKey && key === 'v') {
        if (!clipboardRef.current) return;
        event.preventDefault();
        pasteClipboard();
        return;
      }
      if (mod && !event.altKey && key === 'd') {
        event.preventDefault();
        duplicateSelected();
        return;
      }
      if (!mod && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (selectedEdgeId || selectedNodeIds.length > 0) {
          event.preventDefault();
          deleteSelected();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    flushSave,
    handleRun,
    undo,
    redo,
    selectedNodeIds,
    selectedEdgeId,
    copySelected,
    pasteClipboard,
    duplicateSelected,
    deleteSelected,
    templatesOpen,
  ]);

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
        onSelectNode={handleSelectNodeFromRun}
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
            selectedNodeIds={selectedNodeIds}
            selectedEdgeId={selectedEdgeId}
            runStatusByNode={runStatusByNode}
            running={running}
            onSelectionChange={handleCanvasSelectionChange}
            onAddNode={handleAddNode}
            onOpenTemplates={() => setTemplatesOpen(true)}
            fitSignal={fitSignal}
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
            onPinNode={handlePinNode}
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

      <TemplateDrawer
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onInsert={handleInsertTemplate}
      />

      <Modal
        open={pendingExport !== null}
        onClose={() => setPendingExport(null)}
        eyebrow="Review export"
        title="Possible secrets in this export"
        width={560}
      >
        {pendingExport && (
          <>
            <p className="export-warn-lead">
              The file was not downloaded yet. Exports remove known credential fields, but these free-text fields still
              look like they contain secrets:
            </p>
            <ul className="export-warn-list">
              {pendingExport.warnings.slice(0, 8).map((finding, index) => (
                <li key={`${finding.where}-${index}`}>
                  <strong>{finding.where}</strong>
                  <span>{finding.kinds.join(', ')}</span>
                </li>
              ))}
            </ul>
            {pendingExport.warnings.length > 8 && (
              <p className="export-warn-more">and {pendingExport.warnings.length - 8} more fields.</p>
            )}
            <p className="export-warn-note">
              Cancel to remove these values and export again, or export anyway if they are harmless test values. Use
              saved Connections for real secrets so they never enter a workflow file.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPendingExport(null)}
                data-autofocus="true"
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  const pending = pendingExport;
                  setPendingExport(null);
                  finishExport(pending.format, pending.json, pending.filename);
                }}
              >
                Export anyway
              </button>
            </div>
          </>
        )}
      </Modal>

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
            { label: 'Copy selected steps', keys: [modKey, 'C'] },
            { label: 'Cut selected steps', keys: [modKey, 'X'] },
            { label: 'Paste steps', keys: [modKey, 'V'] },
            { label: 'Duplicate selected steps', keys: [modKey, 'D'] },
            { label: 'Select multiple steps', keys: ['Shift', 'Click'] },
            { label: 'Box select steps', keys: ['Shift', 'Drag'] },
            { label: 'Zoom in', keys: ['+'] },
            { label: 'Zoom out', keys: ['-'] },
            { label: 'Reset zoom to 100%', keys: ['0'] },
            { label: 'Delete selected steps or link', keys: ['Delete'] },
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
          <p>Hold Shift and click or drag a box to select several steps. Drag from a port to connect steps. Scroll, pinch, or use the + and − buttons to zoom. Tap the percent button to reset to 100%, or use the fit button to show the whole flow.</p>
        </div>
      </Modal>
    </div>
  );
}
