<p align="center">
  <img src="assets/banner.png" alt="Terressamation — Free AI automations. No account. No cloud." width="100%" />
</p>

<p align="center">
  <strong>The free, self-hosted n8n alternative made by AI, for free AI automations.</strong><br />
  Visual workflows · Offline Demo AI · Free local Ollama · No account · MIT licensed
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-181914" /></a>
  <a href="package.json"><img alt="Node.js 20.19+" src="https://img.shields.io/badge/node-%E2%89%A520.19-0f9d7a" /></a>
  <a href="docker-compose.yml"><img alt="Self-hosted and free" src="https://img.shields.io/badge/self--hosted-free-d6fb5a" /></a>
  <a href="#sponsors"><img alt="Sponsors welcome" src="https://img.shields.io/badge/sponsors-welcome-ff6b45" /></a>
  <a href="#made-by-ai"><img alt="Made by AI" src="https://img.shields.io/badge/made%20by-AI-6558f5" /></a>
</p>

**Terressamation** is a free, self-hosted studio for building and running AI automations on a visual canvas. It is a **free n8n alternative made by AI**, built for **free AI automations**: no account, no seat limits, no paywalled run history, and no paid tier. Bring your own model, use the built-in offline Demo AI, or run free local models with Ollama. Your workflows, execution logs, and encrypted credentials stay in your own data folder.

**Static preview:** <https://caydenprice.github.io/terressamation/> — a plain HTML and CSS launch page on GitHub Pages with no scripts, forms, or tracking. The full studio runs on your machine.

![Terressamation Studio dashboard](screenshots/dashboard.png)

## Why Terressamation

- **Free and open source (MIT).** No open-core paywall and no license key. Every feature in this repository is available to everyone.
- **An n8n alternative without the bill.** Covers the core workflow loop (visual canvas, branches, expressions, retries, sub-workflows, webhooks, schedules, forms, chat, version history, REST API) under a plain MIT license instead of a fair-code license.
- **Runs on your machine.** One Node.js process serves the UI, API, webhooks, forms, chat pages, and scheduler. State is plain JSON in `TERRESSAMATION_DATA_DIR`.
- **AI without a bill to start.** Demo AI works offline. Ollama runs locally for free. OpenAI-compatible endpoints and AI Horde are optional.
- **Phone ready.** Responsive studio and builder layouts, a web app manifest, and a Home Screen web clip for iPhone and iPad.
- **Inspectable by default.** Every run shows each step's input, output, timing, logs, and error. Export and import use plain JSON.

## Made by AI

Terressamation is made by AI. The Freebuff coding agent wrote the code, tests, docs, and artwork with human direction and review. Every release passes the same automated self-check: typecheck, unit and API tests, a production build, and a production-server smoke test.

The goal is a **free n8n alternative** for **free AI automations**: start offline with Demo AI, run models locally with Ollama, or connect any OpenAI-compatible endpoint when you want more power. There is no paid tier and no license key.

## Screenshots

| Builder | Run inspector |
| --- | --- |
| ![Workflow builder](screenshots/builder.png) | ![Run panel](screenshots/run-panel.png) |

| Templates | Runs | Connections |
| --- | --- | --- |
| ![Templates gallery](screenshots/templates.png) | ![Run history](screenshots/executions.png) | ![Connections](screenshots/connections.png) |

| iPhone home + web clip tip | Mobile builder |
| --- | --- |
| ![Terressamation on iPhone with the Add to Home Screen tip](screenshots/mobile-home.png) | ![Terressamation builder on a phone](screenshots/mobile-builder.png) |

More views (mobile menu, mobile templates, export menu) are in [`screenshots/`](screenshots).

## Quick start

Requires **Node.js 20.19 or newer**.

```bash
git clone https://github.com/CaydenPrice/terressamation.git
cd terressamation
npm ci
npm run dev
```

| Service | URL |
| --- | --- |
| Studio | <http://localhost:3000> |
| API | <http://localhost:3001> (the web dev server proxies `/api` to it) |
| Data | `./.data/` |

The first start seeds example workflows and real demo runs. No sign-up or API key is needed in development. The dev server is open on your machine, so do not expose it to the internet.

Production mode builds the UI and serves the app and API from one port:

```bash
npm run build
npm start
```

The production server listens on <http://localhost:3000> by default. Set `PORT` to change it. Production locks the studio with one access key: set `TERRESSAMATION_ACCESS_KEY` before the first start, or use the key Terressamation generates in `<data folder>/access-key.txt`. Enter that key on the unlock screen. Only `/api/health` and the public trigger routes stay open without it.

If you use a remote preview hostname for the dev server, allow it with `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=<host>` and restart `npm run dev`.

## Mobile and iPhone web clip

Terressamation works on phones and tablets. The studio, Templates, Runs, Connections, Guide, builder, and public form and chat pages adapt to narrow screens. Touch targets are easier to hit, fields use 16px text so iOS Safari does not zoom when you focus them, and layouts respect notches and the Home indicator.

**Add Terressamation to your iPhone Home Screen:**

1. Open your Terressamation URL in **Safari** on iPhone or iPad.
2. Tap **Share**.
3. Tap **Add to Home Screen**, then tap **Add**.

The new **Terressamation** icon opens the studio full screen as a web clip. On iPhone and iPad, the studio shows a small tip with these steps, and the tip stays hidden after you dismiss it or once you open the installed web clip. On Android, choose **Install app** or **Add to Home screen** in Chrome.

The app ships `public/manifest.webmanifest`, `public/apple-touch-icon.png`, and 192px, 512px, and maskable PNG icons. A web clip still needs network access to your server; it does not run workflows on the phone.

## Docker Compose

```bash
docker compose up --build -d
```

Open <http://localhost:3000>. The compose file mounts a named volume at `/data` for workflows, runs, credentials, variables, workflow versions, API key hashes, scheduler state, and the generated access key.

Production locks the studio with one access key. On first start Terressamation saves it to `/data/access-key.txt`. Read it with `docker compose exec terressamation cat /data/access-key.txt` and enter it on the unlock screen. To choose your own, set `TERRESSAMATION_ACCESS_KEY` in `.env` before the first start.

For stable credential encryption across rebuilds, set a secret key before the first start:

```bash
# .env next to docker-compose.yml (never commit this file)
TERRESSAMATION_ENCRYPTION_KEY=replace-with-a-long-random-secret
```

If you omit it, Terressamation generates `/data/secret.key` inside the volume. Keep that volume and key safe: losing the key makes saved credentials unreadable. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for backups, reverse proxy, and hardening.

## What is included

### Node library

30+ node types over six categories. Every node processes a list of items, like n8n.

| Category | Nodes |
| --- | --- |
| **Triggers** | Manual Trigger, Webhook Trigger (optional header-token auth), Schedule Trigger, Form Trigger, Chat Trigger |
| **AI** | AI Agent, AI Summarizer, AI Classifier, AI Extract, AI Sentiment, AI Translate |
| **Logic** | IF, Filter, Switch |
| **Data** | Split Out, Aggregate, Limit, Sort, Remove Duplicates, JSON, CSV |
| **Core** | HTTP Request, Edit Fields, Code, Merge, Wait, Date & Time, Crypto, Sub-workflow, Respond to Webhook |
| **Actions** | Slack, Discord |

Branches use named outputs (`true` / `false`, `kept` / `discarded`, `case1`–`case3` / `no match`). Merge joins two inputs. Code runs JavaScript with `$input.all()`, `$json`, `$itemIndex`, `$now`, top-level `await`, and captured `console.log`. The full list is in [`docs/FEATURES.md`](docs/FEATURES.md).

![Node inspector](screenshots/inspector.png)

### Editor and runtime

- **Visual builder:** click-to-add or drag-and-drop, typed ports, loop and duplicate-link prevention, undo/redo, autosave, minimap, fit-to-view, node search (`N` / `/`), and a keyboard shortcuts panel (`?`).
- **Step testing:** run the whole workflow or inspect any step's input, output, logs, and timing. Skipped and failed nodes are marked on the canvas.
- **Reliability:** per-node **retry on fail** (max tries and wait), per-node **continue on error**, workflow error mode, and a workflow setting to run an **error workflow** when a run fails.
- **Version history:** every save snapshots the previous version. Browse and restore earlier versions from the builder; the current state is snapshotted before a restore.
- **Templates:** a gallery of 12 editable, runnable blueprints across sales, support, research, marketing, finance, productivity, hiring, engineering, and operations. Start from one with a click or describe your task in the prompt bar on the Studio page.
- **Connections:** AI and HTTP header credentials encrypted at rest with AES-256-GCM. Test AI connections from the Connections page.
- **Runs:** searchable, filterable history with a step timeline and copyable JSON. Re-run any execution with the original trigger input.
- **Variables:** instance-level values read with `{{ $vars.name }}` in any expression.
- **Import / export:** Terressamation JSON and best-effort n8n JSON, with secrets stripped from both.
- **In-app Guide:** a built-in handbook with a quick start, node library, honest n8n feature comparison, and planned features. Press `?` in the builder for the shortcut list.

### Public triggers

| Trigger | How it starts | Entry point |
| --- | --- | --- |
| **Manual** | Run button in the builder, API, or CLI-style `curl` | Builder / `POST /api/workflows/:id/run` |
| **Webhook** | HTTP request while the workflow is **Live** | `/api/webhooks/<path>` |
| **Schedule** | Every N minutes, every N hours, or daily at a time while the server runs | Background scheduler |
| **Form** | A hosted form page that anyone can fill in while the workflow is **Live** | `/forms/<path>` |
| **Chat** | A hosted chat page backed by the workflow's AI step while the workflow is **Live** | `/chat/<path>` |

- **Webhook auth:** choose header-token auth on the Webhook Trigger and Terressamation rejects requests that do not carry the matching header with `401`.
- **Form fields:** define fields as JSON (`text`, `email`, `textarea`, `number`, `select`, `checkbox`), choose a title, submit label, and success message. The trigger emits `{ body, query, headers, method }`.
- **Chat:** the trigger emits `{ message, sessionId, history }`. The reply is taken from the first output field found among `reply`, `text`, `answer`, `message`, `output`, `summary`, or `translation`.
- **Custom responses:** add a Respond to Webhook node to set the status, headers, and body returned to a webhook or form caller.
- **Publish first:** webhooks, forms, and chat only accept requests while the workflow is **Live**. A draft returns `404` (or an inactive notice on the hosted form and chat pages).

### Expressions

Any text field can use `{{ ... }}` expressions. A field that is exactly one expression keeps its type (number, object, array, boolean). Mixed text becomes a string.

| Expression | Value |
| --- | --- |
| `{{ $json.email }}` | Field from the current item |
| `{{ $json.data.amount }}` | Nested field |
| `{{ $node["Read the lead"].json.data.name }}` | First output item of an earlier node, by node name |
| `{{ $now }}` | Current ISO timestamp |
| `{{ $today }}` | Today's date (`YYYY-MM-DD`) |
| `{{ $itemIndex }}` | Zero-based item index |
| `{{ $workflow.name }}` | Workflow name |
| `{{ $execution.id }}` | Current execution id |
| `{{ $vars.COMPANY_NAME }}` | Instance variable from the Variables page |

Example: `Write a reply to {{ $json.data.name }} about {{ $json.data.need }}.`

### Built-in nodes worth knowing

- **Date & Time:** format a date with tokens such as `YYYY-MM-DD HH:mm`, add or subtract minutes, hours, days, or weeks, or emit the current time.
- **Crypto:** hash text (`sha256`, `sha1`, `sha512`, `md5`), create an HMAC signature, or generate a UUID.
- **CSV:** parse CSV text into items (with or without a header row) or turn items into CSV text.
- **Sub-workflow:** call another workflow by exact name or ID, wait for its result, and use the child's output as this step's output. Recursion is limited to 4 levels.
- **Respond to Webhook:** set the HTTP status, headers, and body returned by a webhook or form request. Without it, webhook callers get Terressamation's standard JSON summary and form callers get the configured success message.

## AI providers

Choose a provider in the **AI provider & model** section of any AI node.

| Provider | Cost / key | Notes |
| --- | --- | --- |
| **Demo AI** (default) | Free, offline, no key | Deterministic drafts built for the templates and tests. It is not a real language model and does not call any network service. |
| **Ollama** | Free on your machine, no key | Default URL `http://127.0.0.1:11434`. Run `ollama pull gemma4:e2b` (or set another model in the node). Example install: `curl -fsSL https://ollama.com/install.sh \| sh`. Defaults can be changed with `OLLAMA_URL` and `OLLAMA_MODEL`. |
| **OpenAI-compatible API** | Your provider's key | Add a connection on **Connections** (base URL + API key), or set `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL`. Default base URL is `https://api.openai.com/v1`. Works with OpenAI-compatible servers; model names and prices depend on the provider. |
| **AI Horde** | Free community, no key | Uses `https://oai.aihorde.net/v1`. Leave the model blank or `auto` to pick the first online model. Anonymous requests have low priority, and prompts are processed by volunteers — do not send confidential data. |

Terressamation has no paid tier. Hosted AI providers have their own terms, quotas, and prices, and free endpoints can change. Demo AI is the only provider that works with no setup; connect Ollama or an API key for real generation without the demo notice on Translate.

Credentials are stored separately from workflows. Export files never include API keys or credential data.

## Import and export

- **Export from the builder:** **Terressamation JSON** or **n8n JSON**.
- **Import:** use **Import JSON** on the Studio dashboard or **Import JSON file** in the builder's export menu. Import creates a new workflow and opens it; it never runs on import.
- **Terressamation JSON** round-trips nodes, edges, positions, configs, tags, and settings.
- **n8n JSON** is a **best-effort** mapping for core nodes, connections, and branch order. AI nodes map to generic LLM-chain placeholders, Slack/Discord map to webhook-style actions with notes, and unsupported nodes are skipped with a warning. Newer Terressamation-only node types may arrive as placeholders or be skipped. Re-importing an n8n file has not been tested against a live n8n instance; always review an imported workflow before running it.
- **Secrets are stripped:** API-key/password/token fields, connection ids, webhook token settings, and sensitive `Authorization` / `Cookie` / API-key header and query rows are removed from exports. Slack/Discord webhook URLs and any secret typed directly into a URL, body, prompt, or Code node remain in the config — treat exported workflows as shareable only with people you trust.

## REST API v1

Programmatic access uses API keys created on the **Developers** page (or `POST /api/api-keys`). Send a key as `Authorization: Bearer <key>` or `X-API-Key: <key>`.

```bash
KEY="trm_..."   # shown once when created

curl -s http://localhost:3000/api/v1/workflows \
  -H "Authorization: Bearer $KEY"
```

Endpoints cover workflows (list, create, get, update, delete, activate, deactivate, run), executions (list, get, retry), templates, and the node catalog. See [`docs/API.md`](docs/API.md) for the full reference and examples.

The browser UI uses the internal `/api` routes and sends the studio access key after you unlock the UI. Production requires that key; development runs open unless `TERRESSAMATION_ACCESS_KEY` is set. API keys are for `/api/v1` only and do not unlock the studio. Use TLS and an extra proxy or network layer for public deployments.

## Variables

Store shared values on the **Variables** page and read them with `{{ $vars.NAME }}`. Names start with a letter or underscore and contain letters, numbers, and underscores. Variables are plain values, not secrets: use Connections for credentials.

## Security posture

- **Studio access key.** Production requires one shared access key for the studio UI and internal `/api` routes. Set `TERRESSAMATION_ACCESS_KEY` or use the generated `access-key.txt` (mode `600`). There are no per-user accounts, roles, or teams yet. Development is open unless you set a key.
- **Credentials at rest.** Secret values are encrypted with **AES-256-GCM** using `TERRESSAMATION_ENCRYPTION_KEY` (hashed with SHA-256) or a generated `.data/secret.key` file with mode `600`. The API returns only metadata and a masked hint; credentials are decrypted only on the server during a run.
- **Webhooks, forms, and chat are public by design.** Anyone who knows a Live webhook path, form path, or chat path can trigger that workflow, subject to webhook header-token auth. Use unguessable paths for forms and chat, and enable header auth on webhooks. Sensitive request headers are redacted from saved run data.
- **API keys are stored hashed** and shown once at creation. Revoke keys you no longer use.
- **Request guards.** Cross-origin writes to studio routes are blocked, public routes have per-IP rate limits, wrong access keys are rate limited, and production responses include security headers and a strict CSP. Workflows are capped at 300 nodes and 600 connections.
- **Code node runs trusted JavaScript in-process** with normal Node.js privileges. It is not a sandbox. Only run workflows you wrote or reviewed.
- **Outbound HTTP is unrestricted by default.** HTTP Request, webhooks, Slack, Discord, and AI connections can reach any host the server can reach, including private networks. Run Terressamation in a network with appropriate egress limits and never pass untrusted users the ability to edit workflows.
- **No audit log, SSO, or MFA.** Rate limits are in memory per IP; put Terressamation behind an extra authenticating proxy for high-traffic or multi-user deployments, keep it on a private network, and back up your data folder.

To report a vulnerability, follow [`SECURITY.md`](SECURITY.md).

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Production server port (`npm start`) |
| `API_PORT` | `3001` | Dev API port (`npm run dev`) |
| `TERRESSAMATION_DATA_DIR` | `./.data` (Docker: `/data`) | Folder for workflows, executions, credentials, variables, versions, API keys, and schedules |
| `TERRESSAMATION_ENCRYPTION_KEY` | generated `.data/secret.key` | Key material for encrypting credential values |
| `TERRESSAMATION_ACCESS_KEY` | generated in production | Studio access key for the UI and internal API. Required in production unless set here |
| `TERRESSAMATION_ALLOW_OPEN` | — | Set to `true` to run production without a studio access key (not recommended) |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Default Ollama server when no connection is selected |
| `OLLAMA_MODEL` | `gemma4:e2b` | Default Ollama model when the node's model is empty |
| `OPENAI_API_KEY` | — | Fallback API key for OpenAI-compatible nodes without a connection |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Fallback base URL for OpenAI-compatible nodes |
| `OPENAI_MODEL` | `gpt-4o-mini` | Fallback model for OpenAI-compatible nodes |

## Checks

```bash
npm run check            # full self-check (same as: node scripts/self-check.mjs)
npm test                 # Vitest unit tests
npm run typecheck        # tsc --noEmit
npm run build            # typecheck + Vite production build
```

`npm run check` runs typecheck, the test suite, a production build, and a production-server smoke test on a temporary data directory. The smoke test boots the built app, checks static files and SPA fallback, seeded data, template creation and execution, webhooks, credentials, and error responses. The latest summary is written to `.logs/self-check.json`. The same command runs in GitHub Actions on pushes and pull requests.

## Architecture

```text
shared/                 Shared TypeScript contracts
  types.ts              Workflows, nodes, executions, credentials, variables, versions, API keys
  catalog.ts            Node definitions, fields, defaults, summaries
  templates.ts          Runnable blueprints + instantiateTemplate()
  schedule.ts           Next-run and description helpers

server/                 Express API + workflow engine (run with tsx)
  index.ts              Boot, seed, static serving in --prod, graceful shutdown
  app.ts                In-app REST API, public REST v1, webhooks, forms, chat
  store.ts              Atomic JSON files + AES-256-GCM credential vault
  engine.ts             DAG execution, node handlers, retries, sub-workflows
  ai.ts                 Demo AI, Ollama, OpenAI-compatible, AI Horde clients
  expression.ts         {{ ... }} evaluation context
  scheduler.ts          Polling schedule runner
  seed.ts               Seeds example workflows and real runs

src/                    React 19 + Vite UI
  pages/                Studio, Templates, Runs, Connections, Variables, Developers, Guide,
                        public Form and Chat pages
  builder/              Canvas (@xyflow/react), nodes, palette, topbar, inspector, run panel
  components/           Shell/sidebar, modals, toasts, mini-flow previews, import controls
  lib/                  Typed API client, workflow helpers, n8n/Terressamation converters
  store/                Zustand app store
  styles/               Design tokens and page/builder styles

public/                 Favicon, web app manifest, Apple touch icon, and app icons
assets/                 Repository logo, banner, and social preview image
scripts/                Dev runner, self-check orchestrator, API smoke harness
tests/                  Vitest suites for engine, AI, expressions, API, store, scheduler,
                        n8n conversion, template quality, and contracts
docs/                   Feature map, API reference, architecture, deployment, roadmap
```

More detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## How Terressamation compares with n8n

n8n is a mature automation platform with 400+ integrations, AI sub-nodes, enterprise controls, and queue-based scaling. Terressamation is a free, MIT-licensed, self-hosted studio that covers the core workflow-building loop and adds a few opinionated extras. This table is a summary; the item-by-item checklist is in [`docs/FEATURES.md`](docs/FEATURES.md).

| Area | Terressamation | n8n (typical self-hosted) |
| --- | --- | --- |
| License | MIT | Sustainable Use License (source-available, fair-code) |
| Visual builder, branches, merge | Shipped | Shipped |
| Item-array execution, `{{ }}` expressions | Shipped | Shipped |
| Core logic/data nodes | 32 node types | 400+ integration and core nodes |
| HTTP Request + generic webhooks | Shipped | Shipped |
| App integrations (Slack, Discord, generic HTTP) | Partial — incoming webhooks + HTTP Request | Broad native catalog |
| Triggers | Manual, Webhook, Schedule, Form, Chat | Manual, Webhook, Schedule, Form, Chat, app triggers, MCP, evaluation |
| Code node | JavaScript, in-process | JavaScript and Python, task runners |
| Retry / on-error / error workflow | Shipped | Shipped |
| Sub-workflows | Shipped (by name or ID, depth-limited) | Shipped |
| Version history + restore | Shipped (local snapshots) | Paid/enterprise feature |
| Variables | Shipped (`$vars`) | Paid/enterprise feature in self-hosted |
| Credentials | Encrypted AI + HTTP header connections | Many auth types, OAuth, external secret stores |
| Public REST API + keys | Shipped (`/api/v1`) | Shipped |
| AI | 6 AI nodes, 4 providers incl. offline Demo AI | LangChain-based agents, tools, memory, vector stores, embeddings |
| MCP | Planned | MCP client tool and server trigger |
| Multi-user, RBAC, SSO | Not yet — single-user | Free user management; RBAC/SSO in paid tiers |
| Queue mode / workers | Not yet — single process | Available self-hosted |
| Observability | Run logs, per-step I/O, `/api/health` | Metrics, log streaming, tracing (tier-dependent) |
| Built-in auth for the UI | Shipped — one shared access key in production (no user accounts or roles) | Yes |

## Limitations and not-done-yet

- Single-user and local-first: one shared studio access key, but no user accounts, roles, shared workspaces, SSO, or audit log.
- JSON files and one Node process: no queue mode, worker processes, or horizontal scaling. A run executes in the server process, and the server handles one trigger run at a time per request; long Wait nodes tie up that run.
- Not all n8n integrations exist. Use HTTP Request with optional encrypted header auth for anything not built in.
- Code node supports JavaScript only and is not sandboxed.
- No OAuth app connections, app-specific triggers, vector stores, embeddings, agent tools, or MCP.
- Wait is a short pause (max 60 seconds); there are no long-lived human approval waits.
- Webhooks, schedules, forms, and chat run only while the server process is running.
- Demo AI is deterministic and intentionally limited; real generation needs Ollama, an OpenAI-compatible provider, or AI Horde.
- n8n import/export is best-effort and is not validated against a live n8n instance.
- Automated checks cover the server, engine, API, and pure UI libraries plus a production smoke run. Browser interactions are checked manually in Chromium; there is no committed cross-browser end-to-end suite.
- A web clip opens full screen but has no offline mode or service worker. It needs a live connection to your server. Complex workflows are easier to edit on a larger screen, though the builder works on phones.

See [`docs/FEATURES.md`](docs/FEATURES.md) for the complete status list and [`docs/ROADMAP.md`](docs/ROADMAP.md) for what comes next.

## Sponsors

**Terressamation is open to sponsors.** The project has no paid tier and no open-core paywall. Sponsors pay for the time it takes to keep it that way.

- **GitHub Sponsors:** <https://github.com/sponsors/CaydenPrice>
- The repository includes [`.github/FUNDING.yml`](.github/FUNDING.yml), so GitHub can show a **Sponsor** button on the repo.
- The Studio home page has three sponsor slots. Add your logo and link in [`src/lib/sponsors.ts`](src/lib/sponsors.ts). Sponsors never change what stays free: no sponsored features, no ads, and no tracking.

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md), follow the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and run `npm run check` before opening a pull request. Security reports go through the private process in [`SECURITY.md`](SECURITY.md).

- [Feature map](docs/FEATURES.md)
- [Roadmap](docs/ROADMAP.md)
- [API reference](docs/API.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Deployment guide](docs/DEPLOYMENT.md)
- [Changelog](CHANGELOG.md)

## License

MIT — see [LICENSE](LICENSE).

Made by AI with Freebuff. Open to sponsors on [GitHub Sponsors](https://github.com/sponsors/CaydenPrice).
