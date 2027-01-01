# Roadmap

This roadmap is directional, not a promise. Priorities can change based on feedback, security work, and contributor interest. Items marked "later" need design work before they are ready to build.

For the current status of every feature, see [`FEATURES.md`](FEATURES.md).

## Recently shipped

- **Schedules:** cron expressions (5 fields, or 6 with leading seconds; lists, ranges, steps, and names), an IANA workflow timezone setting, and DST-safe daily and cron runs. The timezone can be cleared again.
- **Builder tools:** multi-select (Shift/Ctrl/Cmd-click or Shift-drag), copy/cut/paste/duplicate, a searchable Templates drawer that inserts steps with one undo step, and a Checks linter with Copy report and publish preflight.
- **Versions and imports:** **Compare** shows a visual diff between a saved version and the current workflow (secret-looking values hidden; whole-version restore with confirmation), and imports show a summary preview with warnings before anything is created.
- **Runs and outputs:** JSON / Table / Schema data views, shareable `/executions/<id>` run links with **Copy link**, and one-click **Open form**, **Open chat**, and **Test webhook** links on Live workflow cards.
- **API and security:** REST API key scopes (`read`, `run`, `write`), optional expiry (1–3650 days or never), expired-key 401 and missing-scope 403 responses in both editions, and an OpenAPI 3.1 spec at `/openapi.yaml` (also linked from [API.md](API.md) and the Documentation tab).
- **Connections and Variables:** the Variables page now uses app links to Connections and Developers (no 404), `/api-keys` and `/keys` go to Developers, and Connections links to Developers for REST API keys and explains browser-edition local-only storage.
- **New nodes:** Stop and Error, GraphQL Request (with the shared outbound guard), and Markdown (safe Markdown to HTML and HTML to Markdown).
- **CLI:** `npm run workflow -- run` and `test` for exported Terressamation or n8n workflows and cases files; see [CLI.md](CLI.md).
- **Retention controls:** **Runs → Retention** keeps the last 10–5,000 runs (default 500) and can delete runs older than 1–3,650 days; cleanup applies immediately, on new runs, and on startup in both editions. The server policy is saved in `retention.json`.
- **Expression helpers:** autocomplete inside `{{ }}` for built-in roots, workspace variables, and step names, plus a live sample preview in Inspector text fields using the safe expression interpreter.
- **Webhook auth:** Header token, Basic auth, and HMAC-SHA256 signatures over the raw request body (no timestamp tolerance or replay protection yet), with signature redaction and export scrubbing.
- **Workflow timeout:** optional 1–600 second limit in workflow settings, enforced across nodes, waits, retries, network calls, and sub-workflows in both editions.

Some roadmap items below remain partly open: version compare restores whole versions (not single fields), and run links point to the same browser or server where the run exists (not signed or expiring links).

## Now (next stretch)

### Make the public surface safer and clearer

- **Custom outbound allow/deny lists.** The default outbound host guard is shipped; add optional per-instance allow and deny lists for HTTP Request, webhooks, Slack, Discord, and AI connections.
- **Webhook request log.** Recent attempts per Live webhook, with auth failures, method mismatches, and one-click replay.
- **Secret scanning in exports.** Extend scrubbing and warnings to look-alike keys typed into URLs, bodies, prompts, and Slack/Discord webhook URLs.

### Finish the everyday builder loop

- **Error output branch.** Let a node route failures separately instead of only stopping or continuing with an `error` field.
- **Pin data.** Save sample output on a node for testing downstream steps without calling APIs.
- **Version compare follow-ups.** Restore individual fields or nodes from a diff, show version diffs for runs, and export or share a saved version.
- **Sticky notes and canvas annotations.** Free-floating sticky notes alongside the existing per-node notes.
- **Expression picker follow-ups.** Add drag-to-map pills for fields and steps, and let the live preview use a real step output or test run instead of sample data only.

### Frictionless shareable automations

- **Form improvements:** multi-field layout, select options editor, required markers, custom thank-you page, and per-form submission limits.
- **Chat improvements:** streaming replies, conversation history sent to the model, and a small embeddable script tag.
- **Expiring and revocable public links.** Optional expiry and submission caps for forms, chat, and webhooks.

### Project polish

- **Dark mode and reduced-motion audit.** Keep the warm paper theme as default, add a dark counterpart, and verify WCAG 2.2 AA contrast and keyboard flows.
- **Playwright end-to-end suite** in CI covering the core editor, run, webhook, form, chat, and API flows.

## Next

### AI that is useful without a cloud bill

- **AI Agent with tools.** Call workflows, HTTP requests, and simple built-in tools; require explicit approval for side effects.
- **Knowledge and RAG nodes.** Document loading, chunking, embeddings, an in-memory or SQLite vector store, and a retrieval step that works offline with Ollama embeddings.
- **Provider model discovery.** List available Ollama and OpenAI-compatible models in the node inspector instead of typing names.
- **AI provider failover.** Try a fallback provider or model when the first fails.
- **Token, cost, and latency estimates** per run and per workflow, with optional monthly budgets.
- **Evaluation runs.** Define a small dataset, run a workflow against it, assert output conditions, and compare versions.
- **MCP client and server.** Let AI steps call MCP tools and expose a workflow as an MCP tool with explicit permissions.

### More integrations, the careful way

- **High-use app nodes:** email (SMTP/API), Google Sheets, Airtable, Notion, GitHub, Telegram, and RSS.
- **OAuth2 and API-key connection types** with a secure redirect flow.
- **Polling trigger helper** for feeds and APIs without webhooks.
- **Community nodes:** a signed manifest format, install-on-purpose flow, compatibility checks, and clear trust warnings.

### Teams and operations

- **Users and roles:** owner, editor, viewer; workflow and credential sharing; audit log.
- **SQLite storage backend** behind the same store interface, with a migration path from JSON files.
- **Queue mode:** a worker process with Redis or a database-backed queue, concurrency limits, and graceful shutdown.
- **Metrics and tracing:** Prometheus `/metrics`, OpenTelemetry spans per execution and node, structured JSON logs.
- **Retention follow-ups:** archive runs before delete, prune by total size, track storage use, and add schedule-based cleanup.
- **Backup and restore command** for the data directory, with an integrity check.

## Later

- **Git environments.** Push and pull workflows as files, separate dev/staging/prod credentials, and promotion approvals.
- **SSO** via OIDC/SAML, SCIM, and 2FA.
- **Python code runner** and an out-of-process, sandboxed task runner for JavaScript.
- **Approval and human-in-the-loop steps** with long-lived waits and signed action links.
- **Loop / batch nodes** with safe bounded iteration, concurrency, and rate limits.
- **Binary data handling** with filesystem or S3-style storage.
- **Dry-run mode** that replaces side-effect nodes with previews.
- **AI workflow copilot** that proposes a diff before changing the graph.
- **Hosted demo** with synthetic data and guided scenarios.
- **Mobile-friendly canvas gestures** and offline read-only mode.
- **Plugin packaging** so the community can publish and version node packs.

## How to influence the roadmap

- Open a feature request issue with the job you want to get done and the workaround you use today.
- Add a reaction or use case to an existing issue.
- Pick a "Now" item and open a draft pull request early so design can be discussed.
- Read [`CONTRIBUTING.md`](../CONTRIBUTING.md) before starting.

## Non-goals for now

- Matching every one of n8n's 400+ integrations one for one. HTTP Request covers the long tail; built-in nodes should be excellent rather than numerous.
- Running a hosted multi-tenant cloud service.
- Telemetry, tracking, or account sign-up inside the app.
- Paid tiers or feature gating in this repository.
