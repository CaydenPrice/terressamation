import type { LucideIcon } from 'lucide-react';
import {
  ArrowUpDown,
  Bug,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Check,
  CircleDot,
  Cloud,
  CloudSun,
  Contact,
  CreditCard,
  FileSpreadsheet,
  FolderOpen,
  GitBranch,
  HardDrive,
  Inbox,
  Kanban,
  LifeBuoy,
  ListChecks,
  ListTodo,
  Mail,
  Megaphone,
  Newspaper,
  NotebookPen,
  Phone,
  Send,
  ShoppingBag,
  Users,
  Video,
  CircleSlash,
  ClipboardList,
  Clock3,
  Code2,
  CopyCheck,
  FileJson,
  Filter,
  Fingerprint,
  GitFork,
  Globe,
  Languages,
  ListTree,
  LoaderCircle,
  Merge,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
  MousePointerClick,
  PackageOpen,
  Reply,
  ScanText,
  ScrollText,
  SlidersHorizontal,
  Slice,
  SmilePlus,
  Sparkles,
  Split,
  Table2,
  Tags,
  Timer,
  TriangleAlert,
  Webhook,
  Workflow,
  Binary,
  KeyRound,
  Link2,
  Type,
  Regex,
  Calculator,
  List,
  Table,
  Minimize2,
  Rss,
  FileText,
  EyeOff,
  FileCheck2,
  FileDiff,
  FileCode2,
  Rows3,
} from 'lucide-react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { WorkflowNode } from '../../shared/types';
import { CATEGORY_META, describeNode, getNodeDefFor, getNodeOutputs } from '../../shared/catalog';

export type RunStatus = 'success' | 'error' | 'skipped' | 'running';

export interface TerressamationNodeData extends Record<string, unknown> {
  domain: WorkflowNode;
  runStatus?: RunStatus;
}

export type TerressamationFlowNode = Node<TerressamationNodeData, 'terressamation'>;

/** Lucide icons keyed by the names used in shared/catalog.ts. */
export const NODE_ICONS: Record<string, LucideIcon> = {
  MousePointerClick,
  Webhook,
  CalendarClock,
  Sparkles,
  ScrollText,
  Tags,
  ScanText,
  SmilePlus,
  Languages,
  GitFork,
  Filter,
  Split,
  Globe,
  SlidersHorizontal,
  Code2,
  Merge,
  Timer,
  ListTree,
  PackageOpen,
  Slice,
  ArrowUpDown,
  CopyCheck,
  FileJson,
  MessageSquare,
  MessageCircle,
  ClipboardList,
  MessagesSquare,
  Clock3,
  Fingerprint,
  Table2,
  Workflow,
  Reply,
  CalendarDays,
  CalendarRange,
  Mail,
  Inbox,
  FileSpreadsheet,
  HardDrive,
  ListTodo,
  Contact,
  Users,
  NotebookPen,
  Kanban,
  ListChecks,
  GitBranch,
  CircleDot,
  Bug,
  Megaphone,
  Cloud,
  LifeBuoy,
  Send,
  Phone,
  FolderOpen,
  Video,
  CloudSun,
  Newspaper,
  CreditCard,
  ShoppingBag,
  Binary,
  KeyRound,
  Link2,
  Type,
  Regex,
  Calculator,
  List,
  Table,
  Minimize2,
  Rss,
  FileText,
  EyeOff,
  FileCheck2,
  FileDiff,
  FileCode2,
  Rows3,
};

export function nodeIconFor(name: string | undefined): LucideIcon {
  return (name && NODE_ICONS[name]) || Sparkles;
}

const STATUS_META: Record<
  RunStatus,
  { label: string; title: string; icon: LucideIcon }
> = {
  success: { label: '', title: 'Step succeeded', icon: Check },
  error: { label: 'Error', title: 'Step failed', icon: TriangleAlert },
  skipped: { label: 'Skipped', title: 'Step was skipped', icon: CircleSlash },
  running: { label: 'Running', title: 'Step is running', icon: LoaderCircle },
};

/**
 * Index-card style workflow node. Handles are real React Flow handles with
 * explicit port ids so branches and merges connect correctly.
 */
export function FlowNode({ data, selected, isConnectable }: NodeProps<TerressamationFlowNode>) {
  const node = data.domain;
  const def = getNodeDefFor(node);
  const runStatus = data.runStatus;
  const inputs = def?.inputs ?? [];
  const outputs = getNodeOutputs(node, def);
  const multiIn = inputs.length > 1;
  const multiOut = outputs.length > 1;
  const Icon = nodeIconFor(def?.icon);
  const category = def ? CATEGORY_META[def.category] : null;
  const status = runStatus ? STATUS_META[runStatus] : null;
  const StatusIcon = status?.icon;

  if (node.type === 'core.note') {
    const noteText = String(node.config?.text ?? '').trim();
    const colorValue = String(node.config?.color ?? 'yellow');
    const noteColor = ['yellow', 'pink', 'blue', 'green'].includes(colorValue) ? colorValue : 'yellow';
    const firstLine = noteText.split(/\r?\n/)[0]?.trim().slice(0, 80) || 'Sticky note';
    return (
      <div
        className={[
          'flow-node',
          'flow-note',
          `flow-note--${noteColor}`,
          selected ? 'is-selected' : '',
          node.disabled ? 'is-disabled' : '',
          noteText ? '' : 'is-empty',
        ]
          .filter(Boolean)
          .join(' ')}
        data-node-id={node.id}
        data-node-type={node.type}
        role="note"
        aria-label={`Sticky note: ${firstLine}`}
        title={node.name || 'Sticky note'}
      >
        <span className="flow-note-fold" aria-hidden="true" />
        <div className="flow-note-text">{noteText || 'Write a note in the Inspector.'}</div>
        <span className="flow-note-label">{node.name || 'Sticky note'}</span>
      </div>
    );
  }

  return (
    <div
      className={[
        'flow-node',
        `accent-${def?.accent ?? 'ink'}`,
        selected ? 'is-selected' : '',
        runStatus ? `run-${runStatus}` : '',
        node.disabled ? 'is-disabled' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-node-id={node.id}
      data-node-type={node.type}
    >
      {!multiIn && inputs.length === 1 && (
        <Handle
          type="target"
          position={Position.Left}
          id={inputs[0].id}
          isConnectable={isConnectable}
          className="flow-handle flow-handle-single"
          aria-label={`${node.name} input`}
        />
      )}
      {!multiOut && outputs.length === 1 && (
        <Handle
          type="source"
          position={Position.Right}
          id={outputs[0].id}
          isConnectable={isConnectable}
          className="flow-handle flow-handle-single"
          aria-label={`${node.name} output`}
        />
      )}

      <div className="flow-node-head">
        <span className="flow-node-icon" aria-hidden="true">
          <Icon size={19} strokeWidth={2.05} />
        </span>
        <div className="flow-node-headtext">
          <span className="flow-node-cat">{category?.label.replace(/s$/, '') ?? 'Step'}</span>
          {def?.trigger && <span className="flow-node-entry">Entry point</span>}
        </div>
        {status && StatusIcon && (
          <span
            className={`flow-status flow-status-${runStatus}`}
            title={status.title}
            aria-label={status.title}
          >
            <StatusIcon
              size={13}
              strokeWidth={2.4}
              className={runStatus === 'running' ? 'flow-status-spin' : undefined}
              aria-hidden="true"
            />
            {status.label && <span>{status.label}</span>}
          </span>
        )}
      </div>

      <div className="flow-node-title">
        <span>{node.name}</span>
        {node.disabled && <span className="flow-node-off">Paused</span>}
      </div>
      <div className="flow-node-summary">{def ? describeNode(node) : 'Unknown node type'}</div>

      {multiIn && (
        <div className="flow-ports flow-ports-in" aria-label="Inputs">
          {inputs.map((port) => (
            <div className="flow-port-row" key={port.id}>
              <Handle
                type="target"
                position={Position.Left}
                id={port.id}
                isConnectable={isConnectable}
                className="flow-handle"
                aria-label={`${node.name} ${port.label}`}
              />
              <span className="flow-port-label">{port.label}</span>
            </div>
          ))}
        </div>
      )}

      {multiOut && (
        <div className="flow-ports flow-ports-out" aria-label="Outputs">
          {outputs.map((port) => (
            <div className={`flow-port-row${port.id === 'error' ? ' is-error' : ''}`} key={port.id}>
              <span className="flow-port-label">{port.label}</span>
              <Handle
                type="source"
                position={Position.Right}
                id={port.id}
                isConnectable={isConnectable}
                className="flow-handle"
                aria-label={`${node.name} ${port.label} output`}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
