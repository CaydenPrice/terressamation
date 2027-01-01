# Terressamation feature map

This page compares Terressamation with the feature set of a self-hosted n8n installation, then lists ideas that go beyond n8n. It is a status report, not marketing: **Shipped** means the feature exists in this repository today, **Partial** means a useful subset exists, and **Planned** means it is not built yet.

Last reviewed: December 2026. n8n moves quickly; its paid-tier boundaries and newest features should be checked against its current docs and pricing.

Legend: **S** = Shipped, **P** = Partial, **N** = Not yet (planned).

## 1. Workflow editor

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Visual node canvas with drag, pan, zoom | S | Click or drag nodes from the library, connect typed handles, pan and zoom, minimap, fit-to-view |
| Branching and merging | S | IF, Filter, Switch outputs; Merge with append and combine-by-position |
| Add-node panel with search and categories | S | `N` toggles the library, `/` focuses search, aliases in the catalog |
| Undo / redo | S | 50-step in-browser history; autosave does not break undo |
| Copy / paste, duplicate nodes, multi-select | N | Use workflow duplicate or add nodes manually |
| Sticky notes / canvas annotations | P | Per-node notes exist; free-floating sticky notes are planned |
| Enable / disable a node | S | Inspector toggle; disabled nodes pass items through |
| Rename nodes and workflows | S | Inline in the builder top bar and inspector |
| Workflow description, tags, settings | P | Description, tags (API/import), error mode, error workflow, timezone display planned |
| Live / Draft publishing | S | Webhooks, forms, chat, and schedules accept traffic only while Live. Browser edition runs local demo triggers only in this browser; server edition runs public and always-on triggers |
| Autosave and save status | S | Debounced save with Saved / Saving / Unsaved / Failed status |
| Keyboard shortcuts and discoverable help | S | `?` opens the shortcut panel; `Ctrl/⌘+S`, `Ctrl/⌘+Enter`, `N`, `/`, undo/redo, delete |
| Execution markers on the canvas | S | Success, error, skipped, and running states |
| Minimap and zoom controls | S | Pannable, zoomable minimap with node colors by category |
| JSON import with validation and preview | P | Terressamation and best-effort n8n import with warnings; no separate diff preview |
| Import / export Terressamation JSON | S | Full graph, positions, configs, tags, settings |
| Import / export n8n JSON | P | Core-node mapping, branch/merge mapping, round-trip metadata; not tested against a live n8n |
| Export secret sanitization | S | Strips secret-named keys, credential ids, webhook auth token, and sensitive header/query rows |
| Workflow templates in the editor | P | Full gallery page and dashboard; no in-canvas sidebar tab |
| Workflow version history and restore | S | Local snapshots per workflow, restorable from the builder |
| Git-based environments / source control | N | Planned; JSON export is Git-friendly today |
| Natural-language workflow builder | P | Studio prompt bar matches a task to a template; no LLM workflow generation |

## 2. Nodes and integrations

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Prebuilt app integrations | P | Slack and Discord incoming webhooks; everything else via HTTP Request |
| Service setup guide | S | Step-by-step API key, OAuth scope, and app-specific password setup for all 31 app nodes, Slack, Discord, and custom APIs in [CONNECTIONS.md](CONNECTIONS.md) |
| Custom API nodes | S | Build your own node for any HTTP API: method, URL/headers/query/body templates, auth, custom fields, embedded definition in workflows |
| Node reference and Documentation tab | S | In-app **Documentation** tab at `#/documentation` with a searchable reference for every node, how each works in code, local demo steps, and privacy; same reference in [NODES.md](NODES.md) |
| Privacy statement | S | [PRIVACY.md](PRIVACY.md) and in-app notices: work data and keys stay in your browser in the browser edition and are never sent to GitHub or any Terressamation server; no cookies for work data |
| 400+ integration catalog | N | Not a goal to copy all; add high-use integrations over time |
| Generic HTTP Request | S | Methods, headers, query, JSON/form/text bodies, timeout, encrypted header auth |
| Pagination, batching, response-format options | N | Planned |
| HTTP retry / error branching | P | Node-level retry on fail; no separate error output yet |
| Core logic nodes: IF, Filter, Switch | S | 13 condition operators (equals, contains, comparisons, exists, regex, empty) |
| Core transform nodes: Edit Fields, Split Out, Aggregate, Limit, Sort, Remove Duplicates, JSON | S | Item-array model |
| Merge | S | Append and combine-by-position |
| Wait | P | Short pause up to 60 seconds, in-process; no resume-after |
| Code node | P | JavaScript only, once for all items or each item, top-level await, captured logs, in-process (not sandboxed) |
| Python code | N | Planned via a separate runner |
| Date & Time | S | Format tokens, add/subtract units, current time |
| Crypto | S | Hash, HMAC, UUID |
| CSV | S | Parse CSV text to items, stringify items to CSV |
| Sub-workflow | S | Call by exact name or ID, waits for result, depth limit 4 |
| Respond to Webhook | S | Custom status, headers, body for webhook and form requests |
| Stop and Error | N | Use a Code node with `throw new Error(...)` for now |
| No-Op / Wait for approval | N | Planned |
| File, XML, HTML, Markdown, GraphQL, database, SSH, FTP nodes | N | Use HTTP Request or Code node |
| Community nodes / plugin SDK | N | Planned; no third-party package installation from the UI |
| Custom node development kit | N | Catalog and engine are in-repo TypeScript; no published SDK |

## 3. Triggers

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Manual trigger | S | Sample payload, Run button, API runs |
| Webhook trigger | S | `ANY`/GET/POST/PUT/PATCH/DELETE, sample body, CORS; Live only. Browser local demo: local webhook tester at `#/webhooks/<path>`; external `/api/webhooks/<path>` URLs need the server edition |
| Webhook auth | P | Optional single header-token check; no Basic, JWT, or OAuth. Works in the local tester and on the server |
| Webhook custom response | S | Via Respond to Webhook node |
| Schedule trigger | P | Every N minutes/hours or daily at a 24h time using local time; no cron expressions, seconds, weeks, or per-workflow timezone yet. Browser local demo fires while the site is open in a tab; always-on runs need the server edition |
| Form trigger and hosted form page | S | JSON field definitions, validation, success message, `/forms/<path>`, Live only. Browser local demo link `#/forms/<path>` works on this device; public links need the server edition |
| Chat trigger and hosted chat page | S | `/chat/<path>`, session id, reply extracted from the workflow's final output, Live only. Browser local demo link `#/chat/<path>` works on this device; public links need the server edition |
| App triggers (Gmail, Slack, GitHub, RSS, IMAP, etc.) | N | Use webhooks or schedules plus HTTP Request |
| Error Trigger node | P | Implemented as the **Error workflow** workflow setting instead of a node |
| Execute Workflow Trigger | P | Sub-workflows are called directly; the entry receives the caller's item as trigger data |
| MCP Server Trigger | N | Planned |
| Evaluation Trigger | N | Planned |
| Polling trigger helper / generic polling | P | Schedule + HTTP Request covers many polling cases |

## 4. Expressions and data mapping

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| `{{ }}` expressions in fields | S | Full expressions preserve type; mixed strings interpolate |
| Built-in variables | P | `$json`, `$node`, `$now`, `$today`, `$itemIndex`, `$workflow`, `$execution`, `$vars` |
| n8n-compatible extras | N | No `$input`, `$items`, `$binary`, `$env`, `$jmespath`, `$if`, `$max`, `$min`, `$runIndex`, `$prevNode` |
| Expression autocomplete / variable picker | N | Help text documents syntax; no popup autocomplete or drag-to-map pills |
| Input/output data views per node | S | JSON view with copy buttons in the run panel and run detail modal |
| Table and schema views | N | JSON only |
| Live expression preview | N | Expression errors are reported at run time with the expression source |
| Instance variables (`$vars`) | S | Variables page, plain values, no per-environment scope |
| Environment access from expressions | N | Environment variables configure the server, not expression data |

## 5. Error handling and reliability

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Retry on fail per node | S | Inspector reliability section: max tries and wait in milliseconds |
| On error: continue with error field | S | Per-node override, plus workflow-level continue mode |
| Separate error output branch | N | Planned |
| Stop workflow on error | S | Default behavior, includes node name and error |
| Error workflow | S | Workflow settings can select another workflow; it receives error context |
| Workflow timeout | N | Planned |
| Retry a failed execution | S | Re-runs with the stored trigger input, modes available in Runs |
| Resume from failed step | N | Planned |
| Save execution progress | N | Runs complete in one request |
| Dead-letter queue / circuit breaker | N | Planned |

## 6. Sub-workflows

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Call another workflow | S | Sub-workflow node with workflow name or ID |
| Wait for completion and use child output | S | Child output becomes this step's items |
| Pass data | S | Current item JSON is passed as the child's trigger input |
| Nested sub-workflows | S | Depth limit 4 with a clear error beyond it |
| Fire-and-forget calls | N | Planned |
| Dedicated entry contract / trigger node | P | Caller data arrives at the child's first trigger or node |

## 7. Credentials and secrets

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Encrypted credential store | S | Server edition: AES-256-GCM, key from env or generated `secret.key` (mode 600) |
| Browser local demo connections | S | Ollama, OpenAI-compatible, HTTP headers saved in this browser's localStorage; masked hints in API responses, left out of exports; not passcode-encrypted; never uploaded |
| No secret values returned to browser | S | Only name, type, hint, and timestamps from list routes; API key secrets are stored only as hashes |
| Connection test | S | AI connections send a test prompt; HTTP header connections confirm saved. Works in the browser local demo (provider CORS and mixed-content limits apply) and on the server |
| AI connections | S | Ollama, OpenAI-compatible; server edition also supports AI Horde provider |
| HTTP header auth | S | Header map attached to HTTP Request; encrypted on the server, local in the browser demo |
| App-specific credential types | P | No OAuth1/OAuth2, JWT, Basic, AWS, Google, or Azure auth types |
| External secret managers | N | Planned; use env-backed connections for now |
| Credential sharing / roles | N | Single-user app |
| Credential export / import commands | N | Exports intentionally omit credentials |

## 8. Environments and variables

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Instance variables | S | CRUD on Variables page, read with `$vars` |
| Per-environment variables (dev/staging/prod) | N | Single environment |
| Environment-based server configuration | S | `PORT`, `TERRESSAMATION_DATA_DIR`, encryption key, AI defaults |
| Timezone and locale controls per workflow | N | Daily schedules use server local time |
| Secrets manager integration | N | Planned |

## 9. Executions and debugging

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Execution list with search and filters | S | Search by workflow, error, step, or data; filter by status and trigger mode |
| Run detail with step timeline | S | Input, output, logs, error, timing per step |
| Shared run links | P | Runs open in a modal; URLs do not deep-link to a specific run yet |
| Retry / re-run | S | Re-run with original trigger input; manual "Run again" too |
| Run modes | S | Manual, webhook, schedule, form, chat, error, test |
| Pin data / mock node output | N | Planned |
| Debug in editor / step through | P | Test workflow highlights the selected step; no breakpoints |
| Edit step output and re-run downstream | N | Planned |
| Cancel a running execution | N | Planned |
| Retention controls | P | Last 500 runs kept in memory/JSON; no age/size policy UI |
| Full run history without paywall | S | All modes saved locally |

## 10. Versioning and environments

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Workflow version history | S | Snapshot on each save, last 30 kept per workflow |
| Restore a version | S | Current state is snapshotted first; restore updates content and settings |
| Visual version diff | N | Planned |
| Git / source control sync | N | Planned; plain JSON is easy to commit |
| Separate dev / staging / prod environments | N | One data directory |
| Active / draft workflow state | S | Live toggle |

## 11. Templates

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Curated template gallery | S | Search, category filters, preview modal, editable blueprints |
| Templates runnable offline with Demo AI | S | Template quality tests run against the engine |
| One-click instantiate | S | Creates a fresh workflow copy |
| New form and chat blueprints | S | Public feedback intake and chat examples |
| Community template submission | N | Planned |
| Template versioning | N | Templates ship with the app |

## 12. AI features

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| AI Agent (prompt) | S | System prompt, user prompt with expressions, output field, provider/model/temperature |
| AI Summarizer, Classifier, Extract, Sentiment, Translate | S | Structured outputs stored on each item |
| Demo AI offline provider | S | Deterministic, no network; not a real LLM |
| Ollama provider | S | Local `/api/chat`, free |
| OpenAI-compatible provider | S | Chat completions with configurable base URL |
| AI Horde provider | S | No key; anonymous community priority |
| Provider connections and test | S | Connections page. Browser edition: local demo saved in this browser, never uploaded; server edition: encrypted at rest |
| Agents with tools and tool calling | N | Planned |
| Memory, vector stores, embeddings, RAG | N | Planned |
| Chat model as sub-node / cluster nodes | N | Providers are configured inside each AI node |
| Structured output schemas / guardrails | P | Extract/classify/sentiment parse and validate JSON shapes |
| AI workflow assistant | N | Planned |
| Token/cost tracking and budgets | N | Planned |
| Evaluations / dataset runs | N | Planned |

## 13. Chat and human-in-the-loop

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Hosted chat page | S | `/chat/<path>`, Live only, simple message history in the browser. Browser edition: local demo page `#/chat/<path>` on this device; public page needs the server edition |
| Chat trigger | S | Emits `{ message, sessionId }` |
| Embeddable chat widget | N | Planned |
| Wait node | P | Short pause only |
| Form trigger / hosted forms | S | Public intake forms; browser edition has a local demo form `#/forms/<path>` on this device |
| Approval buttons (send and wait for response) | N | Planned |
| Form ending / multi-page forms | N | Single-page forms now; success message configurable |

## 14. MCP and interoperability

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| MCP client tool | N | Planned |
| MCP server trigger | N | Planned |
| n8n workflow import/export | P | Best-effort core-node mapping |
| OpenAPI document for REST API | N | Markdown reference available at `docs/API.md` |
| Generic webhook/HTTP interoperability | S | Webhooks, forms, chat, and REST API |

## 15. Evaluations and testing

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Built-in evaluation trigger and datasets | N | Planned |
| Saved test fixtures and assertions | N | Planned |
| CLI test runner for workflows | N | `npm run check` covers app tests, not user workflows |
| Our own automated checks | S | Typecheck, unit tests, production build, production smoke test |

## 16. Collaboration, users, access

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| User accounts and login | P | One shared studio access key; no per-user accounts, roles, or invites yet |
| Owner/member roles and invites | N | Planned |
| RBAC, custom roles, projects | N | Planned |
| SSO (SAML, OIDC) and LDAP | N | Planned |
| Two-factor authentication | N | Planned |
| Comments, approvals, change requests | N | Planned |
| Audit log | N | Planned |
| Sharing workflows and credentials | N | Export JSON and API access exist; no sharing model |
| API keys for programmatic access | S | Developers page, stored hashed (SHA-256), revocable. Browser edition: local demo keys work with in-browser `/api/v1` and the **Try it locally** console; server edition: keys for outside apps |

## 17. Self-hosting, security, and operations

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Node.js install | S | Node 20.19+ |
| Docker and Docker Compose | S | Multi-step image build, `/data` volume, healthcheck in Compose |
| Single-port production serving | S | `npm run build && npm start` |
| Mobile layout and iPhone web clip | S | Responsive layouts, web app manifest, Apple touch icon, standalone display, and an Add to Home Screen tip for iPhone and iPad |
| Open to sponsors | S | Dedicated **Sponsors** page and hamburger menu tab (`#/sponsors`) with sponsor board, support levels, FAQ, and email contact; `FUNDING.yml`; three sponsor slots |
| Legal and accessibility pages | S | Privacy, Terms, Cookies, Accessibility, and Licenses pages (`#/privacy`, `#/terms`, `#/cookies`, `#/accessibility`, `#/licenses`) linked in the menu and public footers; skip link, route focus and titles, keyboard and screen-reader labels, reduced motion, stronger contrast |
| SQLite / Postgres storage | N | Atomic JSON files in `TERRESSAMATION_DATA_DIR`; existing data files are tightened to mode `0600` |
| Encryption at rest for credentials | S | Server edition: AES-256-GCM. Browser local demo connections are stored in this browser's localStorage |
| Privacy and local data | S | No cookies for work data; browser edition keeps workflows, runs, keys, API key hashes, replies, and schedule state in this browser and never sends them to GitHub or a Terressamation server; full statement and data map in [PRIVACY.md](PRIVACY.md) |
| Browser local data isolation checks | S | `tests/browser-local-demo.test.ts` and `tests/backend-isolation.test.ts`: no network calls for local API routes, no `document.cookie`, secrets masked, public triggers reject drafts and wrong paths, studio routes need the access key |
| GitHub Pages limits | S | Documented in [PRIVACY.md](PRIVACY.md#github-pages-limits): 1 GB site, 100 GB/month soft bandwidth, 10 builds/hour soft limit, 10-minute deploy timeout; site is about 2.2 MB and nothing writes to GitHub servers or the repo |
| Built-in authentication | S | One shared studio access key locks the UI and internal API in production (`TERRESSAMATION_ACCESS_KEY` or generated `access-key.txt`); development is open unless a key is set |
| Access-key rate limiting | S | 8 wrong tries per 5 minutes per client IP (in memory); a correct key still unlocks and resets the counter; set `TERRESSAMATION_TRUST_PROXY` behind a reverse proxy |
| Request rate limits | S | Per-IP limits on API, webhooks, forms, chat, and API v1; public trigger bodies capped at 512 KB |
| Security headers and CSP | S | `nosniff`, referrer and permissions policies, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, COOP, CORP, HSTS, strict CSP on production pages, `no-store` on API responses; static site uses referrer meta and `frame-bust.js` |
| Cross-origin write protection | S | `Origin` scheme and host must match `Host` (or `Sec-Fetch-Site: same-origin`); `X-Forwarded-Host` is trusted only through a configured trusted proxy |
| Session/header redaction | S | Sensitive headers and query values (auth, token, key, signature, password, code, credential variants) stored as `[redacted]` in run history for webhooks and forms, in both editions |
| TLS termination | N | Use a reverse proxy |
| Webhook signature / token verification | P | Header-token check; no HMAC signatures or replay protection |
| SSRF / egress restrictions | S | Outbound HTTP, Custom API, integration, and AI requests allow only http/https, always block cloud metadata and link-local addresses, block loopback/private networks by default (`TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` to opt in), check server DNS answers, re-check redirects up to 5 hops, cap responses at 10 MB, and redact URL secrets in errors; iCloud Calendar only calls `https://*.icloud.com` |
| Expression sandbox | S | `server/expression.ts` is a safe interpreter with no `eval` or `new Function`; blocks dangerous names and limits steps, depth, tokens, and output size |
| Export and import hardening | S | Exports scrub secret-named fields, webhook URLs, URL secrets, and custom templates where detectable; imports cap size/nodes/edges/depth, strip prototype keys, and ask for confirmation for Code steps |
| Code sandboxing / task runners | N | Code nodes run trusted JavaScript in-process and are not sandboxed; only run workflows you trust |
| Dev server hardening | S | `npm run dev` binds `127.0.0.1`; Vite denies `.data`, `.env*`, key files, and data JSON |
| UI path / sub-path hosting (`BASE_PATH`) | N | Planned |
| Blocking specific nodes | N | Planned |
| Backup and restore guide | S | `docs/USAGE.md` (export / import and browser data notes; clearing site data removes browser connections and keys) |
| Health endpoint | S | `GET /api/health` |
| API key management | S | Create, list, revoke; hash-only storage |

## 18. Observability

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Per-run and per-step records | S | Input, output, logs, error, duration |
| Structured application logs | P | Console logs from the server process; not JSON-structured |
| Prometheus `/metrics` | N | Planned |
| OpenTelemetry tracing | N | Planned |
| Log streaming / SIEM export | N | Planned |
| Alerting on failures | P | Error workflow can call a webhook, Slack, or Discord |
| Audit events | N | Planned |

## 19. CLI and API

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Public REST API v1 | S | Server edition: workflows, activate/deactivate, run, executions, templates, nodes. Browser edition: local demo `/api/v1` with the same workflow, execution, template, and node routes plus the **Try it locally** console |
| API key authentication | S | Bearer token or `X-API-Key`; local browser demo keys are verified against SHA-256 hashes in this browser |
| In-app REST API for the UI | S | `/api/*`; sends the studio access key when the studio is locked |
| Web app manifest and icons | S | `/manifest.webmanifest`, `/apple-touch-icon.png`, and 192px, 512px, and maskable icons |
| Webhook endpoints | S | Server edition: `/api/webhooks/<path>`. Browser edition: local webhook tester `#/webhooks/<path>` runs active matching triggers in this browser |
| Public form and chat endpoints | S | Server edition: `/api/forms/<path>`, `/api/chat/<path>`. Browser edition: local form and chat pages on this device |
| CLI for import/export/execute | N | Planned |
| OpenAPI specification | N | Planned |
| SDKs | N | Planned |

## 20. Queue mode and scaling

| Capability | Terressamation | Status | Notes |
| --- | --- | --- | --- |
| Queue mode with Redis workers | N | Planned |
| Worker concurrency controls | N | Single process |
| Multi-main / high availability | N | Single process |
| Execution pruning controls | N | Last 500 runs kept; manual clear per workflow |
| Binary data offloading / object storage | N | Items are JSON in execution records |
| Horizontal scaling | N | Not supported; run one instance per data directory |

## 21. Licensing

| Aspect | Terressamation |
| --- | --- |
| License | MIT (OSI-approved open source) |
| Paid tiers | None |
| Feature gating | None in this repository |
| n8n license note | n8n uses the Sustainable Use License (source-available, fair-code) with enterprise features under a separate license. Terressamation does not include n8n code. |
| Branding | Terressamation name and UI are original to this project |

## Ideas beyond n8n

These are features that would make Terressamation more useful or more trustworthy, not just a smaller n8n. Some are already shipped; the rest are candidates for the roadmap.

### Shipped

- **Demo AI built in.** Every template and test runs offline with no key, so people can learn the builder before connecting a model.
- **Zero-setup template quality tests.** Deterministic AI lets the test suite assert that shipped templates give useful, non-placeholder answers.
- **One-screen public form and chat pages.** Publish a workflow and share a link without adding a separate form or chat tool. No account or embed script.
- **Export secret scrubbing beyond credentials.** Header/query rows, webhook auth tokens, and credential ids are removed from exported files.
- **No-account single binary-style run.** One Node process, one data folder, no database or Redis needed for local use.
- **Free run logs and version history.** The features most often gated in commercial workflow tools are available to every self-hoster.
- **Built-in Guide.** The app explains its own quick start, node library, feature coverage, gaps, and planned work, with links to Variables, Developers, Connections, and Runs.
- **CORS-enabled webhooks with standard JSON summaries.** Easy to call from a browser or another service.

### Candidate features

- **Workflow linter and preflight check.** Flag missing connections, required fields, dead ends, unreachable nodes, open webhook paths, and likely secret leaks before a run. Add a one-click "Fix" where safe.
- **Dry-run mode.** Run a workflow or step against sample data with real side-effect nodes (Slack, Discord, HTTP POST, Respond) replaced by previews, so testing cannot message customers.
- **Pinned test data and replay.** Pin a node's output to test downstream steps without calling an API; turn a captured run into a fixture and replay it with mocks.
- **Visual diff between versions and runs.** Show what changed in a workflow or why two runs produced different output.
- **AI copilot that edits the graph.** Turn a prompt into nodes and connections, explain an error, and suggest fixes with a side-by-side preview before applying.
- **Secrets scanner.** Warn in the editor when a look-alike API key, token, or webhook URL is typed into a normal field and offer to move it into a Connection.
- **Data privacy taint labels.** Mark items as containing PII so AI nodes warn or block before sending them to remote or community providers.
- **Webhook replay protection and request logs.** Show recent webhook attempts (accepted, rejected, auth failed) with redacted headers and one-click replay.
- **Workflow budgets and guards.** Limit runs per hour, AI calls per run, total steps, and outbound hosts per workflow.
- **Shareable read-only run links.** Signed, expiring URLs for one execution with secrets redacted.
- **Signed template packs.** Publish a template bundle with a version, checksum, and required connections; validate on import.
- **Local-first sync (optional).** Encrypted export/import of the whole workspace for moving between machines, with no account.
- **Cost and latency dashboard.** Per-workflow AI token estimates, external call counts, p50/p95 duration, and failure streaks.
- **One-click publish links.** Copy a form or chat URL that is enabled only while Live, with optional expiry and submission caps.
- **Inline data mapping.** Drag fields from the upstream node's output into inputs and see a live preview of the resolved expression.
- **Error workflow templates.** Ready-made alert flows for Slack, Discord, or a generic webhook.
- **Topic-based triggers.** One inbound webhook path fans out to many Live workflows by event type, instead of requiring a unique path per workflow.
- **Scheduled workflow digests.** A built-in weekly summary of failures, slow steps, and unused workflows to help owners maintain automations.

See [`ROADMAP.md`](ROADMAP.md) for how these might be sequenced.
