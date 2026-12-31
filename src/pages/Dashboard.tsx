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
  Clock3,
  Copy,
  ExternalLink,
  FilePlus2,
  Globe,
  Heart,
  HeartHandshake,
  History,
  Layers,
  Library,
  Loader2,
  MousePointerClick,
  Play,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
  XCircle,
  Zap,
} from 'lucide-react';
import type { ExecutionSummary, Workflow, WorkflowTemplate } from '../../shared/types';
import { NODE_TYPES, getNodeType } from '../../shared/catalog';
import { AppShell } from '../components/AppShell';
import { ImportWorkflowButton } from '../components/ImportWorkflowButton';
import { MiniFlow } from '../components/home/MiniFlow';
import { TemplateCard } from '../components/home/TemplateCard';
import { IconForName } from '../components/home/icons';
import { useAppStore } from '../store/appStore';
import { HOW_TO_STEPS } from '../lib/howTo';
import { BROWSER_EDITION } from '../lib/edition';
import { SPONSOR_OFFER_URL, sponsorBoard } from '../lib/sponsors';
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
  busy,
  confirming,
  onAskDelete,
  onCancelDelete,
  onDuplicate,
  onDelete,
}: {
  workflow: Workflow;
  busy: boolean;
  confirming: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const trigger = workflow.nodes.find((node) => getNodeType(node.type)?.trigger);
  const triggerDef = trigger ? getNodeType(trigger.type) : undefined;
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
        </div>
      </Link>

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
  const toast = useAppStore((state) => state.toast);

  const [creatingNew, setCreatingNew] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [promptBusy, setPromptBusy] = useState(false);
  const [usingTemplateId, setUsingTemplateId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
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
    void loadRecentExecutions();
    void loadExecutions();
  }, [loadWorkflows, loadRecentExecutions, loadExecutions]);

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
    const workflow = await createWorkflow(
      match
        ? { templateId: match.id }
        : {
            name: workflowNameFromPrompt(query),
            description: `Draft from prompt: ${query}`,
          },
    );
    setPromptBusy(false);
    if (!workflow) return;
    toast(
      match
        ? `Matched “${match.name}” and opened a fresh copy.`
        : 'No blueprint matched, so here is a clean draft to build on.',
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
                ? 'Build AI workflows on a visual canvas. Run them free, right in your browser. No account, no install, no paywall between you and your logs.'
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
                {workflows.length > 0 ? <span className="count-pill">{workflows.length}</span> : null}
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
          ) : (
            <div className="wf-grid">
              {sortedWorkflows.slice(0, 6).map((workflow) => (
                <WorkflowCard
                  key={workflow.id}
                  workflow={workflow}
                  busy={busyId === workflow.id}
                  confirming={pendingDelete === workflow.id}
                  onAskDelete={() => setPendingDelete(workflow.id)}
                  onCancelDelete={() => setPendingDelete(null)}
                  onDuplicate={() => void handleDuplicate(workflow.id, workflow.name)}
                  onDelete={() => void handleDelete(workflow.id, workflow.name)}
                />
              ))}
              {sortedWorkflows.length < 6 ? (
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
              <a
                className="d-btn d-btn--outline sponsor-cta"
                href={SPONSOR_OFFER_URL}
                target="_blank"
                rel="noreferrer"
              >
                <HeartHandshake size={17} strokeWidth={2.2} aria-hidden="true" />
                Become a sponsor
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
                return (
                  <li key={sponsor.name}>
                    <a
                      className="sponsor-slot sponsor-slot--filled"
                      href={sponsor.url}
                      target="_blank"
                      rel="noreferrer"
                    >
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
                      <ExternalLink size={15} className="sponsor-slot-arrow" aria-hidden="true" />
                    </a>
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
    </AppShell>
  );
}
