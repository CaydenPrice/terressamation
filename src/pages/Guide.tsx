import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Braces,
  CheckCircle2,
  CircleDashed,
  CircleSlash,
  Clock3,
  FileText,
  GitBranch,
  KeyRound,
  Layers,
  LayoutGrid,
  Library,
  Plug,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Variable,
  Workflow as WorkflowGlyph,
} from 'lucide-react';
import { CATEGORY_META, CATEGORY_ORDER, NODE_TYPES } from '../../shared/catalog';
import { AppShell } from '../components/AppShell';
import { HOW_TO_STEPS } from '../lib/howTo';
import { TEMPLATES } from '../../shared/templates';

type Coverage = { area: string; detail: string };

const AVAILABLE: Coverage[] = [
  {
    area: 'Visual builder',
    detail: 'Drag-and-drop canvas, typed ports, undo/redo, autosave, minimap, keyboard shortcuts, and Live / Draft publishing.',
  },
  {
    area: 'Triggers',
    detail: 'Manual, webhook, schedule, form, and chat. The browser edition runs local demo triggers in this browser: a webhook tester, local form and chat pages, and schedules while the site is open in a tab. Public links and always-on schedules need the server edition.',
  },
  {
    area: 'Privacy and documentation',
    detail: 'Browser work data, saved provider keys, API key hashes, replies, and schedule state stay in this browser and are never sent to GitHub or a Terressamation server. No cookies are used for work data. The Documentation tab explains every node and how it works in code, and PRIVACY.md lists the data map and GitHub Pages limits.',
  },
  {
    area: 'AI without a bill',
    detail: 'Demo AI runs offline for every test and template, including AI Router, Knowledge Base Answer, and Check Content. Connect Ollama locally, any OpenAI-compatible API, or AI Horde for live models.',
  },
  {
    area: 'Fixes for common complaints',
    detail: 'Plain next steps on errors, a clear “Finished with errors” status when a run keeps going after a failed step, clickable check results, and a useful draft when a prompt matches no template.',
  },
  {
    area: 'Logic and data',
    detail: 'IF, Filter, Switch, Merge, Edit Fields, Split Out, Aggregate, Limit, Sort, Remove Duplicates, JSON, Wait, Code, HTTP Request, Compare, Check for Errors, Chance, Wait Until, No-Op, Read Web Page, and Fill Template.',
  },
  {
    area: 'New utility nodes',
    detail: 'Date & Time, Crypto, CSV, Sub-workflow, and Respond to Webhook round out the 60+ node catalog, which includes Google Calendar, iCloud Calendar, Gmail, Notion, GitHub, Stripe, and more.',
  },
  {
    area: 'Reliability',
    detail: 'Per-node retry, continue-on-error or a separate error output branch, a workflow error handler, and one-click retry of a past run with its saved input.',
  },
  {
    area: 'Version history',
    detail: 'Each save snapshots the workflow. Keep the last 30 states per workflow and restore one in two clicks.',
  },
  {
    area: 'Workspace and API',
    detail: 'Shared $vars values; Connections (local demo in the browser, encrypted at rest on the server); Secrets (API keys: local demo keys and a Try it locally console in the browser, external REST API keys on the server); and public form and chat links on the server.',
  },
  {
    area: 'Security',
    detail: 'Production requires one studio access key. Security headers, a strict CSP, public-route rate limits, secret header redaction in runs, cross-origin write blocking, and browser isolation checks (no network calls for local API routes, no cookies for work data, masked secrets) are built in.',
  },
  {
    area: 'Phone and web clip',
    detail: 'Responsive layouts for phones and tablets, a web app manifest with icons, and an iPhone tip for saving the studio to the Home Screen as a web clip.',
  },
];

const PARTIAL: Coverage[] = [
  {
    area: 'n8n import and export',
    detail: 'Core nodes map in both directions with round-trip data. Form, Chat, Date & Time, Crypto, CSV, Sub-workflow, and Respond nodes export as No-Op placeholders with a hint.',
  },
  {
    area: 'Expressions',
    detail: 'Use {{ $json }}, {{ $node }}, {{ $vars }}, {{ $now }}, {{ $today }}, {{ $itemIndex }}, {{ $workflow }}, and {{ $execution }}. Extras such as $input, $items, and $jmespath are not built yet.',
  },
  {
    area: 'Scheduling',
    detail: 'Every N minutes or hours, or daily at a set time using local time. Browser schedules run only while the site is open in a tab; always-on schedules need the server edition. Cron syntax, seconds, and per-workflow timezones are planned.',
  },
  {
    area: 'Credentials',
    detail: 'AI providers and HTTP header auth. In the browser edition, saved connections are a local demo kept in this browser only; the server edition encrypts them at rest. OAuth2, Basic auth, and app-specific connection types are planned.',
  },
  {
    area: 'App integrations',
    detail: 'Prebuilt app nodes cover Gmail, Google Calendar, iCloud Calendar, Notion, GitHub, Stripe, Tavily, and more, plus Slack and Discord incoming webhooks. Anything else connects through HTTP Request.',
  },
  {
    area: 'Sub-workflows',
    detail: 'Call by name or ID and wait for the result. The caller’s item arrives as the child’s trigger data.',
  },
  {
    area: 'Code and Wait',
    detail: 'JavaScript only, in-process (not sandboxed). Wait pauses up to 60 seconds; there is no resume-after yet.',
  },
  {
    area: 'Studio access',
    detail: 'One shared access key locks the studio UI and internal API in production. No per-user accounts, roles, or teams yet; run it on a private network or behind a reverse proxy when it is exposed.',
  },
];

const PLANNED: string[] = [
  'Cron expressions and timezone-aware schedules',
  'Step-through debugger',
  'OAuth2 and more app nodes (email, Sheets, Jira, HubSpot)',
  'AI agents with tools and memory, embeddings, and vector-search RAG',
  'MCP client and server triggers',
  'Evaluations, datasets, and user workflow tests',
  'Users, roles (RBAC), SSO, and audit log',
  'Queue mode with workers, Postgres/SQLite storage, Prometheus metrics',
  'Sandboxed Code runs',
  'Python runner, community nodes, and CLI',
];

const RESOURCE_CARDS = [
  {
    title: 'Documentation',
    copy: 'Every node, how it works in code, local demo steps, privacy, and setup links.',
    to: '/documentation',
    icon: FileText,
    accent: 'teal',
  },
  {
    title: 'Connections',
    copy: 'Add Ollama, an OpenAI-compatible endpoint, or HTTP header auth. Browser local demo stays in this browser; server connections are encrypted at rest.',
    to: '/connections',
    icon: Plug,
    accent: 'amber',
  },
  {
    title: 'Variables',
    copy: 'Store shared settings like a brand name or support inbox and read them with $vars.',
    to: '/variables',
    icon: Variable,
    accent: 'amber',
  },
  {
    title: 'Developers',
    copy: 'Create secrets (API keys), call the REST API, and find every public trigger URL.',
    to: '/developers',
    icon: Braces,
    accent: 'iris',
  },
  {
    title: 'Runs',
    copy: 'Search past executions, inspect each step, and retry a failed run with its saved input.',
    to: '/executions',
    icon: Clock3,
    accent: 'coral',
  },
];

export function Guide() {
  const [libraryOpen, setLibraryOpen] = useState(true);
  const totalNodes = NODE_TYPES.length;
  const totalTriggers = NODE_TYPES.filter((def) => def.category === 'trigger').length;

  return (
    <AppShell active="guide">
      <div className="page ws-page guide-page">
        <header className="page-head ws-head guide-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <BookOpen size={14} aria-hidden="true" />
              Terressamation guide
            </p>
            <h1 className="display">
              Everything you need. <em className="hl">Nothing hidden.</em>
            </h1>
            <p className="page-lede">
              Terressamation is a free, self-hosted studio for AI-powered automations. This guide covers how to
              start, what ships today, what is still partial, and what comes next.
            </p>
          </div>
          <div className="page-head-actions">
            <Link to="/templates" className="btn btn-primary">
              <Library size={16} aria-hidden="true" />
              Start from a template
            </Link>
          </div>
        </header>

        <div className="guide-stats" aria-label="Project facts">
          <div className="guide-stat">
            <strong>{totalNodes}</strong>
            <span>node types</span>
          </div>
          <div className="guide-stat">
            <strong>{TEMPLATES.length}</strong>
            <span>starter templates</span>
          </div>
          <div className="guide-stat">
            <strong>{totalTriggers}</strong>
            <span>trigger types</span>
          </div>
          <div className="guide-stat">
            <strong>$0</strong>
            <span>forever, MIT licensed</span>
          </div>
        </div>

        <section className="guide-section" aria-labelledby="guide-start">
          <div className="section-heading">
            <h2 className="section-title" id="guide-start">
              <Sparkles size={17} aria-hidden="true" /> How to use Terressamation
            </h2>
          </div>
          <div className="guide-steps">
            {HOW_TO_STEPS.map((step) => (
              <article className="guide-step" key={step.number}>
                <span className="guide-step-num" aria-hidden="true">
                  {step.number}
                </span>
                <h3>{step.title}</h3>
                <p>{step.copy}</p>
                <Link to={step.to} className="section-link">
                  {step.action}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
        </section>

        <section className="guide-section" aria-labelledby="guide-resources">
          <div className="section-heading">
            <h2 className="section-title" id="guide-resources">
              <LayoutGrid size={17} aria-hidden="true" /> Explore the workspace
            </h2>
          </div>
          <div className="guide-resource-grid">
            {RESOURCE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <Link to={card.to} className="guide-resource" key={card.title}>
                  <span className={`guide-resource-icon accent-${card.accent}`} aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <span className="guide-resource-copy">
                    <strong>{card.title}</strong>
                    <span>{card.copy}</span>
                  </span>
                  <ArrowRight size={16} className="guide-resource-arrow" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
          <p className="dev-section-lede">
            Need a key or token for a service? The{' '}
            <a
              href="https://github.com/caydenwolfe/terressamation/blob/main/docs/CONNECTIONS.md"
              target="_blank"
              rel="noreferrer"
            >
              service setup guide
            </a>{' '}
            covers API keys, OAuth scopes, app-specific passwords, and custom API nodes for every integration.
          </p>
          <p className="dev-section-lede">
            For every node and how it runs in code, open the{' '}
            <Link to="/documentation">Documentation</Link> tab or read the{' '}
            <a
              href="https://github.com/caydenwolfe/terressamation/blob/main/docs/NODES.md"
              target="_blank"
              rel="noreferrer"
            >
              node reference
            </a>
            . For privacy, cookies, and GitHub Pages limits, see{' '}
            <a
              href="https://github.com/caydenwolfe/terressamation/blob/main/docs/PRIVACY.md"
              target="_blank"
              rel="noreferrer"
            >
              the privacy guide
            </a>
            .
          </p>
        </section>

        <section className="guide-section" aria-labelledby="guide-coverage">
          <div className="section-heading">
            <h2 className="section-title" id="guide-coverage">
              <ShieldCheck size={17} aria-hidden="true" /> Honest feature coverage
            </h2>
            <span className="guide-legend">
              <span className="status-chip is-ready">Available</span>
              <span className="status-chip is-partial">Partial</span>
              <span className="status-chip is-planned">Planned</span>
            </span>
          </div>
          <p className="dev-section-lede">
            Terressamation follows the n8n feature map in the areas that matter most for self-hosted automation,
            and says plainly where it stops short. Nothing below is paywalled.
          </p>

          <div className="guide-coverage-grid">
            <div className="card guide-coverage-card">
              <div className="guide-coverage-head">
                <span className="guide-coverage-icon is-ready" aria-hidden="true">
                  <CheckCircle2 size={18} />
                </span>
                <div>
                  <h3>Available today</h3>
                  <p>Built, wired into the app, and covered by checks.</p>
                </div>
              </div>
              <ul className="guide-coverage-list">
                {AVAILABLE.map((item) => (
                  <li key={item.area}>
                    <strong>{item.area}</strong>
                    <span>{item.detail}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="card guide-coverage-card">
              <div className="guide-coverage-head">
                <span className="guide-coverage-icon is-partial" aria-hidden="true">
                  <CircleDashed size={18} />
                </span>
                <div>
                  <h3>Partial or limited</h3>
                  <p>Useful now, with known edges. Read before you rely on it.</p>
                </div>
              </div>
              <ul className="guide-coverage-list">
                {PARTIAL.map((item) => (
                  <li key={item.area}>
                    <strong>{item.area}</strong>
                    <span>{item.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="card guide-planned-card">
            <div className="guide-coverage-head">
              <span className="guide-coverage-icon is-planned" aria-hidden="true">
                <CircleSlash size={18} />
              </span>
              <div>
                <h3>Planned — not built yet</h3>
                <p>These come from other automation platforms. Terressamation does not claim them today.</p>
              </div>
            </div>
            <ul className="guide-planned-list">
              {PLANNED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="guide-section" aria-labelledby="guide-library">
          <div className="section-heading">
            <h2 className="section-title" id="guide-library">
              <Layers size={17} aria-hidden="true" /> Node library
            </h2>
            <span className="count-badge">{totalNodes}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm guide-library-toggle"
              onClick={() => setLibraryOpen((open) => !open)}
              aria-expanded={libraryOpen}
              aria-controls="guide-node-library"
            >
              {libraryOpen ? 'Hide list' : 'Show list'}
            </button>
          </div>
          {libraryOpen && (
            <div className="guide-library" id="guide-node-library">
              {CATEGORY_ORDER.map((category) => {
                const meta = CATEGORY_META[category];
                const items = NODE_TYPES.filter((def) => def.category === category);
                return (
                  <div className="card guide-category" key={category}>
                    <div className="guide-category-head">
                      <span className={`guide-category-dot accent-${meta.accent}`} aria-hidden="true" />
                      <h3>{meta.label}</h3>
                      <span className="guide-category-count">{items.length}</span>
                      <p>{meta.description}</p>
                    </div>
                    <div className="guide-node-chips">
                      {items.map((def) => (
                        <span className="guide-node-chip" key={def.type} title={def.description}>
                          {def.label}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="guide-section" aria-labelledby="guide-ops">
          <div className="section-heading">
            <h2 className="section-title" id="guide-ops">
              <GitBranch size={17} aria-hidden="true" /> Good to know
            </h2>
          </div>
          <div className="guide-notes-grid">
            <article className="card guide-note">
              <span className="guide-note-icon accent-amber" aria-hidden="true">
                <KeyRound size={17} />
              </span>
              <h3>No account, no cloud</h3>
              <p>
                In the server edition, workflows, runs, variables, and keys stay in your data folder. In the
                browser edition, work data, saved provider keys, API key hashes, replies, and schedule state
                stay in this browser and are never sent to GitHub or any Terressamation server. There is no
                cloud account and no telemetry. Server production asks for one studio access key.
              </p>
            </article>
            <article className="card guide-note">
              <span className="guide-note-icon accent-teal" aria-hidden="true">
                <WorkflowGlyph size={17} />
              </span>
              <h3>Live means Live</h3>
              <p>
                Webhooks, forms, chat, and schedules run only while a workflow is Live. In the browser edition
                they are local demo triggers that work only in this browser; public links and always-on
                schedules need the server edition. Drafts still run from the builder so you can test safely.
              </p>
            </article>
            <article className="card guide-note">
              <span className="guide-note-icon accent-coral" aria-hidden="true">
                <ShieldCheck size={17} />
              </span>
              <h3>Secrets stay in Connections</h3>
              <p>
                On the server edition, connection secrets are encrypted at rest and never sent back to the
                browser. In the browser edition, saved connections stay in this browser's local storage and
                are never uploaded; they are masked in the app but not passcode-encrypted. Variables are
                plain text for settings only. Exported files strip secret-named fields automatically.
              </p>
            </article>
            <article className="card guide-note">
              <span className="guide-note-icon accent-iris" aria-hidden="true">
                <Smartphone size={17} />
              </span>
              <h3>iPhone web clip</h3>
              <p>
                On iPhone or iPad, open the studio in Safari, tap Share, then Add to Home Screen. You get
                an app icon that opens Terressamation full screen. On Android, choose Install app or Add
                to Home screen in Chrome.
              </p>
            </article>
          </div>
        </section>

        <div className="guide-footer-cta">
          <div>
            <h2>Ready to build your first automation?</h2>
            <p>Pick a template, press Run, and watch every step work offline.</p>
          </div>
          <Link to="/templates" className="btn btn-primary">
            <Library size={16} aria-hidden="true" />
            Open Templates
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
