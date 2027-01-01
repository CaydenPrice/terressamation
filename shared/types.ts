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
  /** Mask the value on screen and skip expression preview. Stored in workflow config. */
  secret?: boolean;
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
  /** Present when this definition was built from a user-made custom API node. */
  customDef?: CustomNodeDef;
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
  /** stop: end the run. continue: pass items on with an error field. errorOutput: send items to the Error port. */
  onError?: 'stop' | 'continue' | 'errorOutput';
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
  /** Embedded definition for a user-made custom API node (`custom.<id>`). */
  customDef?: CustomNodeDef;
  /** Mock output items used only by manual and test runs. Live runs ignore this. */
  pinnedData?: Item[];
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
  /** BCP 47 language tag for dates and numbers, for example de-DE. Blank means the runtime default. */
  locale?: string;
  errorMode?: 'stop' | 'continue';
  /** Workflow to run when this one fails. */
  errorWorkflowId?: string;
  /** Stop the whole workflow after this many milliseconds. Missing or 0 means no limit. */
  timeoutMs?: number;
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
  /** Folder that holds this workflow. Missing or null means unfiled. */
  folderId?: string | null;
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
  folderId?: string | null;
}

/** A local folder that groups saved workflows. */
export interface WorkflowFolder {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

/* --------------------------- Custom API nodes -------------------------- */

export type CustomNodeMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type CustomNodeAuth = 'none' | 'bearer' | 'header' | 'basic';
export type CustomNodeContentType = 'json' | 'form' | 'none';
export type CustomNodeFieldType = 'text' | 'textarea' | 'number' | 'boolean' | 'json' | 'select';

export interface CustomNodeFieldDef {
  key: string;
  label: string;
  type?: CustomNodeFieldType;
  defaultValue?: string | number | boolean;
  placeholder?: string;
  help?: string;
  required?: boolean;
  options?: string[];
}

/**
 * A user-made node for any HTTP API. Saved definitions live in the local
 * workspace and a copy is embedded in each workflow node (`customDef`) so
 * exported workflows keep working.
 */
export interface CustomNodeDef {
  /** Slug used in the node type: `custom.<id>`. */
  id: string;
  name: string;
  description: string;
  method: CustomNodeMethod;
  /** Full URL template. Supports `{fieldKey}` placeholders and `{{ expressions }}`. */
  url: string;
  /** JSON object text. Values support `{fieldKey}` and `{{ expressions }}`. */
  headers?: string;
  /** JSON object text, appended as query parameters. */
  query?: string;
  /** Body template. JSON object text for json/form, or empty. */
  body?: string;
  contentType?: CustomNodeContentType;
  auth?: CustomNodeAuth;
  /** Header name for `auth: 'header'`. Defaults to X-API-Key. */
  authHeader?: string;
  /** Dotted path in the JSON response. Arrays become one item per entry. */
  resultKey?: string;
  fields: CustomNodeFieldDef[];
  createdAt?: string;
  updatedAt?: string;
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
  /** True when the step returned pinned test data and did not run its node. */
  pinned?: boolean;
  /** True when the step failed and its items went to the error output instead of stopping the run. */
  routedToError?: boolean;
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

/** Automatic run-history cleanup settings. */
export interface RetentionSettings {
  /** Keep at most this many runs (oldest are removed first). */
  maxRuns: number;
  /** Delete runs older than this many days, or null to keep them forever. */
  maxAgeDays: number | null;
}

export const DEFAULT_RETENTION: RetentionSettings = { maxRuns: 500, maxAgeDays: null };
export const RETENTION_MIN_RUNS = 10;
export const RETENTION_MAX_RUNS = 5000;
export const RETENTION_MAX_AGE_DAYS = 3650;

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

export type ApiKeyScope = 'read' | 'run' | 'write';

export const API_KEY_SCOPES: readonly ApiKeyScope[] = ['read', 'run', 'write'];

export interface ApiKeyMeta {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt?: string;
  /** Scopes the key may use. Legacy keys without stored scopes get all three. */
  scopes: ApiKeyScope[];
  /** ISO time after which the key stops working, or null when it never expires. */
  expiresAt: string | null;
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
  /** Use pinned node output instead of running nodes. Defaults to true for manual/test runs only; live modes and API v1 set false. */
  allowPinnedData?: boolean;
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
  /** Server data directory for the File node. Server edition only. */
  dataDir?: string;
}

export interface RunResult {
  execution: Execution;
}
