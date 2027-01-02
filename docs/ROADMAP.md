# Roadmap

This roadmap is directional, not a promise. Priorities can change based on feedback, security work, and contributor interest. Items marked "later" need design work before they are ready to build.

For the current status of every feature, see [`FEATURES.md`](FEATURES.md).

## Recently shipped

- **Revocable public links:** form, chat, and webhook trigger cards add **Revoke link** (HTTP 410 until restored), **Restore link**, and **Rotate link** (new random path; old links return HTTP 404, with expiry, limit, and used count kept). Revoked links are skipped by Try-it links and webhook attempts are logged with outcome `revoked`.
- **Schedules:** cron expressions (5 fields, or 6 with leading seconds; lists, ranges, steps, and names), an IANA workflow timezone setting, and DST-safe daily and cron runs. The timezone can be cleared again.
- **Builder tools:** multi-select (Shift/Ctrl/Cmd-click or Shift-drag), copy/cut/paste/duplicate, a searchable Templates drawer that inserts steps with one undo step, and a Checks linter with Copy report and publish preflight.
- **Versions and imports:** **Compare** shows a visual diff between a saved version and the current workflow (secret-looking values hidden; whole-version restore or selective restore of details, node fields, notes, and steps), and imports show a summary preview with warnings before anything is created.
- **Public links and outbound policy:** form, chat, and webhook triggers can expire or stop after a set number of accepted submissions; `TERRESSAMATION_OUTBOUND_ALLOW` and `TERRESSAMATION_OUTBOUND_DENY` add host allow/deny rules on top of the SSRF guard for requests and redirect hops.
- **Builder additions:** canvas **Sticky Notes**, a **Test cases** panel that runs cases JSON against the saved workflow, **Pin output** mock data for manual tests (ignored by live runs), workflow tag editing and dashboard filtering, and **Insert data** expression pills.
- **Observability and safety:** a local **Webhook log** with redacted details and replay, an append-only local **Audit log** for security-relevant actions, opt-in structured JSON server logs with `x-request-id`, and public trigger expiry and submission caps.
- **Connections and API keys:** the Connections page lists local API key metadata without full keys; browser-edition keys and connections stay in this browser.
- **AI and expressions:** provider model discovery lists Ollama, OpenAI-compatible, and AI Horde models in AI nodes; `$if`, `$max`, and `$min` join the expression helpers.
- **Workflow locale and new nodes:** per-workflow BCP 47 locale localizes Date & Time month and weekday tokens; new **XML** and **HTML** nodes parse, build, and extract safely without extra dependencies.
- **Runs and outputs:** JSON / Table / Schema data views, shareable `/executions/<id>` run links with **Copy link**, and one-click **Open form**, **Open chat**, and **Test webhook** links on Live workflow cards.
- **API and security:** REST API key scopes (`read`, `run`, `write`), optional expiry (1–3650 days or never), expired-key 401 and missing-scope 403 responses in both editions, and an OpenAPI 3.1 spec at `/openapi.yaml` (also linked from [API.md](API.md) and the Documentation tab).
- **Connections and Variables:** the Variables page now uses app links to Connections and Developers (no 404), `/api-keys` and `/keys` go to Developers, and Connections links to Developers for REST API keys and explains browser-edition local-only storage.
- **New nodes:** Stop and Error, GraphQL Request (with the shared outbound guard), and Markdown (safe Markdown to HTML and HTML to Markdown).
- **CLI:** `npm run workflow -- run` and `test` for exported Terressamation or n8n workflows and cases files; see [CLI.md](CLI.md).
- **Retention controls:** **Runs → Retention** keeps the last 10–5,000 runs (default 500) and can delete runs older than 1–3,650 days; cleanup applies immediately, on new runs, and on startup in both editions. The server policy is saved in `retention.json`.
- **Expression helpers:** autocomplete inside `{{ }}` for built-in roots, workspace variables, and step names, plus a live sample preview in Inspector text fields using the safe expression interpreter.
- **Webhook auth:** Header token, Basic auth, and HMAC-SHA256 signatures over the raw request body (no timestamp tolerance or replay protection yet), with signature redaction and export scrubbing.
- **Workflow timeout:** optional 1–600 second limit in workflow settings, enforced across nodes, waits, retries, network calls, and sub-workflows in both editions.
- **Separate error output branch:** every action step can send failed items to its own **Error** port with an `error` field instead of stopping the run or mixing errors into normal output. Edges round-trip in Terressamation and n8n JSON.
- **Export secret scrubbing and warnings:** exports now scrub Slack and Discord webhook URLs inside free text, URL credentials and sensitive query values inside text, look-alike secret key names in bodies and config, and literal `key=value` secrets outside Code steps. Builder exports and Studio workflow card downloads scan the file for likely secrets in free-text fields and ask for confirmation when they find any, so no Studio workflow download path skips the scan.
- **Templates and guided tutorials:** practical ready-to-use templates across everyday and work tasks, plus two start-here **Tutorial** templates listed first in the Template gallery. Tutorials use canvas sticky notes and simple no-code steps to explain opening a step, using the Inspector, running a workflow, reading the Run panel, saving, going Live, and browsing Templates and Connections.
- **Dark theme:** an optional dark counterpart for the warm paper theme, toggled from the sidebar footer and saved per browser, with dark styles for the studio, builder, inspector, run panels, public pages, webhook log, and test cases plus AA contrast checks.

Some roadmap items below remain partly open: version compare restores whole versions (not single fields), and run links point to the same browser or server where the run exists (not signed or expiring links).

## Now (next stretch)

### Finish the everyday builder loop


- **Version compare follow-ups.** Show version diffs for runs, and export or share a saved version.
- **Expression picker follow-ups.** Add drag-to-map pills for fields and steps, and let the live preview use a real step output or test run instead of sample data only.

### Frictionless shareable automations

- **Form improvements:** multi-field layout, select options editor, required markers, and a custom thank-you page. Per-form expiry and submission caps are shipped.
- **Chat improvements:** streaming replies, conversation history sent to the model, and a small embeddable script tag.

### Project polish

- **Playwright end-to-end suite** in CI covering the core editor, run, webhook, form, chat, and API flows.

## Next

### AI that is useful without a cloud bill

- **AI Agent with tools.** Call workflows, HTTP requests, and simple built-in tools; require explicit approval for side effects.
- **Knowledge and RAG nodes.** Document loading, chunking, embeddings, an in-memory or SQLite vector store, and a retrieval step that works offline with Ollama embeddings.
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

- **Users and roles:** owner, editor, viewer; workflow and credential sharing. A local single-user audit log is shipped.
- **SQLite storage backend** behind the same store interface, with a migration path from JSON files.
- **Queue mode:** a worker process with Redis or a database-backed queue, concurrency limits, and graceful shutdown.
- **Metrics and tracing:** Prometheus `/metrics`, OpenTelemetry spans per execution and node.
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
