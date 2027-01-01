import type { CredentialMeta, Execution, Item, StepRun, Workflow, WorkflowNode } from '../../shared/types';

/** Props passed by the builder canvas to the node inspector. */
export interface InspectorProps {
  node: WorkflowNode | null;
  workflow: Workflow;
  credentials: CredentialMeta[];
  /** Step result for the selected node from the latest run, if any. */
  latestStep?: StepRun | null;
  isTesting?: boolean;
  onChangeNode: (nodeId: string, patch: Partial<WorkflowNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onClose: () => void;
  onTestStep: (nodeId: string) => void;
  onChangeWorkflow: (patch: Partial<Workflow>) => void;
  onOpenConnections: () => void;
}

/** Props passed by the builder canvas to the run log drawer. */
export interface RunPanelProps {
  open: boolean;
  workflow: Workflow;
  execution: Execution | null;
  running: boolean;
  error?: string | null;
  focusNodeId?: string | null;
  onSelectNode: (nodeId: string) => void;
  onClose: () => void;
  onRunAgain: () => void;
  /** Pin or unpin a node's mock output. Pass null to unpin. */
  onPinNode?: (nodeId: string, items: Item[] | null) => void;
}
