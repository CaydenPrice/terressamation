import { create } from 'zustand';
import type {
  CredentialData,
  CredentialMeta,
  CredentialType,
  CustomNodeDef,
  Execution,
  ExecutionSummary,
  Workflow,
  WorkflowFolder,
  WorkflowInput,
} from '../../shared/types';
import { TEMPLATES } from '../../shared/templates';
import { api, errorMessage, type ExecutionFilters } from '../lib/api';

export type ToastTone = 'success' | 'error' | 'info';

export interface Toast {
  id: string;
  message: string;
  tone: ToastTone;
}

export interface CreateWorkflowInput {
  name?: string;
  description?: string;
  templateId?: string;
  workflow?: Partial<WorkflowInput>;
}

export interface CredentialInput {
  name: string;
  type: CredentialType;
  data: CredentialData;
}

interface AppState {
  workflows: Workflow[];
  workflowsLoaded: boolean;
  workflowsLoading: boolean;

  folders: WorkflowFolder[];
  foldersLoaded: boolean;
  customNodes: CustomNodeDef[];
  customNodesLoaded: boolean;

  credentials: CredentialMeta[];
  credentialsLoaded: boolean;
  credentialsLoading: boolean;

  recentExecutions: ExecutionSummary[];
  recentExecutionsLoaded: boolean;

  executions: ExecutionSummary[];
  executionsLoading: boolean;

  templates: typeof TEMPLATES;

  loadWorkflows: (force?: boolean) => Promise<void>;
  loadCredentials: (force?: boolean) => Promise<void>;
  loadRecentExecutions: (force?: boolean) => Promise<void>;
  loadExecutions: (filters?: ExecutionFilters) => Promise<void>;

  createWorkflow: (input?: CreateWorkflowInput) => Promise<Workflow | null>;
  saveWorkflow: (id: string, patch: Partial<WorkflowInput>) => Promise<Workflow | null>;
  deleteWorkflow: (id: string) => Promise<boolean>;
  duplicateWorkflow: (id: string) => Promise<Workflow | null>;
  setWorkflowActive: (id: string, active: boolean) => Promise<Workflow | null>;
  upsertWorkflow: (workflow: Workflow) => void;

  loadFolders: (force?: boolean) => Promise<void>;
  createFolder: (name: string) => Promise<WorkflowFolder | null>;
  renameFolder: (id: string, name: string) => Promise<WorkflowFolder | null>;
  deleteFolder: (id: string) => Promise<boolean>;
  moveWorkflow: (workflowId: string, folderId: string | null) => Promise<Workflow | null>;

  loadCustomNodes: (force?: boolean) => Promise<void>;
  saveCustomNode: (def: CustomNodeDef) => Promise<CustomNodeDef | null>;
  deleteCustomNode: (id: string) => Promise<boolean>;

  addCredential: (input: CredentialInput) => Promise<CredentialMeta | null>;
  removeCredential: (id: string) => Promise<boolean>;

  recordExecution: (execution: Execution) => void;

  toasts: Toast[];
  toast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
}

function sortWorkflows(list: Workflow[]): Workflow[] {
  return [...list].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

function toSummary(execution: Execution): ExecutionSummary {
  return {
    id: execution.id,
    workflowId: execution.workflowId,
    workflowName: execution.workflowName,
    mode: execution.mode,
    status: execution.status,
    startedAt: execution.startedAt,
    finishedAt: execution.finishedAt,
    durationMs: execution.durationMs,
    stepCount: execution.steps.length,
    error: execution.error,
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  workflows: [],
  workflowsLoaded: false,
  workflowsLoading: false,

  folders: [],
  foldersLoaded: false,
  customNodes: [],
  customNodesLoaded: false,

  credentials: [],
  credentialsLoaded: false,
  credentialsLoading: false,

  recentExecutions: [],
  recentExecutionsLoaded: false,

  executions: [],
  executionsLoading: false,

  templates: TEMPLATES,

  loadWorkflows: async (force = false) => {
    const state = get();
    if (state.workflowsLoading) return;
    if (state.workflowsLoaded && !force) return;
    set({ workflowsLoading: true });
    try {
      const workflows = await api.listWorkflows();
      set({ workflows: sortWorkflows(workflows), workflowsLoaded: true, workflowsLoading: false });
    } catch (err) {
      set({ workflowsLoading: false });
      get().toast(errorMessage(err), 'error');
    }
  },

  loadCredentials: async (force = false) => {
    const state = get();
    if (state.credentialsLoading) return;
    if (state.credentialsLoaded && !force) return;
    set({ credentialsLoading: true });
    try {
      const credentials = await api.listCredentials();
      set({ credentials, credentialsLoaded: true, credentialsLoading: false });
    } catch (err) {
      set({ credentialsLoading: false });
      get().toast(errorMessage(err), 'error');
    }
  },

  loadRecentExecutions: async (force = false) => {
    const state = get();
    if (state.recentExecutionsLoaded && !force) return;
    try {
      const recentExecutions = await api.listExecutions({ limit: 8 });
      set({ recentExecutions, recentExecutionsLoaded: true });
    } catch {
      set({ recentExecutionsLoaded: true });
    }
  },

  loadExecutions: async (filters = {}) => {
    set({ executionsLoading: true });
    try {
      const executions = await api.listExecutions({ limit: 100, ...filters });
      set({ executions, executionsLoading: false });
    } catch (err) {
      set({ executionsLoading: false });
      get().toast(errorMessage(err), 'error');
    }
  },

  upsertWorkflow: (workflow) => {
    set((state) => {
      const exists = state.workflows.some((w) => w.id === workflow.id);
      const workflows = exists
        ? state.workflows.map((w) => (w.id === workflow.id ? workflow : w))
        : [workflow, ...state.workflows];
      return { workflows: sortWorkflows(workflows) };
    });
  },

  createWorkflow: async (input = {}) => {
    try {
      const workflow = await api.createWorkflow(input);
      get().upsertWorkflow(workflow);
      return workflow;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  saveWorkflow: async (id, patch) => {
    try {
      const workflow = await api.saveWorkflow(id, patch);
      get().upsertWorkflow(workflow);
      return workflow;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  deleteWorkflow: async (id) => {
    try {
      await api.deleteWorkflow(id);
      set((state) => ({
        workflows: state.workflows.filter((w) => w.id !== id),
        recentExecutions: state.recentExecutions.filter((e) => e.workflowId !== id),
      }));
      return true;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return false;
    }
  },

  duplicateWorkflow: async (id) => {
    try {
      const workflow = await api.duplicateWorkflow(id);
      get().upsertWorkflow(workflow);
      return workflow;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  setWorkflowActive: async (id, active) => {
    return get().saveWorkflow(id, { active });
  },

  loadFolders: async (force = false) => {
    if (get().foldersLoaded && !force) return;
    try {
      const folders = await api.listFolders();
      set({ folders, foldersLoaded: true });
    } catch (err) {
      set({ foldersLoaded: true });
      get().toast(errorMessage(err), 'error');
    }
  },

  createFolder: async (name) => {
    try {
      const folder = await api.createFolder(name);
      set((state) => ({
        folders: [...state.folders.filter((f) => f.id !== folder.id), folder].sort((a, b) => a.name.localeCompare(b.name)),
        foldersLoaded: true,
      }));
      return folder;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  renameFolder: async (id, name) => {
    try {
      const folder = await api.renameFolder(id, name);
      set((state) => ({
        folders: state.folders.map((f) => (f.id === folder.id ? folder : f)).sort((a, b) => a.name.localeCompare(b.name)),
      }));
      return folder;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  deleteFolder: async (id) => {
    try {
      await api.deleteFolder(id);
      set((state) => ({
        folders: state.folders.filter((folder) => folder.id !== id),
        workflows: state.workflows.map((workflow) =>
          workflow.folderId === id ? { ...workflow, folderId: null } : workflow,
        ),
      }));
      return true;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return false;
    }
  },

  moveWorkflow: async (workflowId, folderId) => {
    try {
      const workflow = await api.saveWorkflow(workflowId, { folderId });
      get().upsertWorkflow(workflow);
      return workflow;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  loadCustomNodes: async (force = false) => {
    if (get().customNodesLoaded && !force) return;
    try {
      const customNodes = await api.listCustomNodes();
      set({ customNodes, customNodesLoaded: true });
    } catch (err) {
      set({ customNodesLoaded: true });
      get().toast(errorMessage(err), 'error');
    }
  },

  saveCustomNode: async (def) => {
    try {
      const exists = get().customNodes.some((node) => node.id === def.id);
      const node = exists ? await api.updateCustomNode(def.id, def) : await api.createCustomNode(def);
      set((state) => ({
        customNodes: [...state.customNodes.filter((n) => n.id !== node.id), node].sort((a, b) => a.name.localeCompare(b.name)),
        customNodesLoaded: true,
      }));
      return node;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  deleteCustomNode: async (id) => {
    try {
      await api.deleteCustomNode(id);
      set((state) => ({ customNodes: state.customNodes.filter((node) => node.id !== id) }));
      return true;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return false;
    }
  },

  addCredential: async (input) => {
    try {
      const credential = await api.createCredential(input);
      set((state) => ({ credentials: [credential, ...state.credentials] }));
      return credential;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return null;
    }
  },

  removeCredential: async (id) => {
    try {
      await api.deleteCredential(id);
      set((state) => ({ credentials: state.credentials.filter((c) => c.id !== id) }));
      return true;
    } catch (err) {
      get().toast(errorMessage(err), 'error');
      return false;
    }
  },

  recordExecution: (execution) => {
    const summary = toSummary(execution);
    set((state) => ({
      recentExecutions: [summary, ...state.recentExecutions.filter((e) => e.id !== summary.id)].slice(0, 8),
      executions: [summary, ...state.executions.filter((e) => e.id !== summary.id)].slice(0, 100),
    }));
  },

  toasts: [],
  toast: (message, tone = 'info') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, message, tone }] }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => get().dismissToast(id), 4200);
    }
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
