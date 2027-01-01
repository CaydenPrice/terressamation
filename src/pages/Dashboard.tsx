import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  Heart,
  HeartHandshake,
  History,
  Inbox,
  Layers,
  Library,
  Loader2,
  MessagesSquare,
  MousePointerClick,
  Pencil,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  Webhook,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type { ExecutionSummary, Workflow, WorkflowFolder, WorkflowTemplate } from '../../shared/types';
import { NODE_TYPES, getNodeType } from '../../shared/catalog';
import { AppShell } from '../components/AppShell';
import { ImportWorkflowButton } from '../components/ImportWorkflowButton';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { collectWorkflowTags, filterWorkflowsByTag, sanitizeTags } from '../lib/workflowTags';
import { MiniFlow } from '../components/home/MiniFlow';
import { TemplateCard } from '../components/home/TemplateCard';
import { IconForName } from '../components/home/icons';
import { useAppStore } from '../store/appStore';
import { HOW_TO_STEPS } from '../lib/howTo';
import { BROWSER_EDITION } from '../lib/edition';
import { downloadExportFile, prepareWorkflowExport, type PreparedWorkflowExport } from '../lib/download';
import { ExportSecretWarningModal } from '../components/ExportSecretWarningModal';
import { publicTriggerRoute, triggerPublicPaths } from '../lib/runLinks';
import { SPONSOR_CTA_LABEL, SPONSOR_OFFER_URL, safeExternalUrl, sponsorBoard } from '../lib/sponsors';
import {
  formatDuration,
  formatRelativeTime,
  greeting,
  workflowTriggerLabel,
} from '../lib/workflow';
import '../styles/home.css';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'to',
  'for',
  'of',
  'in',
  'on',
  'with',
  'me',
  'my',
  'that',
  'this',
  'when',
  'into',
  'from',
  'is',
  'it',
  'i',
  'want',
  'need',
  'build',
  'make',
  'create',
  'workflow',
  'workflows',
  'automation',
  'automations',
  'automate',
  'please',
  'new',
  'every',
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

function fuzzyHit(query: string, candidate: string): boolean {
  if (query === candidate) return true;
  if (query.length >= 5 && candidate.startsWith(query.slice(0, 5))) return true;
  if (candidate.length >= 5 && query.startsWith(candidate.slice(0, 5))) return true;
  return false;
}

/** Match a plain-language prompt to the closest ready-made blueprint. */
function matchTemplate(query: string, templates: WorkflowTemplate[]): WorkflowTemplate | null {
  const queryWords = words(query);
  if (queryWords.length === 0) return null;
  let best: { template: WorkflowTemplate; score: number } | null = null;

  for (const template of templates) {
    const nameWords = words(template.name);
    const promptWords = words((template.prompts ?? []).join(' '));
    const categoryWords = words(template.category);
    const supportWords = words(
      `${template.description} ${template.nodes.map((node) => node.name).join(' ')}`,
    );
    let score = 0;
    for (const queryWord of queryWords) {
      if (nameWords.some((candidate) => fuzzyHit(queryWord, candidate))) score += 4;
      if (promptWords.some((candidate) => fuzzyHit(queryWord, candidate))) score += 4;
      if (categoryWords.some((candidate) => fuzzyHit(queryWord, candidate))) score += 3;
      if (supportWords.some((candidate) => fuzzyHit(queryWord, candidate))) score += 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { template, score };
  }

  return best && best.score >= 3 ? best.template : null;
}

function workflowNameFromPrompt(text: string): string {
  const cleaned = text
    .trim()
    .replace(/^please\s+/i, '')
    .replace(
      /^(build|make|create)\s+(me\s+)?(a\s+|an\s+)?(workflow|automation|flow)\s*(that|to|which)?\s*/i,
      '',
    )
    .replace(/[.!?]+$/, '')
    .trim();
  const base = cleaned || text.trim() || 'New workflow';
  const upper = base.charAt(0).toUpperCase() + base.slice(1);
  return upper.length > 56 ? `${upper.slice(0, 55).trimEnd()}…` : upper;
}

const MODE_LABEL: Record<ExecutionSummary['mode'], string> = {
  manual: 'Manual',
  webhook: 'Webhook',
  schedule: 'Schedule',
  test: 'Test',
  form: 'Form',
  chat: 'Chat',
  error: 'Error handler',
};

const HOW_TO_ICONS = [Library, MousePointerClick, Play, Globe];
const HOW_TO_ACCENTS = ['coral', 'iris', 'amber', 'teal'];

const HERO_LINE_ONE = ['Automate', 'the', 'busywork.'];
const HERO_LINE_TWO = ['Amplify', 'the', 'thinking.'];
const HERO_USES = [
  'support triage',
  'lead scoring',
  'invoice checks',
  'daily briefs',
  'review replies',
  'meeting recaps',
];

function StatCard({
  icon,
  label,
  value,
  note,
  tint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  note: string;
  tint: string;
}) {
  return (
    <div className="stat-card">
      <span className={`stat-icon stat-icon--${tint}`} aria-hidden="true">
        {icon}
      </span>
      <div className="stat-copy">
        <span className="stat-label">{label}</span>
        <strong className="stat-value">{value}</strong>
        <span className="stat-note">{note}</span>
      </div>
    </div>
  );
}

function HeroArt() {
  const nodes: {
    style: CSSProperties;
    icon: string;
    label: string;
    sub: string;
    accent: string;
  }[] = [
    {
      style: { left: '1.5%', top: '36.1%', width: '21.5%', height: '27%' },
      icon: 'MousePointerClick',
      label: 'New lead',
      sub: 'trigger',
      accent: 'coral',
    },
    {
      style: { left: '26%', top: '36.1%', width: '21.5%', height: '27%' },
      icon: 'ScanText',
      label: 'Read lead',
      sub: 'AI extract',
      accent: 'iris',
    },
    {
      style: { left: '50.5%', top: '36.1%', width: '21.5%', height: '27%' },
      icon: 'GitFork',
      label: 'Big enough?',
      sub: 'IF',
      accent: 'amber',
    },
    {
      style: { left: '75%', top: '9%', width: '21.5%', height: '27%' },
      icon: 'Sparkles',
      label: 'Draft reply',
      sub: 'AI agent',
      accent: 'iris',
    },
    {
      style: { left: '75%', top: '63.1%', width: '21.5%', height: '27%' },
      icon: 'SlidersHorizontal',
      label: 'Nurture',
      sub: 'edit fields',
      accent: 'teal',
    },
  ];

  return (
    <div className="hero-art" aria-hidden="true">
      <span className="hero-art-orb" />
      <span className="hero-art-dots" />
      <span className="hero-art-ring" />

      <div className="hero-board">
        <div className="hero-board-bar">
          <span className="hero-board-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="hero-board-title">Lead qualifier</span>
          <span className="hero-board-live">
            <i />
            Live
          </span>
        </div>
        <div className="hero-board-canvas">
          <svg viewBox="0 0 432 244" preserveAspectRatio="none">
            <path className="hero-edge" d="M 99.4 121 C 104 121 107 121 112.3 121" />
            <path className="hero-edge" d="M 205.2 121 C 210 121 213 121 218.2 121" />
            <path className="hero-edge hero-edge--lime" d="M 311.1 121 C 318 121 318 55 324 55" />
            <path className="hero-edge hero-edge--muted" d="M 311.1 121 C 318 121 318 187 324 187" />
            <circle className="hero-edge-dot" cx="100.6" cy="121" r="2.4" />
            <circle className="hero-edge-dot" cx="206.4" cy="121" r="2.4" />
            <circle className="hero-edge-dot" cx="312.3" cy="121" r="2.4" />
          </svg>
          <span className="hero-branch-label hero-branch-label--yes">true</span>
          <span className="hero-branch-label hero-branch-label--no">else</span>

          {nodes.map((node) => (
            <div
              key={node.label}
              className={`hero-node mini-accent-${node.accent}`}
              style={node.style}
            >
              <span className="hero-node-icon">
                <IconForName name={node.icon} size={13} strokeWidth={2.3} />
              </span>
              <span className="hero-node-copy">
                <strong>{node.label}</strong>
                <small>{node.sub}</small>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="hero-chip hero-chip--run">
        <span className="hero-chip-icon hero-chip-icon--success">
          <Check size={15} strokeWidth={3} />
        </span>
        <span className="hero-chip-copy">
          <strong>Run succeeded</strong>
          <small>All 5 steps · 0.6 s</small>
        </span>
      </div>

      <div className="hero-chip hero-chip--ai">
        <span className="hero-chip-icon hero-chip-icon--iris">
          <Sparkles size={15} strokeWidth={2.4} />
        </span>
        <span className="hero-chip-copy">
          <strong>Demo AI ready</strong>
          <small>No key needed to start</small>
        </span>
      </div>
    </div>
  );
}

function WorkflowCard({
  workflow,
  folders,
  busy,
  moving,
  confirming,
  onAskDelete,
  onCancelDelete,
  onDuplicate,
  onDelete,
  onDownload,
  onMove,
}: {
  workflow: Workflow;
  folders: WorkflowFolder[];
  busy: boolean;
  moving: boolean;
  confirming: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDownload: () => void;
  onMove: (folderId: string | null) => void;
}) {
  const trigger = workflow.nodes.find((node) => getNodeType(node.type)?.trigger);
  const triggerDef = trigger ? getNodeType(trigger.type) : undefined;
  const cardTags = sanitizeTags(workflow.tags);
  const livePaths = workflow.active ? triggerPublicPaths(workflow) : { forms: [], chats: [], webhooks: [] };
  const liveLinkCount = livePaths.forms.length + livePaths.chats.length + livePaths.webhooks.length;
  const description =
    workflow.description?.trim() ||
    `${workflow.nodes.length} step${workflow.nodes.length === 1 ? '' : 's'} ready to shape. Open it and make it yours.`;

  return (
    <article className={`wf-card ${confirming ? 'wf-card--confirming' : ''}`.trim()}>
      <Link to={`/workflows/${workflow.id}`} className="wf-open" aria-label={`Open workflow ${workflow.name}`}>
        <div className="wf-preview">
          <span className="wf-preview-top">
            <span className="wf-trigger-chip">
              <IconForName name={triggerDef?.icon ?? 'MousePointerClick'} size={12} strokeWidth={2.3} />
              {workflowTriggerLabel(workflow)}
            </span>
            <span className={`wf-status ${workflow.active ? 'wf-status--live' : 'wf-status--draft'}`}>
              <i />
              {workflow.active ? 'Live' : 'Draft'}
            </span>
          </span>
          <MiniFlow nodes={workflow.nodes} edges={workflow.edges} />
        </div>
        <div className="wf-body">
          <h3 className="wf-title">{workflow.name}</h3>
          <p className="wf-desc">{description}</p>
          {cardTags.length > 0 ? (
            <div className="wf-tags" aria-label={`Tags for ${workflow.name}`}>
              {cardTags.slice(0, 3).map((tag) => (
                <span className="wf-tag" key={tag}>
                  {tag}
                </span>
              ))}
              {cardTags.length > 3 ? (
                <span className="wf-tag wf-tag--more">+{cardTags.length - 3} more</span>
              ) : null}
            </div>
          ) : null}
        </div>
      </Link>

      {liveLinkCount > 0 ? (
        <div className="wf-try-row" role="group" aria-label={`Try live triggers for ${workflow.name}`}>
          <span className="wf-try-label">
            <Zap size={12} strokeWidth={2.4} aria-hidden="true" />
            Try it
          </span>
          <div className="wf-try-links">
            {livePaths.forms.map((path) => (
              <Link
                key={`form-${path}`}
                to={publicTriggerRoute('forms', path)}
                className="wf-try-link"
                aria-label={`Open live form ${path} for ${workflow.name}`}
                title={`/forms/${path}`}
              >
                <ClipboardList size={13} strokeWidth={2.2} aria-hidden="true" />
                Open form
              </Link>
            ))}
            {livePaths.chats.map((path) => (
              <Link
                key={`chat-${path}`}
                to={publicTriggerRoute('chats', path)}
                className="wf-try-link"
                aria-label={`Open live chat ${path} for ${workflow.name}`}
                title={`/chat/${path}`}
              >
                <MessagesSquare size={13} strokeWidth={2.2} aria-hidden="true" />
                Open chat
              </Link>
            ))}
            {livePaths.webhooks.map((path) => (
              <Link
                key={`webhook-${path}`}
                to={publicTriggerRoute('webhooks', path)}
                className="wf-try-link"
                aria-label={`Test live webhook ${path} for ${workflow.name}`}
                title={`/webhooks/${path}`}
              >
                <Webhook size={13} strokeWidth={2.2} aria-hidden="true" />
                Test webhook
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {folders.length > 0 ? (
        <div className="wf-folder-row">
          <Folder size={13} strokeWidth={2.2} aria-hidden="true" />
          <label className="sr-only" htmlFor={`wf-folder-${workflow.id}`}>
            Folder for {workflow.name}
          </label>
          <select
            id={`wf-folder-${workflow.id}`}
            className="wf-folder-select"
            value={workflow.folderId ?? ''}
            onChange={(event) => onMove(event.target.value || null)}
            disabled={busy || moving}
            aria-label={`Folder for ${workflow.name}`}
          >
            <option value="">No folder</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
          {moving ? <Loader2 className="tpl-spin" size={13} aria-hidden="true" /> : null}
        </div>
      ) : null}

      <div className="wf-foot">
        {confirming ? (
          <div className="wf-confirm" role="group" aria-label={`Delete ${workflow.name}?`}>
            <span>Delete this workflow?</span>
            <div className="wf-confirm-actions">
              <button type="button" className="wf-mini-btn wf-mini-btn--danger" onClick={onDelete} disabled={busy}>
                {busy ? <Loader2 className="tpl-spin" size={13} aria-hidden="true" /> : null}
                Delete
              </button>
              <button type="button" className="wf-mini-btn" onClick={onCancelDelete} disabled={busy}>
                Keep
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="wf-meta">
              <span>
                <Clock3 size={13} strokeWidth={2.2} aria-hidden="true" />
                {formatRelativeTime(workflow.updatedAt)}
              </span>
              <span className="wf-meta-sep" aria-hidden="true" />
              <span>
                {workflow.nodes.length} node{workflow.nodes.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="wf-actions">
              <button
                type="button"
                className="wf-icon-btn"
                onClick={onDownload}
                aria-label={`Download ${workflow.name}`}
                title="Download workflow JSON"
              >
                <Download size={15} strokeWidth={2.2} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="wf-icon-btn"
                onClick={onDuplicate}
                disabled={busy}
                aria-label={`Duplicate ${workflow.name}`}
                title="Duplicate workflow"
              >
                {busy ? <Loader2 className="tpl-spin" size={15} aria-hidden="true" /> : <Copy size={15} strokeWidth={2.2} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="wf-icon-btn wf-icon-btn--quiet-danger"
                onClick={onAskDelete}
                disabled={busy}
                aria-label={`Delete ${workflow.name}`}
                title="Delete workflow"
              >
                <Trash2 size={15} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}

function WorkflowSkeletons() {
  return (
    <>
      {[0, 1, 2].map((index) => (
        <div className="wf-card wf-skeleton" key={index} aria-hidden="true">
          <div className="wf-skeleton-preview skeleton" />
          <div className="wf-skeleton-body">
            <span className="skeleton wf-skeleton-line wf-skeleton-line--title" />
            <span className="skeleton wf-skeleton-line" />
            <span className="skeleton wf-skeleton-line wf-skeleton-line--short" />
          </div>
        </div>
      ))}
    </>
  );
}

function RunStatusIcon({ status }: { status: ExecutionSummary['status'] }) {
  return status === 'success' ? (
    <CheckCircle2 size={17} strokeWidth={2.3} aria-hidden="true" />
  ) : (
    <XCircle size={17} strokeWidth={2.3} aria-hidden="true" />
  );
}

export function Dashboard() {
  const navigate = useNavigate();
  const workflows = useAppStore((state) => state.workflows);
  const workflowsLoading = useAppStore((state) => state.workflowsLoading);
  const workflowsLoaded = useAppStore((state) => state.workflowsLoaded);
  const executions = useAppStore((state) => state.executions);
  const recentExecutions = useAppStore((state) => state.recentExecutions);
  const templates = useAppStore((state) => state.templates);
  const loadWorkflows = useAppStore((state) => state.loadWorkflows);
  const loadRecentExecutions = useAppStore((state) => state.loadRecentExecutions);
  const loadExecutions = useAppStore((state) => state.loadExecutions);
  const createWorkflow = useAppStore((state) => state.createWorkflow);
  const duplicateWorkflow = useAppStore((state) => state.duplicateWorkflow);
  const deleteWorkflow = useAppStore((state) => state.deleteWorkflow);
  const folders = useAppStore((state) => state.folders);
  const loadFolders = useAppStore((state) => state.loadFolders);
  const createFolder = useAppStore((state) => state.createFolder);
  const renameFolder = useAppStore((state) => state.renameFolder);
  const deleteFolder = useAppStore((state) => state.deleteFolder);
  const moveWorkflow = useAppStore((state) => state.moveWorkflow);
  const toast = useAppStore((state) => state.toast);

  const [creatingNew, setCreatingNew] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [promptBusy, setPromptBusy] = useState(false);
  const [usingTemplateId, setUsingTemplateId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [pendingExport, setPendingExport] = useState<PreparedWorkflowExport | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [pendingFolderDelete, setPendingFolderDelete] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const promptRef = useRef<HTMLInputElement>(null);
  const [heroUse, setHeroUse] = useState(0);

  const sponsorSlots = useMemo(() => sponsorBoard(), []);
  const openSponsorSlots = sponsorSlots.filter((slot) => slot === null).length;
  const now = useMemo(() => new Date(), []);
  const dateLabel = useMemo(
    () => now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
    [now],
  );

  useEffect(() => {
    void loadWorkflows();
    void loadFolders();
    void loadRecentExecutions();
    void loadExecutions();
  }, [loadWorkflows, loadFolders, loadRecentExecutions, loadExecutions]);

  // If the selected folder disappears, fall back to all workflows.
  useEffect(() => {
    if (folderFilter === 'all' || folderFilter === 'unfiled') return;
    if (!folders.some((folder) => folder.id === folderFilter)) setFolderFilter('all');
  }, [folders, folderFilter]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setInterval(() => {
      setHeroUse((index) => (index + 1) % HERO_USES.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, []);

  const featuredTemplates = useMemo(() => {
    const featured = templates.filter((template) => template.featured);
    return (featured.length > 0 ? featured : templates).slice(0, 4);
  }, [templates]);

  const examplePrompts = useMemo(() => {
    const picks = [
      'Triage support tickets',
      'Qualify inbound leads',
      'Summarize Hacker News every morning',
      'Turn articles into LinkedIn posts',
    ];
    const available = new Set(templates.flatMap((template) => template.prompts ?? []));
    return picks.filter((item) => available.has(item));
  }, [templates]);

  const sortedWorkflows = useMemo(
    () => [...workflows].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    [workflows],
  );

  const effectiveFolderFilter =
    folderFilter !== 'all' && folderFilter !== 'unfiled' && !folders.some((folder) => folder.id === folderFilter)
      ? 'all'
      : folderFilter;

  const workflowTags = useMemo(() => collectWorkflowTags(sortedWorkflows), [sortedWorkflows]);
  const effectiveTagFilter =
    tagFilter !== 'all' && !workflowTags.some((entry) => entry.tag.toLowerCase() === tagFilter.toLowerCase())
      ? 'all'
      : tagFilter;

  const visibleWorkflows = useMemo(() => {
    let list = sortedWorkflows;
    if (effectiveFolderFilter === 'unfiled') list = list.filter((workflow) => !workflow.folderId);
    else if (effectiveFolderFilter !== 'all') list = list.filter((workflow) => workflow.folderId === effectiveFolderFilter);
    return filterWorkflowsByTag(list, effectiveTagFilter);
  }, [sortedWorkflows, effectiveFolderFilter, effectiveTagFilter]);

  const unfiledCount = useMemo(
    () => sortedWorkflows.filter((workflow) => !workflow.folderId).length,
    [sortedWorkflows],
  );

  const showingAllWorkflows = effectiveFolderFilter === 'all' && effectiveTagFilter === 'all';
  const displayedWorkflows = showingAllWorkflows ? visibleWorkflows.slice(0, 6) : visibleWorkflows;

  const folderName = (id: string | null | undefined): string =>
    id ? folders.find((folder) => folder.id === id)?.name ?? 'folder' : 'No folder';

  async function handleCreateFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name || folderBusy) return;
    setFolderBusy(true);
    const folder = await createFolder(name);
    setFolderBusy(false);
    if (folder) {
      setNewFolderOpen(false);
      setNewFolderName('');
      toast(`Created folder “${folder.name}”.`, 'success');
    }
  }

  function startRenameFolder(folder: WorkflowFolder) {
    setPendingFolderDelete(null);
    setRenamingFolderId(folder.id);
    setRenameValue(folder.name);
  }

  async function handleRenameFolder(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const name = renameValue.trim();
    if (!name || folderBusy) return;
    const current = folders.find((folder) => folder.id === id);
    if (current && current.name === name) {
      setRenamingFolderId(null);
      return;
    }
    setFolderBusy(true);
    const folder = await renameFolder(id, name);
    setFolderBusy(false);
    if (folder) {
      setRenamingFolderId(null);
      setRenameValue('');
      toast(`Renamed folder to “${folder.name}”.`, 'success');
    }
  }

  async function handleDeleteFolder(id: string, name: string) {
    if (folderBusy) return;
    setFolderBusy(true);
    const ok = await deleteFolder(id);
    setFolderBusy(false);
    setPendingFolderDelete(null);
    if (ok) {
      if (effectiveFolderFilter === id) setFolderFilter('all');
      if (renamingFolderId === id) setRenamingFolderId(null);
      toast(`Deleted folder “${name}”. Workflows inside moved to No folder.`, 'success');
    }
  }

  async function handleMoveWorkflow(id: string, name: string, targetFolderId: string | null) {
    if (movingId) return;
    setMovingId(id);
    const updated = await moveWorkflow(id, targetFolderId);
    setMovingId(null);
    if (updated) {
      toast(`Moved “${name}” to “${folderName(targetFolderId)}”.`, 'success');
    }
  }

  const stats = useMemo(() => {
    const weekStart = Date.now() - WEEK_MS;
    const weekRuns = executions.filter((run) => new Date(run.startedAt).getTime() >= weekStart);
    const wins = weekRuns.filter((run) => run.status === 'success').length;
    return {
      active: workflows.filter((workflow) => workflow.active).length,
      total: workflows.length,
      weekRuns: weekRuns.length,
      successRate: weekRuns.length > 0 ? `${Math.round((wins / weekRuns.length) * 100)}%` : '—',
    };
  }, [workflows, executions]);

  const runsToShow = recentExecutions.slice(0, 4);

  async function handleNewWorkflow() {
    if (creatingNew) return;
    setCreatingNew(true);
    const workflow = await createWorkflow();
    setCreatingNew(false);
    if (workflow) navigate(`/workflows/${workflow.id}`);
  }

  async function handleUseTemplate(templateId: string, templateName?: string) {
    if (usingTemplateId) return;
    setUsingTemplateId(templateId);
    const workflow = await createWorkflow({ templateId });
    setUsingTemplateId(null);
    if (workflow) {
      toast(templateName ? `Started from ${templateName}. Every node is yours to edit.` : 'Template ready to edit.', 'success');
      navigate(`/workflows/${workflow.id}`);
    }
  }

  async function runPrompt(text: string) {
    const query = text.trim();
    if (!query || promptBusy) return;
    setPromptBusy(true);
    const match = matchTemplate(query, templates);
    let workflow: Workflow | null = null;
    if (match) {
      workflow = await createWorkflow({ templateId: match.id });
    } else {
      // No blueprint matched: still give a useful start. A Manual Trigger to run it
      // and a Sticky Note holding the goal so the idea is not lost.
      const name = workflowNameFromPrompt(query);
      const stamp = Math.random().toString(36).slice(2, 10);
      const triggerDef = getNodeType('trigger.manual');
      const noteDef = getNodeType('core.note');
      const nodes = [
        {
          id: `node_${stamp}_trigger`,
          type: 'trigger.manual',
          name: 'Manual Trigger',
          position: { x: 80, y: 160 },
          config: { ...(triggerDef?.defaults ?? {}) },
        },
        {
          id: `node_${stamp}_note`,
          type: 'core.note',
          name: 'Your goal',
          position: { x: 80, y: -40 },
          config: { ...(noteDef?.defaults ?? {}), text: `Goal: ${query}` },
        },
      ];
      workflow = await createWorkflow({
        name,
        description: `Draft from prompt: ${query}`,
        workflow: { name, description: `Draft from prompt: ${query}`, nodes, edges: [] },
      });
    }
    setPromptBusy(false);
    if (!workflow) return;
    toast(
      match
        ? `Matched “${match.name}” and opened a fresh copy.`
        : 'No blueprint matched, so here is a draft with a trigger and your goal on a note.',
      match ? 'success' : 'info',
    );
    navigate(`/workflows/${workflow.id}`);
  }

  function handlePromptSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runPrompt(prompt);
  }

  async function handleDuplicate(id: string, name: string) {
    if (busyId) return;
    setBusyId(id);
    const copy = await duplicateWorkflow(id);
    setBusyId(null);
    if (copy) toast(`Duplicated “${name}”.`, 'success');
  }

  function handleDownloadWorkflow(workflow: Workflow) {
    const prepared = prepareWorkflowExport(workflow, 'terressamation', { filenameStyle: 'card' });
    if (prepared.warnings.length > 0) {
      setPendingExport(prepared);
      return;
    }
    downloadExportFile(prepared.json, prepared.filename);
  }

  function handleConfirmExport() {
    const pending = pendingExport;
    setPendingExport(null);
    if (pending) downloadExportFile(pending.json, pending.filename);
  }

  async function handleDelete(id: string, name: string) {
    if (busyId) return;
    setBusyId(id);
    const ok = await deleteWorkflow(id);
    setBusyId(null);
    setPendingDelete(null);
    if (ok) toast(`Deleted “${name}”.`, 'success');
  }

  return (
    <AppShell active="studio">
      <div className="home-page dash-page">
        {/* Hero */}
        <section className="dash-hero" aria-labelledby="dash-title">
          <div className="dash-hero-copy">
            <p className="hero-eyebrow">
              <span className="hero-eyebrow-mark" aria-hidden="true" />
              {greeting(now)}, builder
              <span className="hero-eyebrow-sep" aria-hidden="true">
                /
              </span>
              <span className="hero-eyebrow-date">{dateLabel}</span>
            </p>

            <h1 className="hero-title" id="dash-title">
              {HERO_LINE_ONE.map((word, index) => (
                <Fragment key={word}>
                  <span className="hero-word" style={{ '--i': index } as CSSProperties}>
                    <span className="hero-word-inner">{word}</span>
                  </span>{' '}
                </Fragment>
              ))}
              <br />
              <em>
                <span className="hero-hl">
                  {HERO_LINE_TWO.map((word, index) => (
                    <Fragment key={word}>
                      <span
                        className="hero-word"
                        style={{ '--i': index + HERO_LINE_ONE.length } as CSSProperties}
                      >
                        <span className="hero-word-inner">{word}</span>
                      </span>
                      {index < HERO_LINE_TWO.length - 1 ? ' ' : null}
                    </Fragment>
                  ))}
                </span>
              </em>
            </h1>

            <p className="hero-rotator">
              <span className="hero-rotator-label">Use it for</span>
              <span className="hero-rotator-window" aria-live="off">
                <span key={HERO_USES[heroUse]} className="hero-rotator-word">
                  {HERO_USES[heroUse]}
                </span>
              </span>
            </p>

            <p className="hero-sub">
              {BROWSER_EDITION
                ? 'Build AI workflows on a visual canvas. Run them free, right in your browser. Local webhooks, forms, chat, schedules, API keys, and saved provider keys all stay in this browser. No account, no install, no paywall between you and your logs.'
                : 'Build AI workflows on a visual canvas. Run them free, on your own machine. No account, no seat limits, no paywall between you and your logs.'}
            </p>

            <div className="hero-ctas">
              <button type="button" className="d-btn d-btn--primary d-btn--lg" onClick={handleNewWorkflow} disabled={creatingNew}>
                {creatingNew ? (
                  <Loader2 className="tpl-spin" size={18} strokeWidth={2.4} aria-hidden="true" />
                ) : (
                  <Plus size={18} strokeWidth={2.6} aria-hidden="true" />
                )}
                {creatingNew ? 'Opening canvas…' : 'New workflow'}
              </button>
              <Link to="/templates" className="d-btn d-btn--outline d-btn--lg">
                Browse templates
                <ArrowRight size={17} strokeWidth={2.3} aria-hidden="true" />
              </Link>
            </div>

            <ul className="hero-trust" aria-label="Why Terressamation">
              <li>
                <Check size={14} strokeWidth={2.8} aria-hidden="true" />
                Always free · MIT
              </li>
              <li>
                <Check size={14} strokeWidth={2.8} aria-hidden="true" />
                {BROWSER_EDITION ? 'Runs in your browser' : 'Self-hosted'}
              </li>
              <li>
                <Check size={14} strokeWidth={2.8} aria-hidden="true" />
                {NODE_TYPES.length} node types
              </li>
            </ul>
          </div>

          <HeroArt />
        </section>

        {/* Prompt starter */}
        <section className="prompt-panel" aria-labelledby="prompt-title">
          <div className="prompt-head">
            <span className="prompt-icon" aria-hidden="true">
              <Sparkles size={18} strokeWidth={2.3} />
            </span>
            <div>
              <span className="prompt-kicker">Start with a prompt</span>
              <h2 id="prompt-title">Describe it. We&apos;ll wire the first draft.</h2>
            </div>
          </div>

          <form className="prompt-form" onSubmit={handlePromptSubmit}>
            <label className="sr-only" htmlFor="prompt-input">
              Describe your automation
            </label>
            <div className="prompt-input-wrap">
              <Sparkles size={17} strokeWidth={2.1} className="prompt-input-icon" aria-hidden="true" />
              <input
                ref={promptRef}
                id="prompt-input"
                className="prompt-input"
                type="text"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="e.g. Triage support tickets and draft replies…"
                autoComplete="off"
              />
            </div>
            <button type="submit" className="prompt-submit" disabled={promptBusy || !prompt.trim()}>
              {promptBusy ? (
                <Loader2 className="tpl-spin" size={17} strokeWidth={2.5} aria-hidden="true" />
              ) : (
                <ArrowRight size={17} strokeWidth={2.6} aria-hidden="true" />
              )}
              {promptBusy ? 'Matching…' : 'Find my start'}
            </button>
          </form>

          <div className="prompt-foot">
            <span className="prompt-note">
              Matches your words to a ready-made blueprint. Every step stays editable.
            </span>
            {examplePrompts.length > 0 ? (
              <div className="prompt-chips" aria-label="Example prompts">
                {examplePrompts.map((example) => (
                  <button
                    key={example}
                    type="button"
                    className="prompt-chip"
                    onClick={() => {
                      setPrompt(example);
                      void runPrompt(example);
                    }}
                    disabled={promptBusy}
                  >
                    {example}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        {/* Stats */}
        <section className="stats-strip" aria-label="Studio overview">
          <StatCard
            icon={<Zap size={18} strokeWidth={2.2} />}
            label="Active workflows"
            value={workflowsLoaded ? String(stats.active) : '—'}
            note={`${stats.total} total in your studio`}
            tint="lime"
          />
          <StatCard
            icon={<TrendingUp size={18} strokeWidth={2.2} />}
            label="Runs this week"
            value={String(stats.weekRuns)}
            note="All history stays free"
            tint="teal"
          />
          <StatCard
            icon={<CheckCircle2 size={18} strokeWidth={2.2} />}
            label="Success rate"
            value={stats.successRate}
            note={stats.weekRuns > 0 ? 'Across this week’s runs' : 'Run a workflow to see'}
            tint="iris"
          />
          <StatCard
            icon={<Layers size={18} strokeWidth={2.2} />}
            label="Node types"
            value={String(NODE_TYPES.length)}
            note="AI, logic, data & actions"
            tint="amber"
          />
        </section>

        {/* Always free */}
        <section className="free-band" aria-labelledby="free-title">
          <div className="free-band-copy">
            <span className="free-band-tag">
              <Heart size={12} strokeWidth={2.6} aria-hidden="true" />
              Always free
            </span>
            <h2 id="free-title">
              Free forever. <em>No asterisk.</em>
            </h2>
            <p>
              Every node, every run, and every log stays free. No paid tier, no seat limits, no
              account, and no license key. Terressamation is open source under the MIT license, and your
              data stays on your machine.
            </p>
          </div>
          <ul className="free-band-points" aria-label="What always free means">
            <li>
              <Check size={14} strokeWidth={2.8} aria-hidden="true" />
              No paid tier or license key
            </li>
            <li>
              <Check size={14} strokeWidth={2.8} aria-hidden="true" />
              Unlimited workflows and runs
            </li>
            <li>
              <Check size={14} strokeWidth={2.8} aria-hidden="true" />
              Full run history and step logs
            </li>
            <li>
              <Check size={14} strokeWidth={2.8} aria-hidden="true" />
              All {NODE_TYPES.length} node types included
            </li>
          </ul>
        </section>

        {/* Recent workflows */}
        <section className="dash-section" aria-labelledby="recent-title">
          <div className="section-head">
            <div>
              <p className="section-eyebrow">Your studio</p>
              <h2 className="section-title" id="recent-title">
                Recent workflows
                {workflows.length > 0 ? (
                  <span className="count-pill">
                    {showingAllWorkflows ? workflows.length : visibleWorkflows.length}
                  </span>
                ) : null}
              </h2>
            </div>
            <div className="ie-dash-actions">
              <ImportWorkflowButton variant="ghost" label="Import JSON" className="ie-dash-import" />
              <button type="button" className="section-link section-link--button" onClick={handleNewWorkflow} disabled={creatingNew}>
                <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
                New workflow
              </button>
            </div>
          </div>

          <PrivacyNotice compact />

          {workflows.length > 0 || folders.length > 0 ? (
            <div className="wf-folders">
              <div className="wf-folder-chips" role="group" aria-label="Filter workflows by folder">
                <button
                  type="button"
                  className={`wf-folder-chip ${effectiveFolderFilter === 'all' ? 'is-active' : ''}`.trim()}
                  aria-pressed={effectiveFolderFilter === 'all'}
                  onClick={() => setFolderFilter('all')}
                >
                  <FolderOpen size={14} strokeWidth={2.2} aria-hidden="true" />
                  All workflows
                  <span className="wf-folder-count">{sortedWorkflows.length}</span>
                </button>

                {folders.map((folder) => {
                  const count = sortedWorkflows.filter((workflow) => workflow.folderId === folder.id).length;
                  if (renamingFolderId === folder.id) {
                    return (
                      <form
                        key={folder.id}
                        className="wf-folder-inline"
                        onSubmit={(event) => void handleRenameFolder(event, folder.id)}
                      >
                        <input
                          className="wf-folder-input"
                          value={renameValue}
                          onChange={(event) => setRenameValue(event.target.value)}
                          maxLength={60}
                          autoFocus
                          aria-label={`Rename folder ${folder.name}`}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') setRenamingFolderId(null);
                          }}
                        />
                        <button type="submit" className="wf-folder-mini" disabled={folderBusy || !renameValue.trim()}>
                          Save
                        </button>
                        <button
                          type="button"
                          className="wf-folder-mini"
                          onClick={() => setRenamingFolderId(null)}
                          disabled={folderBusy}
                        >
                          Cancel
                        </button>
                      </form>
                    );
                  }
                  if (pendingFolderDelete === folder.id) {
                    return (
                      <span
                        key={folder.id}
                        className="wf-folder-confirm"
                        role="group"
                        aria-label={`Delete folder ${folder.name}?`}
                      >
                        <span>Delete folder? Workflows move to No folder.</span>
                        <button
                          type="button"
                          className="wf-folder-mini wf-folder-mini--danger"
                          onClick={() => void handleDeleteFolder(folder.id, folder.name)}
                          disabled={folderBusy}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className="wf-folder-mini"
                          onClick={() => setPendingFolderDelete(null)}
                          disabled={folderBusy}
                        >
                          Keep
                        </button>
                      </span>
                    );
                  }
                  const active = effectiveFolderFilter === folder.id;
                  return (
                    <span
                      key={folder.id}
                      className={`wf-folder-chip wf-folder-chip--managed ${active ? 'is-active' : ''}`.trim()}
                    >
                      <button
                        type="button"
                        className="wf-folder-pick"
                        aria-pressed={active}
                        onClick={() => setFolderFilter(folder.id)}
                        title={`Show workflows in ${folder.name}`}
                      >
                        <Folder size={14} strokeWidth={2.2} aria-hidden="true" />
                        <span className="wf-folder-label">{folder.name}</span>
                        <span className="wf-folder-count">{count}</span>
                      </button>
                      <button
                        type="button"
                        className="wf-folder-icon-btn"
                        aria-label={`Rename folder ${folder.name}`}
                        title="Rename folder"
                        onClick={() => startRenameFolder(folder)}
                      >
                        <Pencil size={12} strokeWidth={2.3} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="wf-folder-icon-btn wf-folder-icon-btn--danger"
                        aria-label={`Delete folder ${folder.name}`}
                        title="Delete folder"
                        onClick={() => {
                          setRenamingFolderId(null);
                          setPendingFolderDelete(folder.id);
                        }}
                      >
                        <X size={13} strokeWidth={2.4} aria-hidden="true" />
                      </button>
                    </span>
                  );
                })}

                {unfiledCount > 0 ? (
                  <button
                    type="button"
                    className={`wf-folder-chip ${effectiveFolderFilter === 'unfiled' ? 'is-active' : ''}`.trim()}
                    aria-pressed={effectiveFolderFilter === 'unfiled'}
                    onClick={() => setFolderFilter('unfiled')}
                  >
                    <Inbox size={14} strokeWidth={2.2} aria-hidden="true" />
                    No folder
                    <span className="wf-folder-count">{unfiledCount}</span>
                  </button>
                ) : null}

                {newFolderOpen ? (
                  <form className="wf-folder-inline" onSubmit={(event) => void handleCreateFolder(event)}>
                    <input
                      className="wf-folder-input"
                      value={newFolderName}
                      onChange={(event) => setNewFolderName(event.target.value)}
                      maxLength={60}
                      autoFocus
                      placeholder="Folder name"
                      aria-label="New folder name"
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          setNewFolderOpen(false);
                          setNewFolderName('');
                        }
                      }}
                    />
                    <button type="submit" className="wf-folder-mini" disabled={folderBusy || !newFolderName.trim()}>
                      Create
                    </button>
                    <button
                      type="button"
                      className="wf-folder-mini"
                      onClick={() => {
                        setNewFolderOpen(false);
                        setNewFolderName('');
                      }}
                      disabled={folderBusy}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button type="button" className="wf-folder-new" onClick={() => setNewFolderOpen(true)}>
                    <FolderPlus size={14} strokeWidth={2.2} aria-hidden="true" />
                    New folder
                  </button>
                )}
              </div>
              {workflowTags.length > 0 ? (
                <div className="wf-tag-filter">
                  <span className="wf-tag-filter-label" id="wf-tag-filter-label">
                    <Tag size={13} strokeWidth={2.3} aria-hidden="true" />
                    Filter by tag
                  </span>
                  <div
                    className="wf-tag-filter-chips"
                    role="group"
                    aria-labelledby="wf-tag-filter-label"
                  >
                    <button
                      type="button"
                      className={`wf-tag-filter-chip ${effectiveTagFilter === 'all' ? 'is-active' : ''}`.trim()}
                      aria-pressed={effectiveTagFilter === 'all'}
                      onClick={() => setTagFilter('all')}
                    >
                      All tags
                    </button>
                    {workflowTags.map(({ tag, count }) => {
                      const active = effectiveTagFilter.toLowerCase() === tag.toLowerCase() && effectiveTagFilter !== 'all';
                      return (
                        <button
                          type="button"
                          key={tag}
                          className={`wf-tag-filter-chip ${active ? 'is-active' : ''}`.trim()}
                          aria-pressed={active}
                          onClick={() => setTagFilter(tag)}
                        >
                          {tag}
                          <span className="wf-tag-filter-count">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {BROWSER_EDITION ? (
                <p className="wf-folders-note">
                  <ShieldCheck size={13} strokeWidth={2.2} aria-hidden="true" />
                  Saved in this browser only. Other people cannot see your work, and it is never sent to GitHub
                  or any server.
                </p>
              ) : null}
            </div>
          ) : null}

          {!workflowsLoaded && workflowsLoading ? (
            <div className="wf-grid" aria-busy="true" aria-label="Loading workflows">
              <WorkflowSkeletons />
            </div>
          ) : sortedWorkflows.length === 0 ? (
            <div className="wf-empty">
              <span className="wf-empty-icon" aria-hidden="true">
                <FilePlus2 size={26} strokeWidth={1.9} />
              </span>
              <div className="wf-empty-copy">
                <h3>Your canvas is clear.</h3>
                <p>Start with a blank workflow, or borrow a blueprint and make it yours.</p>
              </div>
              <div className="wf-empty-actions">
                <button type="button" className="d-btn d-btn--primary" onClick={handleNewWorkflow} disabled={creatingNew}>
                  <Plus size={17} strokeWidth={2.6} aria-hidden="true" />
                  New workflow
                </button>
                <Link to="/templates" className="d-btn d-btn--ghost">
                  Browse templates
                  <ArrowUpRight size={16} strokeWidth={2.3} aria-hidden="true" />
                </Link>
                <ImportWorkflowButton variant="ghost" label="Import JSON" className="ie-dash-import" />
              </div>
            </div>
          ) : effectiveTagFilter !== 'all' && visibleWorkflows.length === 0 ? (
            <div className="wf-empty wf-folder-empty">
              <span className="wf-empty-icon" aria-hidden="true">
                <Tag size={26} strokeWidth={1.9} />
              </span>
              <div className="wf-empty-copy">
                <h3>No workflows with this tag.</h3>
                <p>
                  No workflow in this view has the tag “{effectiveTagFilter}”. Clear the tag filter or pick another
                  tag.
                </p>
              </div>
              <div className="wf-empty-actions">
                <button type="button" className="d-btn d-btn--ghost" onClick={() => setTagFilter('all')}>
                  Clear tag filter
                </button>
                {effectiveFolderFilter !== 'all' ? (
                  <button type="button" className="d-btn d-btn--ghost" onClick={() => setFolderFilter('all')}>
                    Show all folders
                  </button>
                ) : null}
                <button type="button" className="d-btn d-btn--primary" onClick={handleNewWorkflow} disabled={creatingNew}>
                  <Plus size={17} strokeWidth={2.6} aria-hidden="true" />
                  New workflow
                </button>
              </div>
            </div>
          ) : effectiveFolderFilter !== 'all' && visibleWorkflows.length === 0 ? (
            <div className="wf-empty wf-folder-empty">
              <span className="wf-empty-icon" aria-hidden="true">
                <FolderOpen size={26} strokeWidth={1.9} />
              </span>
              <div className="wf-empty-copy">
                <h3>This folder is empty.</h3>
                <p>Pick this folder on a workflow card to move it here, or show every workflow.</p>
              </div>
              <div className="wf-empty-actions">
                <button type="button" className="d-btn d-btn--ghost" onClick={() => setFolderFilter('all')}>
                  Show all workflows
                </button>
                <button type="button" className="d-btn d-btn--primary" onClick={handleNewWorkflow} disabled={creatingNew}>
                  <Plus size={17} strokeWidth={2.6} aria-hidden="true" />
                  New workflow
                </button>
              </div>
            </div>
          ) : (
            <div className="wf-grid">
              {displayedWorkflows.map((workflow) => (
                <WorkflowCard
                  key={workflow.id}
                  workflow={workflow}
                  folders={folders}
                  busy={busyId === workflow.id}
                  moving={movingId === workflow.id}
                  confirming={pendingDelete === workflow.id}
                  onAskDelete={() => setPendingDelete(workflow.id)}
                  onCancelDelete={() => setPendingDelete(null)}
                  onDuplicate={() => void handleDuplicate(workflow.id, workflow.name)}
                  onDelete={() => void handleDelete(workflow.id, workflow.name)}
                  onDownload={() => handleDownloadWorkflow(workflow)}
                  onMove={(folderId) => void handleMoveWorkflow(workflow.id, workflow.name, folderId)}
                />
              ))}
              {showingAllWorkflows && sortedWorkflows.length < 6 ? (
                <button type="button" className="wf-new-card" onClick={handleNewWorkflow} disabled={creatingNew}>
                  <span className="wf-new-icon" aria-hidden="true">
                    {creatingNew ? (
                      <Loader2 className="tpl-spin" size={22} strokeWidth={2.3} />
                    ) : (
                      <Plus size={22} strokeWidth={2.3} />
                    )}
                  </span>
                  <span className="wf-new-title">{creatingNew ? 'Opening canvas…' : 'Start something new'}</span>
                  <span className="wf-new-sub">Blank canvas, one trigger, zero friction.</span>
                </button>
              ) : null}
            </div>
          )}
        </section>

        {/* Featured templates */}
        <section className="dash-section" aria-labelledby="featured-title">
          <div className="section-head">
            <div>
              <p className="section-eyebrow">Blueprint shelf</p>
              <h2 className="section-title" id="featured-title">
                Start from a proven flow.
              </h2>
            </div>
            <Link to="/templates" className="section-link">
              See all templates
              <ArrowRight size={16} strokeWidth={2.4} aria-hidden="true" />
            </Link>
          </div>

          <div className="tpl-grid tpl-grid--featured">
            {featuredTemplates.map((template) => (
              <TemplateCard
                key={template.id}
                template={template}
                using={usingTemplateId === template.id}
                onUse={(item) => void handleUseTemplate(item.id, item.name)}
              />
            ))}
          </div>
        </section>

        {/* How to use */}
        <section className="dash-section howto-section" aria-labelledby="howto-title">
          <div className="section-head">
            <div>
              <p className="section-eyebrow">How to use</p>
              <h2 className="section-title" id="howto-title">
                Four steps from idea to live.
              </h2>
            </div>
            <Link to="/guide" className="section-link">
              <BookOpen size={15} strokeWidth={2.3} aria-hidden="true" />
              Open the guide
              <ArrowRight size={16} strokeWidth={2.4} aria-hidden="true" />
            </Link>
          </div>
          <ol className="howto-steps">
            {HOW_TO_STEPS.map((step, index) => {
              const Icon = HOW_TO_ICONS[index] ?? MousePointerClick;
              const accent = HOW_TO_ACCENTS[index] ?? 'teal';
              return (
                <li className="howto-step" key={step.number}>
                  <div className="howto-step-top">
                    <span className="howto-step-num" aria-hidden="true">
                      {step.number}
                    </span>
                    <span className={`howto-step-icon accent-${accent}`} aria-hidden="true">
                      <Icon size={17} strokeWidth={2.1} />
                    </span>
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.copy}</p>
                  <Link to={step.to} className="section-link howto-link">
                    {step.action}
                    <ArrowRight size={15} strokeWidth={2.4} aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Latest runs + promise */}
        <section className="dash-lower" aria-label="Latest activity">
          <div className="runs-panel">
            <div className="section-head section-head--tight">
              <div>
                <p className="section-eyebrow">Activity</p>
                <h2 className="section-title section-title--md">Latest runs</h2>
              </div>
              <Link to="/executions" className="section-link">
                <History size={15} strokeWidth={2.3} aria-hidden="true" />
                All run history
              </Link>
            </div>

            {runsToShow.length === 0 ? (
              <div className="runs-empty">
                <span className="runs-empty-icon" aria-hidden="true">
                  <Play size={18} strokeWidth={2.2} />
                </span>
                <div>
                  <strong>No runs yet.</strong>
                  <p>Open a workflow and press Run. Every step, input, and output shows up here.</p>
                </div>
              </div>
            ) : (
              <ul className="runs-list">
                {runsToShow.map((run) => (
                  <li key={run.id} className="run-row">
                    <span className={`run-status run-status--${run.status}`}>
                      <RunStatusIcon status={run.status} />
                    </span>
                    <span className="run-main">
                      <strong className="run-name">{run.workflowName}</strong>
                      <span className="run-sub">
                        {MODE_LABEL[run.mode] ?? run.mode} run
                        <span aria-hidden="true">·</span>
                        {run.stepCount} step{run.stepCount === 1 ? '' : 's'}
                        {run.error ? (
                          <span className="run-error">
                            <AlertCircle size={12} strokeWidth={2.3} aria-hidden="true" />
                            {run.error}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="run-time">
                      <span>{formatRelativeTime(run.startedAt)}</span>
                      <span className="run-duration">{formatDuration(run.durationMs)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <aside className="promise-card">
            <span className="promise-mark" aria-hidden="true">
              <Sparkles size={19} strokeWidth={2.3} />
            </span>
            <p className="promise-eyebrow">The always-free promise</p>
            <h2>
              No paywalled history.
              <br />
              <em>No per-task fees.</em>
            </h2>
            <ul className="promise-list">
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                Unlimited workflows and steps
              </li>
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                Full run logs, inputs, and outputs
              </li>
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                Real webhooks and schedules
              </li>
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                Demo AI offline, or free local Ollama
              </li>
            </ul>
            <Link to="/connections" className="promise-link">
              Connect your AI
              <ArrowRight size={16} strokeWidth={2.5} aria-hidden="true" />
            </Link>
          </aside>
        </section>

        {/* Sponsors */}
        <section className="sponsor-section" aria-labelledby="sponsor-title">
          <div className="sponsor-panel">
            <div className="sponsor-head">
              <div className="sponsor-head-copy">
                <p className="section-eyebrow">Sponsor slots</p>
                <h2 className="section-title" id="sponsor-title">
                  Sponsor slots are open.
                  {openSponsorSlots > 0 ? (
                    <span className="count-pill">{openSponsorSlots} open</span>
                  ) : null}
                </h2>
              </div>
              <a className="d-btn d-btn--outline sponsor-cta" href={SPONSOR_OFFER_URL}>
                <HeartHandshake size={17} strokeWidth={2.2} aria-hidden="true" />
                {SPONSOR_CTA_LABEL}
                <ArrowUpRight size={16} strokeWidth={2.4} aria-hidden="true" />
              </a>
            </div>
            <p className="sponsor-lede">
              Terressamation has no paid tier and never will. Sponsors pay for the time it takes to keep it
              that way. Their logo and link live here on the homepage, in front of everyone who opens
              the studio.
            </p>
            <ul className="sponsor-grid">
              {sponsorSlots.map((sponsor, index) => {
                const number = String(index + 1).padStart(2, '0');
                if (!sponsor) {
                  return (
                    <li key={`open-${number}`}>
                      <div className="sponsor-slot sponsor-slot--open">
                        <span className="sponsor-slot-mark" aria-hidden="true">
                          {number}
                        </span>
                        <span className="sponsor-slot-copy">
                          <span className="sponsor-slot-kicker">Sponsor slot {number}</span>
                          <strong className="sponsor-slot-name">Your logo here</strong>
                          <span className="sponsor-slot-sub">Open for a project or company.</span>
                        </span>
                      </div>
                    </li>
                  );
                }
                const sponsorUrl = safeExternalUrl(sponsor.url);
                const sponsorBody = (
                  <>
                    <span className="sponsor-slot-mark sponsor-slot-mark--filled" aria-hidden="true">
                      {sponsor.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="sponsor-slot-copy">
                      <span className="sponsor-slot-kicker">
                        {sponsor.tier ? `${sponsor.tier} sponsor` : `Sponsor ${number}`}
                      </span>
                      <strong className="sponsor-slot-name">{sponsor.name}</strong>
                      <span className="sponsor-slot-sub">{sponsor.tagline}</span>
                    </span>
                    {sponsorUrl ? (
                      <ExternalLink size={15} className="sponsor-slot-arrow" aria-hidden="true" />
                    ) : null}
                  </>
                );
                return (
                  <li key={sponsor.name}>
                    {sponsorUrl ? (
                      <a
                        className="sponsor-slot sponsor-slot--filled"
                        href={sponsorUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${sponsor.name}${sponsor.tier ? `, ${sponsor.tier} sponsor` : ''} (opens in a new tab)`}
                      >
                        {sponsorBody}
                      </a>
                    ) : (
                      <div className="sponsor-slot sponsor-slot--filled">{sponsorBody}</div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="sponsor-note">
              <Check size={14} strokeWidth={2.8} aria-hidden="true" />
              Sponsors never change what stays free. No sponsored features, no ads, and no tracking.
            </p>
          </div>
        </section>
      </div>
      <ExportSecretWarningModal
        open={pendingExport !== null}
        warnings={pendingExport?.warnings ?? []}
        onCancel={() => setPendingExport(null)}
        onConfirm={handleConfirmExport}
      />
    </AppShell>
  );
}
