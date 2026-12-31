<p align="center">
  <img src="assets/logo.svg" alt="Terressamation logo" width="104" height="104" />
</p>

<h1 align="center">Terressamation</h1>

<p align="center">
  <strong>Free AI automations, right in your browser.</strong><br />
  A free n8n alternative made by AI, for free AI automations.<br />
  No account. No install. No cloud.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-181914?style=flat-square" alt="License: MIT" /></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-1.4.0-0f9d7a?style=flat-square" alt="Version 1.4.0" /></a>
  <a href="https://caydenprice.github.io/terressamation/"><img src="https://img.shields.io/badge/browser_edition-live-d6fb5a?style=flat-square&labelColor=181914" alt="Browser edition is live" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%E2%89%A520.19-0f9d7a?style=flat-square" alt="Node.js 20.19 or newer" /></a>
  <a href="https://github.com/sponsors/CaydenPrice"><img src="https://img.shields.io/badge/sponsors-welcome-ff6b45?style=flat-square" alt="Sponsors welcome" /></a>
  <a href="#made-by-ai"><img src="https://img.shields.io/badge/made_by-AI-6558f5?style=flat-square" alt="Made by AI" /></a>
</p>

<h3 align="center">
  <a href="https://caydenprice.github.io/terressamation/">▶ Open Terressamation in your browser →</a>
</h3>

<p align="center">
  <img src="assets/banner.png" alt="Terressamation — Free AI automations. No account. No cloud." width="100%" />
</p>

**Terressamation** is a free studio for building and running AI automations on a visual canvas. Open the website and the studio is there: pick a template, edit it, click **Run**, and read every step's output. It is a **free n8n alternative made by AI**, built for **free AI automations**: no account, no seat limits, no paywalled run history, and no paid tier.

- **Website (browser edition):** <https://caydenprice.github.io/terressamation/>
- **Usage guide:** [`docs/USAGE.md`](docs/USAGE.md)

![Terressamation browser edition](screenshots/web-edition-home.png)

## Try it in 30 seconds

1. Open <https://caydenprice.github.io/terressamation/> in any modern browser.
2. Click **Templates**, pick a blueprint such as **Review Responder**, and click **Use template**.
3. Click **Run**. Demo AI fills the steps, and the run panel shows each step's input, output, and timing.

No download, no account, and no API key. Your workflows, runs, and variables stay in your browser on this device. The top bar says **Browser edition** and lists which features stay local and which need the server edition.

## Why Terressamation

- **Free and open source (MIT).** No open-core paywall and no license key. Every feature in this repository is available to everyone.
- **An n8n alternative without the bill.** Covers the core workflow loop: visual canvas, branches, expressions, retries, sub-workflows, webhooks, schedules, forms, chat, version history, and a REST API, under a plain MIT license instead of a fair-code license.
- **Works in the browser.** The published site is the real studio, not a landing page. The workflow engine and Demo AI run in your browser, so there is nothing to install to start automating.
- **AI without a bill to start.** Demo AI works offline and needs no key. The server edition adds free local Ollama, OpenAI-compatible endpoints, and AI Horde.
- **Optional server edition.** The same repository includes a Node.js server for public webhooks, hosted forms and chat pages, scheduled runs, encrypted saved connections, API keys, and a shared access key.
- **Phone ready.** Responsive studio and builder layouts, a web app manifest, and a Home Screen web clip for iPhone and iPad.
- **Inspectable by default.** Every run shows each step's input, output, timing, logs, and error. Export and import use plain JSON.

## Browser edition vs server edition

| | **Browser edition** (the website) | **Server edition** (optional, self-hosted) |
| --- | --- | --- |
| Install | Nothing. Open the URL. | Node.js 20.19+ or Docker Compose |
| AI | Demo AI, free and offline | Demo AI, Ollama, OpenAI-compatible, AI Horde |
| Visual builder, 12 templates, expressions | Yes | Yes |
| Runs, step inspector, retry, history | Yes | Yes |
| Version history and restore | Yes | Yes |
| Variables and import / export | Yes | Yes |
| Where data lives | This browser's local storage | Your data folder (`./.data` or `/data`) |
| Public webhooks, hosted forms and chat | No | Yes, while the workflow is Live |
| Scheduled runs | No | Yes, while the server runs |
| Saved connections and provider keys | No | Yes, encrypted at rest |
| REST API keys (`/api/v1`) | No | Yes |
| Studio access key | Not needed | Yes, in production |

Both editions run the same code. Import and export files move workflows between them.

## Screenshots

| Browser edition home | Builder and run complete |
| --- | --- |
| ![Browser edition home](screenshots/web-edition-home.png) | ![Run complete in the browser edition](screenshots/web-edition-run.png) |

| Templates | Runs | Connections |
| --- | --- | --- |
| ![Templates gallery](screenshots/templates.png) | ![Run history](screenshots/executions.png) | ![Connections](screenshots/connections.png) |

| Builder | Run inspector | Inspector |
| --- | --- | --- |
| ![Workflow builder](screenshots/builder.png) | ![Run panel](screenshots/run-panel.png) | ![Node inspector](screenshots/inspector.png) |

| iPhone home + web clip tip | Mobile builder |
| --- | --- |
| ![Terressamation on iPhone with the Add to Home Screen tip](screenshots/mobile-home.png) | ![Terressamation builder on a phone](screenshots/mobile-builder.png) |

More views are in [`screenshots/`](screenshots).

## What is included

### Preset workflows

Twelve editable, runnable blueprints. Every one runs right away with Demo AI.

| Category | Presets |
| --- | --- |
| **Sales** | AI Lead Qualifier |
| **Support** | Support Ticket Triage, Feedback Intake, Chat Concierge, Review Responder |
| **Research** | Daily Signal |
| **Marketing** | Content Repurposer |
| **Finance** | Invoice Approver |
| **Productivity** | Meeting Follow-up |
| **Hiring** | Applicant Screener |
| **Engineering** | Bug Report Triage |
| **Operations** | Contract Reviewer |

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

Branches use named outputs (`true` / `false`, `kept` / `discarded`, `case1`–`case3` / `no match`). Merge joins two inputs. Code runs JavaScript with `$input.all()`, `$json`, `$itemIndex`, `$now`, top-level `await`, and captured `console.log`.

### Editor and runtime

- **Visual builder:** click-to-add or drag-and-drop, typed ports, loop and duplicate-link prevention, undo/redo, autosave, minimap, fit-to-view, node search (`N` / `/`), and a shortcuts panel (`?`).
- **Step testing:** run the whole workflow or inspect any step's input, output, logs, and timing. Skipped and failed nodes are marked on the canvas.
- **Reliability:** per-node **retry on fail**, per-node **continue on error**, workflow error mode, and an error workflow setting.
- **Version history:** every meaningful save snapshots the previous version. Browse and restore earlier versions from the builder.
- **Expressions:** `{{ $json.email }}`, `{{ $node["Read the lead"].json.data.name }}`, `{{ $now }}`, `{{ $today }}`, `{{ $itemIndex }}`, `{{ $workflow.name }}`, `{{ $execution.id }}`, and `{{ $vars.COMPANY_NAME }}`.
- **In-app Guide:** a built-in handbook with a quick start, node library, and an honest n8n feature comparison.

### Expressions

Any text field can use `{{ ... }}` expressions. A field that is exactly one expression keeps its type (number, object, array, boolean). Mixed text becomes a string.

| Expression | Value |
| --- | --- |
| `{{ $json.email }}` | Field from the current item |
| `{{ $json.data.amount }}` | Nested field |
| `{{ $node["Read the lead"].json.data.name }}` | First output item of an earlier node |
| `{{ $now }}` | Current ISO timestamp |
| `{{ $vars.COMPANY_NAME }}` | Instance variable from the Variables page |

Example: `Write a reply to {{ $json.data.name }} about {{ $json.data.need }}.`

## AI providers

| Provider | Where | Cost / key | Notes |
| --- | --- | --- | --- |
| **Demo AI** | Browser and server | Free, offline, no key | Deterministic drafts built for the templates and tests. Not a real language model and makes no network calls. |
| **Ollama** | Server edition | Free on your machine, no key | Default URL `http://127.0.0.1:11434`. Run `ollama pull gemma4:e2b` (or set another model in the node). |
| **OpenAI-compatible API** | Server edition | Your provider's key | Add a connection on **Connections**, or set `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL`. |
| **AI Horde** | Server edition | Free community, no key | Uses `https://oai.aihorde.net/v1`. Prompts are processed by volunteers; do not send confidential data. |

Terressamation has no paid tier. Saved connections and API keys belong to the server edition, where they are encrypted at rest and stripped from exports. In the browser edition, stick to Demo AI.

## iPhone Home Screen web clip

Open <https://caydenprice.github.io/terressamation/> in **Safari** on iPhone or iPad, tap **Share**, then **Add to Home Screen**, then **Add**. The new **Terressamation** icon opens the studio full screen like an app, with its own icon.

The studio also shows a small tip with these steps on iPhone and iPad, and the tip stays hidden after you dismiss it or open the installed web clip. On Android, choose **Install app** or **Add to Home screen** in Chrome. A web clip needs a network connection to load, and workflows and runs stay saved in that browser's local storage. See the [usage guide](docs/USAGE.md#7-iphone-and-ipad-home-screen-web-clip) for details.

## Made by AI

Terressamation is made by AI. The Freebuff coding agent wrote the code, tests, docs, and artwork with human direction and review. Every release passes the same automated self-check: typecheck, unit and API tests, a production build, and a production-server smoke test.

The goal is a **free n8n alternative** for **free AI automations**: start in the browser with Demo AI, run models locally with Ollama on your own machine, or connect any OpenAI-compatible endpoint when you want more power. There is no paid tier and no license key.

## Sponsors

**Terressamation is open to sponsors.** The project has no paid tier and no open-core paywall. Sponsors pay for the time it takes to keep it that way.

- **GitHub Sponsors:** <https://github.com/sponsors/CaydenPrice>
- The repository includes [`.github/FUNDING.yml`](.github/FUNDING.yml), so GitHub shows a **Sponsor** button on the repo.
- The Studio home page has three sponsor slots. Add your logo and link in [`src/lib/sponsors.ts`](src/lib/sponsors.ts). Sponsors never change what stays free: no sponsored features, no ads, and no tracking.

## Development and checks

For contributors who want to run or change the code:

```bash
npm ci
npm run dev       # studio + API on http://localhost:3000 (development, open on your machine)
npm run check     # typecheck, tests, production build, smoke test
npm run build:web # rebuild the browser edition into docs/ for GitHub Pages
```

The browser edition is a static build of the same React studio. It swaps the Express API for an in-browser backend (`src/lib/browser/`) that runs the workflow engine and Demo AI, and saves data in local storage. The server edition keeps all features and adds the server-only ones listed above.

```text
shared/                 Shared TypeScript contracts, node catalog, templates
server/                 Express API, workflow engine, AI clients, scheduler, store
src/                    React 19 + Vite UI
  lib/browser/          Browser edition backend, local store, crypto stand-in
  pages/                Studio, Templates, Runs, Connections, Variables, Developers, Guide
  builder/              Canvas, nodes, palette, inspector, run panel
docs/                   Browser edition build (GitHub Pages) + feature, API, architecture, usage guides
assets/                 Repository logo, banner, and social preview image
tests/                  Vitest suites for engine, AI, API, store, browser edition, templates
```

- [Usage guide](docs/USAGE.md)
- [Feature map](docs/FEATURES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Roadmap](docs/ROADMAP.md)
- [Changelog](CHANGELOG.md)

## Limitations

- The browser edition keeps data in one browser and one device. Public webhooks, hosted forms and chat links, automatic schedules, saved connections, and REST API keys need the server edition.
- The server edition is single-user: one shared studio access key, with no user accounts, roles, SSO, or audit log.
- JSON files and one Node process: no queue mode or worker processes.
- Not all n8n integrations exist. Use HTTP Request with optional encrypted header auth on the server edition for anything not built in.
- Demo AI is deterministic and intentionally limited. Real generation needs Ollama, an OpenAI-compatible provider, or AI Horde on the server edition.
- Code nodes run JavaScript in-process and are not sandboxed. Only run workflows you wrote or reviewed.
- n8n import/export is best-effort and is not validated against a live n8n instance.

See [`docs/FEATURES.md`](docs/FEATURES.md) for the complete status list and [`docs/ROADMAP.md`](docs/ROADMAP.md) for what comes next.

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md), follow the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and run `npm run check` before opening a pull request. Security reports go through the private process in [`SECURITY.md`](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).

Made by AI with Freebuff. Open to sponsors on [GitHub Sponsors](https://github.com/sponsors/CaydenPrice).
