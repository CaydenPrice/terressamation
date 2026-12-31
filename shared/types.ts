/**
 * Shared contracts for Terressamation.
 * Imported by the React client, the Express API, the engine, and tests.
 */

export type NodeCategory = 'trigger' | 'ai' | 'core' | 'logic' | 'data' | 'action';

export type Accent = 'coral' | 'iris' | 'teal' | 'amber' | 'rose' | 'cyan' | 'ink';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'boolean'
  | 'json'
  | 'code'
  | 'keyvalue'
  | 'conditions'
  | 'credential';

export interface FieldOption {
  label: string;
  value: string;
}

export interface ShowIf {
  key: string;
  equals?: unknown[];
  notEquals?: unknown[];
}

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  help?: string;
  options?: FieldOption[];
  defaultValue?: unknown;
  required?: boolean;
  showIf?: ShowIf;
  rows?: number;
  advanced?: boolean;
  /** Which credential kind the picker should show. Defaults to 'ai'. */
  credentialKind?: 'ai' | 'http';
}

export interface PortDef {
  id: string;
  label: string;
}

export interface NodeTypeDef {
  type: string;
  label: string;
  category: NodeCategory;
  description: string;
  /** Name of a Lucide icon. The UI maps names to components. */
  icon: string;
  accent: Accent;
  inputs: PortDef[];
  outputs: PortDef[];
  fields: FieldDef[];
  defaults: Record<string, unknown>;
  aliases?: string[];
  trigger?: boolean;
  outputHint?: string;
}

export type ConditionOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'notContains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'exists'
  | 'notExists'
  | 'regex'
  | 'isEmpty'
  | 'isNotEmpty';

export interface Condition {
  left: string;
  operator: ConditionOperator;
  right?: string;
}

export interface Assignment {
  name: string;
  value: string;
}

export interface Position {
  x: number;
  y: number;
}

export interface NodeSettings {
  retryOnFail?: boolean;
  maxTries?: number;
  retryWaitMs?: number;
  onError?: 'stop' | 'continue';
}

export interface WorkflowNode {
  id: string;
  type: string;
  name: string;
  position: Position;
  config: Record<string, unknown>;
  notes?: string;
  disabled?: boolean;
  /** Reliability controls for this step. */
  settings?: NodeSettings;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

export interface WorkflowSettings {
  timezone?: string;
  errorMode?: 'stop' | 'continue';
  /** Workflow to run when this one fails. */
  errorWorkflowId?: string;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  active: boolean;
  tags: string[];
  settings: WorkflowSettings;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowInput {
  name: string;
  description?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  active?: boolean;
  tags?: string[];
  settings?: WorkflowSettings;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  accent: Accent;
  featured?: boolean;
  prompts?: string[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

/* ----------------------------- Execution ------------------------------ */

export interface Item {
  json: Record<string, unknown>;
}

export type ItemsByHandle = Record<string, Item[]>;

export type StepStatus = 'success' | 'error' | 'skipped';

export interface StepRun {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  status: StepStatus;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  input: Item[];
  output: ItemsByHandle;
  error?: string;
  logs?: string[];
  /** How many tries the step needed (1 when it succeeded first time). */
  attempts?: number;
}

export type ExecutionMode = 'manual' | 'webhook' | 'schedule' | 'test' | 'form' | 'chat' | 'error';

export interface ExecutionResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export interface Execution {
  id: string;
  workflowId: string;
  workflowName: string;
  mode: ExecutionMode;
  status: 'success' | 'error';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  steps: StepRun[];
  output: Item[];
  error?: string;
  triggerNodeId?: string;
  /** Safe trigger input kept so a run can be retried with the same data. */
  input?: Record<string, unknown>;
  retriedFrom?: string;
  response?: ExecutionResponse;
}

export interface ExecutionSummary {
  id: string;
  workflowId: string;
  workflowName: string;
  mode: ExecutionMode;
  status: 'success' | 'error';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  stepCount: number;
  error?: string;
}

/* ----------------------------- Credentials ---------------------------- */

export type CredentialType = 'ai-openai' | 'ai-ollama' | 'http';

export interface CredentialData {
  apiKey?: string;
  baseUrl?: string;
  headers?: Record<string, string>;
}

export interface CredentialSecret {
  id: string;
  name: string;
  type: CredentialType;
  data: CredentialData;
}

export interface CredentialMeta {
  id: string;
  name: string;
  type: CredentialType;
  createdAt: string;
  hint: string;
}

/* --------------------------- Versions & variables ---------------------- */

export interface WorkflowVersionSummary {
  id: string;
  workflowId: string;
  savedAt: string;
  name: string;
  nodeCount: number;
  edgeCount: number;
  label: string;
}

export interface WorkflowVersion extends WorkflowVersionSummary {
  workflow: Workflow;
}

export interface Variable {
  id: string;
  name: string;
  value: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyMeta {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface ApiKeyCreated {
  key: string;
  meta: ApiKeyMeta;
}

/* ---------------------------- Public triggers -------------------------- */

export type FormFieldType = 'text' | 'email' | 'textarea' | 'number' | 'select' | 'checkbox';

export interface FormFieldDef {
  name: string;
  label: string;
  type?: FormFieldType;
  required?: boolean;
  placeholder?: string;
  options?: string[];
}

/* ------------------------------- AI ----------------------------------- */

export type AIProvider = 'demo' | 'ollama' | 'openai' | 'horde';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  provider: AIProvider;
  credential?: CredentialData;
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  fetchImpl?: typeof fetch;
}

export interface ChatResult {
  text: string;
  model: string;
  provider: AIProvider;
}

/* ------------------------------ Engine -------------------------------- */

export interface RunOptions {
  mode?: ExecutionMode;
  /** Initial payload. Manual runs use it directly; webhooks receive a request wrapper. */
  triggerData?: Record<string, unknown>;
  /** Run from this node. Defaults to the first trigger, then the first node. */
  startNodeId?: string;
  /** Credentials decrypted by the server for this run. */
  credentials?: Record<string, CredentialSecret>;
  /** Instance variables available as $vars in expressions. */
  variables?: Record<string, string>;
  /** Resolve another workflow by id or name for the Sub-workflow node. */
  resolveWorkflow?: (key: string) => Workflow | undefined;
  /** Nesting depth for sub-workflows. */
  depth?: number;
  /** Extra environment values for expressions. Not persisted. */
  fetchImpl?: typeof fetch;
  /** Artificial demo delay is off by default so tests stay fast. */
  sleep?: (ms: number) => Promise<void>;
  /** Error handler workflow id for the runner. Not used by the engine itself. */
  skipErrorWorkflow?: boolean;
}

export interface RunResult {
  execution: Execution;
}
