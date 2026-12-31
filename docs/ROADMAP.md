# Roadmap

This roadmap is directional, not a promise. Priorities can change based on feedback, security work, and contributor interest. Items marked "later" need design work before they are ready to build.

For the current status of every feature, see [`FEATURES.md`](FEATURES.md).

## Now (next stretch)

### Make the public surface safer and clearer

- **SSRF and outbound host guard.** Optional allow/deny lists for HTTP Request, webhooks, Slack, Discord, and AI connections, with clear defaults for private networks.
- **Workflow linter / preflight.** Catch unconnected required fields, missing webhook paths, duplicate form paths, dead ends, and likely secrets in ordinary fields before running or publishing.
- **Webhook request log.** Recent attempts per Live webhook, with auth failures, method mismatches, and one-click replay.
- **Secret scanning in exports.** Extend scrubbing and warnings to look-alike keys typed into URLs, bodies, prompts, and Slack/Discord webhook URLs.

### Finish the everyday builder loop

- **Cron expressions and timezone-aware schedules.** Add cron syntax, seconds, weekly schedules, and a workflow timezone that actually applies to daily triggers.
- **Error output branch.** Let a node route failures separately instead of only stopping or continuing with an `error` field.
- **Pin data.** Save sample output on a node for testing downstream steps without calling APIs.
- **Version diff.** Compare two workflow versions and restore individual fields or nodes.
- **Copy/paste, duplicate node, and multi-select** in the builder.
- **In-canvas table and schema views** alongside the JSON view for step output.

### Frictionless shareable automations

- **Form improvements:** multi-field layout, select options editor, required markers, custom thank-you page, and per-form submission limits.
- **Chat improvements:** streaming replies, conversation history sent to the model, and a small embeddable script tag.
- **Expiring and revocable public links.** Optional expiry and submission caps for forms, chat, and webhooks.
- **One-click "Try it" links** for Live forms and chat on the workflow card.

### Project polish

- **OpenAPI document** generated from the REST v1 routes, plus a rendered reference.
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

- **High-use app nodes:** email (SMTP/API), Google Sheets, Airtable, Notion, GitHub, Telegram, RSS, and generic GraphQL.
- **OAuth2 and API-key connection types** with a secure redirect flow.
- **Polling trigger helper** for feeds and APIs without webhooks.
- **Community nodes:** a signed manifest format, install-on-purpose flow, compatibility checks, and clear trust warnings.

### Teams and operations

- **Users and roles:** owner, editor, viewer; workflow and credential sharing; audit log.
- **API tokens with scopes** and optional expiry.
- **SQLite storage backend** behind the same store interface, with a migration path from JSON files.
- **Queue mode:** a worker process with Redis or a database-backed queue, concurrency limits, and graceful shutdown.
- **Metrics and tracing:** Prometheus `/metrics`, OpenTelemetry spans per execution and node, structured JSON logs.
- **Retention controls:** prune runs by age, count, or size; archive before delete.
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
