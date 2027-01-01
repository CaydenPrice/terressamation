import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Braces,
  ChevronDown,
  ClipboardList,
  Clock3,
  Code2,
  FileText,
  KeyRound,
  Layers,
  MessagesSquare,
  Search,
  ShieldCheck,
  Sparkles,
  Webhook,
  Workflow as WorkflowGlyph,
  X,
} from 'lucide-react';
import {
  NODE_DOCS,
  NODE_DOC_CATEGORIES,
  type NodeDocCategory,
  type NodeDocEntry,
} from '../../shared/node-docs';
import { AppShell } from '../components/AppShell';
import { PrivacyNotice } from '../components/PrivacyNotice';
import { BROWSER_EDITION } from '../lib/edition';

const TOC_ITEMS: { id: string; label: string }[] = [
  { id: 'docs-overview', label: 'Overview' },
  { id: 'docs-privacy', label: 'Privacy and local data' },
  { id: 'docs-demo', label: 'Local browser demo' },
  { id: 'docs-runtime', label: 'How a run works' },
  { id: 'docs-node-reference', label: 'Node reference' },
  { id: 'docs-guides', label: 'Setup guides and links' },
];

const CODE_MAP: { area: string; files: string; role: string }[] = [
  {
    area: 'Node definitions',
    files: 'shared/catalog.ts',
    role: 'Names, categories, fields, defaults, icons, and search text for built-in nodes. The builder palette and the inspector read these definitions.',
  },
  {
    area: 'App integrations',
    files: 'shared/integrations/*.ts, server/integrations.ts',
    role: 'Operation lists, URLs, headers, and auth style for the 31 app nodes. The shared registry builds the node definitions; the executor sends the requests.',
  },
  {
    area: 'Custom API nodes',
    files: 'shared/custom-nodes.ts, server/custom-nodes.ts',
    role: 'Validates user-made node definitions and runs their HTTP requests, auth, placeholders, and result shaping.',
  },
  {
    area: 'Workflow engine',
    files: 'server/engine.ts',
    role: 'runWorkflow() moves items through the graph. executeNode() runs each node type with the current items, settings, and expression context, and handles retries, error handling, and output handles.',
  },
  {
    area: 'AI calls',
    files: 'server/ai.ts',
    role: 'completeChat() returns Demo AI replies or calls Ollama, OpenAI-compatible endpoints, and AI Horde with your saved provider key.',
  },
  {
    area: 'Browser edition',
    files: 'src/lib/browser/*',
    role: 'Runs the same engine in your tab with a local store, local scheduler, local webhook tester, local API keys, and saved connections. No server is involved.',
  },
  {
    area: 'Server edition',
    files: 'server/app.ts, server/store.ts, server/scheduler.ts',
    role: 'Express routes, data folder storage, public triggers, the REST API under /api/v1, and the always-on scheduler.',
  },
];

const EXTERNAL_DOCS: { title: string; file: string; copy: string }[] = [
  {
    title: 'Connections and Secrets',
    file: 'CONNECTIONS.md',
    copy: 'Setup steps for every service: API keys, OAuth scopes, iCloud app-specific passwords, and custom API nodes.',
  },
  {
    title: 'Node reference (repo copy)',
    file: 'NODES.md',
    copy: 'The same node reference as this page, written for reading in the repository.',
  },
  {
    title: 'Privacy and data',
    file: 'PRIVACY.md',
    copy: 'What stays in your browser, why cookies are not used, isolation checks, and GitHub Pages limits.',
  },
  {
    title: 'Usage guide',
    file: 'USAGE.md',
    copy: 'Browser edition, server edition, folders, downloads, and troubleshooting.',
  },
  {
    title: 'Architecture',
    file: 'ARCHITECTURE.md',
    copy: 'How the engine, store, API, and browser edition fit together.',
  },
  {
    title: 'REST API',
    file: 'API.md',
    copy: 'Endpoints, authentication, and example requests for the server edition.',
  },
  {
    title: 'Security',
    file: 'SECURITY.md',
    copy: 'Hardening checklist, storage details, and how to report a vulnerability.',
  },
];

const APP_LINKS: { to: string; label: string; copy: string; icon: typeof KeyRound }[] = [
  { to: '/connections', label: 'Connections', copy: 'Saved provider keys and header auth.', icon: KeyRound },
  { to: '/developers', label: 'Developers', copy: 'Local API keys and the Try it locally console.', icon: Braces },
  { to: '/custom-api', label: 'Custom API', copy: 'Build nodes for any HTTP API.', icon: Code2 },
  { to: '/guide', label: 'Guide', copy: 'Quick start, feature coverage, and honest gaps.', icon: BookOpen },
];

function scrollToId(id: string) {
  const reduceMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}

function nodeDocSlug(type: string): string {
  return type.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
}

function NodeCard({ entry }: { entry: NodeDocEntry }) {
  const [open, setOpen] = useState(false);
  const bodyId = `docs-node-body-${nodeDocSlug(entry.type)}`;
  const hasDetails = Boolean(
    entry.howItWorks || entry.code || entry.fields?.length || entry.outputs || entry.tips?.length,
  );

  return (
    <article className={`docs-node-card${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="docs-node-toggle"
        aria-expanded={open}
        aria-controls={hasDetails ? bodyId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="docs-node-heading">
          <span className="docs-node-name">{entry.name}</span>
          <code className="docs-node-type">{entry.type}</code>
        </span>
        <span className="docs-node-meta">
          {entry.group ? <span className="docs-node-group-label">{entry.group}</span> : null}
          <ChevronDown size={16} className="docs-node-chevron" aria-hidden="true" />
        </span>
      </button>

      {entry.summary ? <p className="docs-node-summary">{entry.summary}</p> : null}

      {open && hasDetails ? (
        <div className="docs-node-body" id={bodyId}>
          {entry.howItWorks ? (
            <div className="docs-node-block">
              <h4>How it works</h4>
              <p>{entry.howItWorks}</p>
            </div>
          ) : null}

          {entry.code ? (
            <div className="docs-node-block">
              <h4>In the code</h4>
              <p className="docs-node-code">{entry.code}</p>
            </div>
          ) : null}

          {entry.fields && entry.fields.length > 0 ? (
            <div className="docs-node-block">
              <h4>Key settings</h4>
              <div className="docs-table-wrap">
                <table className="docs-table">
                  <thead>
                    <tr>
                      <th scope="col">Setting</th>
                      <th scope="col">Key</th>
                      <th scope="col">Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entry.fields.map((field) => (
                      <tr key={field.key}>
                        <td>
                          {field.label}
                          {field.required ? <span className="docs-required">Required</span> : null}
                        </td>
                        <td>
                          <code>{field.key}</code>
                        </td>
                        <td>{field.description || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {entry.outputs ? (
            <div className="docs-node-block">
              <h4>Output</h4>
              <p>{entry.outputs}</p>
            </div>
          ) : null}

          {entry.tips && entry.tips.length > 0 ? (
            <div className="docs-node-block">
              <h4>Tips</h4>
              <ul className="docs-node-tips">
                {entry.tips.map((tip, index) => (
                  <li key={index}>{tip}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function Documentation() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<NodeDocCategory | 'all'>('all');
  const searchRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: NODE_DOCS.length };
    for (const item of NODE_DOC_CATEGORIES) map[item.id] = 0;
    for (const entry of NODE_DOCS) map[entry.category] = (map[entry.category] ?? 0) + 1;
    return map;
  }, []);

  const filtered = useMemo(() => {
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .map((term) => term.trim())
      .filter(Boolean);

    return NODE_DOCS.filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;
      if (terms.length === 0) return true;
      const haystack = [
        entry.name,
        entry.type,
        entry.categoryLabel,
        entry.group ?? '',
        entry.summary,
        entry.howItWorks,
        entry.code,
        entry.outputs ?? '',
        ...(entry.keywords ?? []),
        ...(entry.tips ?? []),
        ...(entry.fields ?? []).flatMap((field) => [field.key, field.label, field.description ?? '']),
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [query, category]);

  const grouped = useMemo(() => {
    const byCategory = new Map<NodeDocCategory, NodeDocEntry[]>();
    for (const entry of filtered) {
      const list = byCategory.get(entry.category);
      if (list) list.push(entry);
      else byCategory.set(entry.category, [entry]);
    }
    return NODE_DOC_CATEGORIES.flatMap((item) => {
      const entries = byCategory.get(item.id);
      return entries && entries.length > 0 ? [{ ...item, entries }] : [];
    });
  }, [filtered]);

  const hasFilters = query.trim().length > 0 || category !== 'all';
  const totalDocs = NODE_DOCS.length;
  const integrationCount = counts.integration ?? 0;

  function focusNodeSearch() {
    scrollToId('docs-node-reference');
    window.setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 80);
  }

  function clearFilters() {
    setQuery('');
    setCategory('all');
  }

  const privacyPoints = BROWSER_EDITION
    ? [
        'Saved in this browser: workflows, runs, version history, variables, folders, custom API node definitions, saved provider keys, API keys, form replies, and chat messages live in local storage on this device.',
        'Never sent to Terressamation or GitHub: the site is static files. The browser edition has no Terressamation account, backend, or telemetry, and nothing writes to the GitHub repository.',
        'No cookies for work data: cookies would go to the web server with every request. Local browser storage stays on the device.',
        'Only what you call leaves: when a workflow step calls an outside API (an integration, HTTP Request, a custom API node, or an AI provider), that request goes straight to that service.',
        'Shared computers: storage belongs to the browser profile. Anyone who uses the same profile on this device can open the site. Use a separate browser profile or clear this site\u2019s data when you are done.',
        'Checked by tests: automated checks confirm local API routes make no network calls, server code cannot read browser storage, and public triggers only expose active form and chat definitions. See docs/PRIVACY.md for details.',
      ]
    : [
        'Saved in your own data folder: workflows, runs, folders, custom API nodes, connections, API keys, form replies, and chat messages live on the server you run, behind its studio access key.',
        'Never sent to GitHub or a third-party Terressamation server: the app has no cloud sync or telemetry. Only workflow steps that call outside APIs send data to those APIs.',
        'No cookies for work data: browser storage and server data hold your work, not cookies.',
        'Browser preview: the Local browser demo cards below explain what the static browser edition keeps on the device instead of on a server.',
        'Isolation checks: tests confirm public routes do not leak credentials or API keys, and the browser edition stores its data only in the browser. See docs/PRIVACY.md and SECURITY.md.',
      ];

  const demoFeatures: {
    icon: typeof KeyRound;
    tone: string;
    title: string;
    where: string;
    to?: string;
    body: string;
  }[] = [
    {
      icon: KeyRound,
      tone: 'teal',
      title: 'Saved provider keys',
      where: 'Connections',
      to: '/connections',
      body: BROWSER_EDITION
        ? 'Add Ollama, OpenAI-compatible, or HTTP header connections on Connections. They are saved in this browser only and used by AI steps and HTTP steps when you pick a connection ID. Test calls the provider directly from this browser. Ollama on http://localhost can be blocked by the browser on an HTTPS page; use an HTTPS endpoint or the server edition.'
        : 'Connections are encrypted at rest in your server data folder. AI steps and HTTP steps use them when you pick a connection ID, and Test calls the provider from your server.',
    },
    {
      icon: Braces,
      tone: 'iris',
      title: 'Secrets',
      where: 'Developers',
      to: '/developers',
      body: BROWSER_EDITION
        ? 'Create secrets on Developers. Only a SHA-256 hash stays in this browser, and the full secret shows once. Use secrets with the Try it locally console on Developers to call the in-browser API: workflows, runs, templates, and nodes. A public REST API for outside scripts needs the server edition.'
        : 'Create secrets on Developers, copy the secret once, and call the REST API under /api/v1 with Authorization: Bearer or X-API-Key. Only hashes are stored on disk.',
    },
    {
      icon: Webhook,
      tone: 'coral',
      title: 'Webhooks',
      where: 'Local webhook tester',
      body: BROWSER_EDITION
        ? 'Make a workflow Live with a Webhook trigger, then open the local tester link (#/webhooks/<path>). Pick the method, send JSON, and add the auth header when the trigger uses one. Runs stay in this browser. A public URL that outside services can call needs the server edition.'
        : 'Make a workflow Live and send requests to /api/webhooks/<path>. Header-token auth is optional, and runs are saved on your server.',
    },
    {
      icon: ClipboardList,
      tone: 'amber',
      title: 'Forms',
      where: 'Form trigger link',
      body: BROWSER_EDITION
        ? 'Publish a workflow with a Form trigger and open its local link (#/forms/<path>). Fill in the fields and submit to run the workflow in this browser. A link that other people can open needs the server edition.'
        : 'Publish a workflow with a Form trigger and share the form link shown in the trigger card.',
    },
    {
      icon: MessagesSquare,
      tone: 'rose',
      title: 'Chat',
      where: 'Chat trigger link',
      body: BROWSER_EDITION
        ? 'Publish a workflow with a Chat trigger and open its local link (#/chat/<path>). Messages run the workflow in this browser. A public chat page for other people needs the server edition.'
        : 'Publish a workflow with a Chat trigger and share the chat link shown in the trigger card.',
    },
    {
      icon: Clock3,
      tone: 'cyan',
      title: 'Schedules',
      where: 'Schedule trigger',
      body: BROWSER_EDITION
        ? 'A Live workflow with a Schedule trigger runs at its interval or daily time while this site is open in a tab, using local time. Runs stop when the tab closes; a missed run can fire once when you open the site again. Always-on schedules need the server edition.'
        : 'A Live workflow with a Schedule trigger runs on your server at its interval or daily time in the server time zone, even when no browser is open.',
    },
  ];

  return (
    <AppShell active="docs">
      <div className="page ws-page docs-page">
        <header className="page-head ws-head docs-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <BookOpen size={14} aria-hidden="true" />
              Documentation
            </p>
            <h1 className="display">
              Every node explained. <em className="hl">Nothing hidden.</em>
            </h1>
            <p className="page-lede">
              Learn what each node does, how it runs in code, and how Terressamation keeps your work private in the
              browser edition.
            </p>
          </div>
          <div className="page-head-actions">
            <button type="button" className="btn btn-primary" onClick={focusNodeSearch}>
              <Search size={16} aria-hidden="true" />
              Search nodes
            </button>
            <Link to="/guide" className="btn btn-outline">
              Open the quick guide
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <div className="docs-layout">
          <nav className="docs-toc" aria-label="On this page">
            <span className="docs-toc-title">On this page</span>
            <div className="docs-toc-list">
              {TOC_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="docs-toc-link"
                  onClick={() => scrollToId(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </nav>

          <div className="docs-main">
            <section id="docs-overview" className="docs-section" aria-label="Overview">
              <PrivacyNotice />

              <p className="docs-lede">
                This page is the handbook for the node library. Start with privacy and the local browser demo, then
                read how a run moves through the engine. The node reference covers every built-in node, every app
                integration, and custom API nodes, with the code path behind each one.
              </p>

              <div className="docs-stats" aria-label="Documentation facts">
                <div className="docs-stat">
                  <strong>{totalDocs > 0 ? totalDocs : '\u2014'}</strong>
                  <span>node guides</span>
                </div>
                <div className="docs-stat">
                  <strong>{integrationCount > 0 ? integrationCount : '\u2014'}</strong>
                  <span>app integrations</span>
                </div>
                <div className="docs-stat">
                  <strong>1</strong>
                  <span>engine for browser and server</span>
                </div>
                <div className="docs-stat">
                  <strong>0</strong>
                  <span>cookies for work data</span>
                </div>
              </div>
            </section>

            <section id="docs-privacy" className="docs-section" aria-labelledby="docs-privacy-title">
              <div className="section-heading docs-section-head">
                <h2 className="section-title" id="docs-privacy-title">
                  <ShieldCheck size={17} aria-hidden="true" />
                  Privacy and local data
                </h2>
              </div>
              <ul className="docs-points">
                {privacyPoints.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </section>

            <section id="docs-demo" className="docs-section" aria-labelledby="docs-demo-title">
              <div className="section-heading docs-section-head">
                <h2 className="section-title" id="docs-demo-title">
                  <Sparkles size={17} aria-hidden="true" />
                  {BROWSER_EDITION ? 'Local browser demo' : 'Browser demo vs server edition'}
                </h2>
              </div>
              <p className="docs-section-lede">
                {BROWSER_EDITION
                  ? 'These features work in this browser with no server. Everything they save stays on this device.'
                  : 'You are using the server edition. The browser edition also runs local demo versions of these features and keeps them in the browser on the device.'}
              </p>

              <div className="docs-demo-grid">
                {demoFeatures.map((feature) => {
                  const Icon = feature.icon;
                  return (
                    <article className="docs-demo-card" key={feature.title}>
                      <div className="docs-demo-head">
                        <span className={`docs-demo-icon tone-${feature.tone}`} aria-hidden="true">
                          <Icon size={19} />
                        </span>
                        <div className="docs-demo-title-wrap">
                          <h3>{feature.title}</h3>
                          <p className="docs-demo-where">
                            {feature.to ? (
                              <Link to={feature.to}>{feature.where}</Link>
                            ) : (
                              <span>{feature.where}</span>
                            )}
                          </p>
                        </div>
                      </div>
                      <p className="docs-demo-body">{feature.body}</p>
                    </article>
                  );
                })}
              </div>
            </section>

            <section id="docs-runtime" className="docs-section" aria-labelledby="docs-runtime-title">
              <div className="section-heading docs-section-head">
                <h2 className="section-title" id="docs-runtime-title">
                  <WorkflowGlyph size={17} aria-hidden="true" />
                  How a run works
                </h2>
              </div>

              <ol className="docs-steps">
                <li>
                  <strong>A trigger starts the run.</strong> Triggers create the first items. Each item is an object
                  with a <code>json</code> payload, for example <code>{'{ json: { name: "Ada" } }'}</code>.
                </li>
                <li>
                  <strong>Steps receive items one at a time or as a batch.</strong> The engine calls{' '}
                  <code>executeNode()</code> in <code>server/engine.ts</code> with the node settings, input items,
                  and expression context.
                </li>
                <li>
                  <strong>Expressions fill in values.</strong> Double braces run expressions:{' '}
                  <code>{'{{ $json.name }}'}</code> reads the current item, <code>{'{{ $vars.COMPANY }}'}</code>{' '}
                  reads a variable, and <code>{'{{ $itemIndex }}'}</code>, <code>{'{{ $now }}'}</code>, and{' '}
                  <code>{'{{ $today }}'}</code> are also available. <code>resolveText()</code> and{' '}
                  <code>resolveValue()</code> in <code>server/expression.ts</code> evaluate them.
                </li>
                <li>
                  <strong>Nodes return items on output handles.</strong> Most nodes return <code>main</code>. IF
                  nodes split into true and false handles, and Switch and Filter route items the same way. Edges
                  pass items to the next step.
                </li>
                <li>
                  <strong>Failures follow the settings.</strong> A failed step stops the run unless the step uses
                  Continue on error, sends failures to its Error output, or the workflow error mode is set to continue.
                  Retry on fail runs the step again up to the chosen number of tries.
                </li>
                <li>
                  <strong>The same engine runs everywhere.</strong> In the browser edition <code>runWorkflow()</code>{' '}
                  runs in your tab with Demo AI and the local store. In the server edition it runs in Node with the
                  data folder, scheduler, and public endpoints.
                </li>
              </ol>

              <h3 className="docs-subtitle">
                <Layers size={16} aria-hidden="true" />
                How nodes are built in code
              </h3>
              <p className="docs-section-lede">
                Every node type has a definition in the catalog and an executor case in the engine. App integrations
                and custom API nodes add a registry and a request executor instead of a long switch case.
              </p>
              <div className="docs-table-wrap">
                <table className="docs-table docs-code-table">
                  <thead>
                    <tr>
                      <th scope="col">Area</th>
                      <th scope="col">Files</th>
                      <th scope="col">What it does</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CODE_MAP.map((row) => (
                      <tr key={row.area}>
                        <td>{row.area}</td>
                        <td>
                          <code>{row.files}</code>
                        </td>
                        <td>{row.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section id="docs-node-reference" className="docs-section" aria-labelledby="docs-node-reference-title">
              <div className="section-heading docs-section-head">
                <h2 className="section-title" id="docs-node-reference-title">
                  <Code2 size={17} aria-hidden="true" />
                  Node reference
                </h2>
                <span className="docs-count">
                  {hasFilters ? `${filtered.length} of ${totalDocs}` : `${totalDocs}`}{' '}
                  {totalDocs === 1 ? 'node' : 'nodes'}
                </span>
              </div>
              <p className="docs-section-lede">
                Open any node to see what it does, how it runs, its main settings, and the code behind it. The same
                reference lives in <code>docs/NODES.md</code> for reading in the repository.
              </p>

              <div className="docs-node-toolbar">
                <div className="docs-search">
                  <Search size={16} className="docs-search-icon" aria-hidden="true" />
                  <input
                    ref={searchRef}
                    type="search"
                    className="docs-search-input"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search nodes, settings, or code…"
                    aria-label="Search node documentation"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {query ? (
                    <button
                      type="button"
                      className="docs-search-clear"
                      onClick={() => setQuery('')}
                      aria-label="Clear node search"
                      title="Clear search"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div className="docs-chips" role="group" aria-label="Filter nodes by category">
                  <button
                    type="button"
                    className={`docs-chip${category === 'all' ? ' is-active' : ''}`}
                    aria-pressed={category === 'all'}
                    onClick={() => setCategory('all')}
                  >
                    All nodes
                    <span className="docs-chip-count">{counts.all ?? 0}</span>
                  </button>
                  {NODE_DOC_CATEGORIES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`docs-chip${category === item.id ? ' is-active' : ''}`}
                      aria-pressed={category === item.id}
                      onClick={() => setCategory(item.id)}
                    >
                      {item.label}
                      <span className="docs-chip-count">{counts[item.id] ?? 0}</span>
                    </button>
                  ))}
                </div>
              </div>

              {totalDocs === 0 ? (
                <div className="card docs-empty">
                  <h3>Node reference is loading</h3>
                  <p>Reload the page in a moment to see every node guide.</p>
                </div>
              ) : filtered.length === 0 ? (
                <div className="card docs-empty" role="status">
                  <h3>No nodes match that search</h3>
                  <p>Try a node name, a type like core.http, or a setting such as token.</p>
                  <button type="button" className="btn btn-outline btn-sm" onClick={clearFilters}>
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="docs-node-groups">
                  {grouped.map((group) => (
                    <section
                      key={group.id}
                      className="docs-node-group"
                      aria-labelledby={`docs-group-${group.id}`}
                    >
                      <div className="docs-node-group-head">
                        <h3 id={`docs-group-${group.id}`}>{group.label}</h3>
                        <span className="docs-node-group-count">{group.entries.length}</span>
                      </div>
                      <div className="docs-node-list">
                        {group.entries.map((entry) => (
                          <NodeCard key={entry.type} entry={entry} />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </section>

            <section id="docs-guides" className="docs-section" aria-labelledby="docs-guides-title">
              <div className="section-heading docs-section-head">
                <h2 className="section-title" id="docs-guides-title">
                  <FileText size={17} aria-hidden="true" />
                  Setup guides and links
                </h2>
              </div>

              <h3 className="docs-subtitle docs-subtitle--plain">In the workspace</h3>
              <div className="docs-link-grid">
                {APP_LINKS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link to={item.to} className="docs-link-card" key={item.to}>
                      <span className="docs-link-icon" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                      <span className="docs-link-copy">
                        <strong>{item.label}</strong>
                        <span>{item.copy}</span>
                      </span>
                      <ArrowRight size={16} className="docs-link-arrow" aria-hidden="true" />
                    </Link>
                  );
                })}
              </div>

              <h3 className="docs-subtitle docs-subtitle--plain">Guides in the repository</h3>
              <div className="docs-link-grid">
                {EXTERNAL_DOCS.map((doc) => (
                  <a
                    key={doc.file}
                    className="docs-link-card"
                    href={`https://github.com/caydenwolfe/terressamation/blob/main/docs/${doc.file}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span className="docs-link-icon docs-link-icon--doc" aria-hidden="true">
                      <FileText size={18} />
                    </span>
                    <span className="docs-link-copy">
                      <strong>{doc.title}</strong>
                      <span>{doc.copy}</span>
                      <code className="docs-link-file">docs/{doc.file}</code>
                    </span>
                    <ArrowUpRight size={16} className="docs-link-arrow" aria-hidden="true" />
                  </a>
                ))}
              </div>

              <h3 className="docs-subtitle docs-subtitle--plain">API specification</h3>
              <div className="docs-link-grid">
                <a
                  className="docs-link-card"
                  href="./openapi.yaml"
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="docs-link-icon" aria-hidden="true">
                    <Braces size={18} />
                  </span>
                  <span className="docs-link-copy">
                    <strong>OpenAPI specification</strong>
                    <span>
                      Machine-readable OpenAPI 3.1 document for REST API v1. Import it into Postman,
                      Insomnia, or Swagger Editor.
                    </span>
                    <code className="docs-link-file">openapi.yaml</code>
                  </span>
                  <ArrowUpRight size={16} className="docs-link-arrow" aria-hidden="true" />
                </a>
              </div>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
