# Privacy Policy

**Effective date:** December 31, 2026

**Plain-language notice:** This policy explains how this free, open-source project handles data. It is not legal advice, and rights that privacy law gives you and cannot be waived still apply.

The same policy is on the website at `#/privacy`. See also the [Terms of Use](TERMS.md), [Cookie Policy](COOKIE_POLICY.md), [Accessibility Statement](ACCESSIBILITY.md), and [Licenses](LICENSES.md).

Terressamation keeps your work yours. In the browser edition, your workflows, runs, prompts, saved provider keys, API keys, form replies, and chat messages stay in this browser on this device. They are never sent to GitHub or to any Terressamation server. Only workflow steps you run that call outside APIs, or a connection Test you click, send data to those providers.

This page explains exactly where each kind of data lives, what leaves your device, why cookies are not used for work data, and what GitHub Pages costs or limits.

## Our promise

- **No personal work data is shared.** Workflows, runs, prompts, variables, folders, custom API node definitions, saved provider keys, API key hashes, webhook payloads, form replies, chat messages, and schedule state are not uploaded to GitHub, to Terressamation, or to any analytics service.
- **No cookies for work data.** The app does not put workflows, keys, tokens, or runs in cookies. Everything stays in your browser's local storage for the site.
- **No tracking and no third-party scripts.** The browser edition has no analytics, no ads, and no external scripts. Its Content Security Policy blocks injected third-party scripts.
- **Only the steps you run can send data out.** A workflow step for an outside service (for example an HTTP Request, an AI provider, or an app node) sends that step's data directly from your browser to the service you chose. Clicking Test on a saved connection also contacts that provider directly. Demo AI makes no network calls.
- **Server edition stays on your server.** If you run the server edition, your data lives in your own data folder behind your studio access key. Nothing is sent to GitHub or to the Terressamation maintainers.

## Where each kind of data lives

| Data | Browser edition | Server edition | Leaves your device? |
| --- | --- | --- | --- |
| Workflows, runs, version history, variables, folders, custom API node definitions | This browser's local storage | Your data folder (`./.data` or `/data`) | No, except data a workflow step sends to an outside service |
| Saved provider keys and connections (Ollama, OpenAI-compatible, HTTP headers) | This browser's local storage | Your data folder, encrypted at rest with AES-256-GCM | No, except when you click Test or a workflow step calls that provider |
| REST API keys for `/api/v1` | A SHA-256 hash plus key metadata (name, scopes, expiry, timestamps) is kept in this browser; the full key is shown once | A SHA-256 hash plus key metadata (name, scopes, expiry, timestamps) is kept on the server; the full key is shown once | No |
| Tokens, passwords, and API keys typed in node settings (integrations, custom API nodes) | This browser's local storage, inside the workflow config | Your data folder, inside the workflow config | Only to the service that node calls when the workflow runs |
| Webhook payloads (local tester in the browser edition) | This browser's local storage, in run history | Your data folder, in run history | No, except data a workflow step sends onward |
| Form replies and chat messages | This browser's local storage, in run history | Your data folder, in run history | No, except data a workflow step sends onward |
| Schedule state (last run times) | This browser's local storage | `schedules.json` in your data folder | No |
| Run retention settings (`maxRuns`, `maxAgeDays`) | This browser's local storage | `retention.json` in your data folder | No |
| Studio access key | Not needed | Sent from your browser to your own server; stored locally in the browser | Only to your own server |

Browser edition secrets are masked in API responses: the Connections list returns only a name, type, masked hint, and timestamps, never the key. API key secrets are stored only as hashes. REST API key metadata (name, scopes, expiry date) is stored with the hash, but never the raw key after it is shown once.

Several tools work locally on data already loaded in your browser or terminal: **Checks** linting, version compare, import previews, expression suggestions and live previews, table/schema output views, and the workflow CLI. They do not upload data. The CLI reads only the workflow, cases, or input files you pass to it and never opens the app data folder. Run retention settings and cleanup also happen locally in each edition: old runs are deleted from this browser's local storage or from your server's `executions.json` according to your policy.

Exports are scrubbed, but they are not a guarantee. Exported Terressamation JSON, n8n JSON, and template files remove secret-named fields (such as token, password, API key, and similar names), sensitive header and query rows, Slack and Discord webhook URLs, embedded URL usernames and passwords, sensitive URL query values, and literal secrets found in custom API node header, query, and body templates. Downloaded workflow files keep custom API node definitions (`customDef`). Exports also scrub look-alike secret names, Slack and Discord webhook URLs in text, URL credentials in free text, and literal `key=value` secrets outside Code steps, and the Builder warns before download when free text still looks like a secret. Code steps and other free text may still contain sensitive text that no scrubber can detect. Review every export before you share it, use saved Connections for secrets instead of typing them into node fields, and treat exported workflows as potentially sensitive.

## Why not cookies?

Cookies are a poor place for work data and secrets:

- **They are small.** One cookie holds about 4 KB. Workflows, runs, saved keys, and chat history are much larger.
- **They are sent with every request.** The browser attaches cookies to every request for the site. On a static site hosted on GitHub Pages, those requests go to GitHub's servers. Putting keys or workflow data in cookies would leak them to the web host on every page load.
- **Scripts can read them.** Cookies are not a secret vault.
- **They do not hide data on a shared browser.** Anyone using the same browser profile can read the site's cookies too.

Local storage is also readable by someone using the same browser profile, but it is never attached to web requests and never leaves the device. That is why Terressamation uses local storage for work data and sets no cookies for it. Local storage has a limit of about 5 MB per site; Terressamation trims older runs first when storage fills up. If storage is still full after trimming, saving can stop and changes stay only in memory for the current tab.

## Shared devices and honest limits

The browser edition has no accounts. Data belongs to the browser profile on the device:

- Another person on another device cannot see your data. It is not on the site and not on any server.
- A person who uses the **same browser profile** on the same device can open the site and read your workflows, runs, saved provider keys, and form or chat history. On a shared computer, use a separate browser profile, clear this site's data when you finish, or use the server edition behind its access key.
- **Other sites under the same GitHub Pages account share one browser origin.** All project sites for an account are served from `https://<account>.github.io`. Browser storage is separated by origin, not by project path, so any page published under the same GitHub account could read this site's local storage in this browser. For stronger isolation, use a separate browser profile or browser, avoid production keys in the browser edition, or run the server edition (or host the browser build on a dedicated custom domain).
- Saved provider keys in the browser edition are stored in local storage without a passcode. They are masked in the app and left out of exports, but they are not encrypted with a passcode yet. Do not save production keys in the browser edition.
- **Version history and versions keep old values.** Each saved version is a full copy of an earlier workflow, including tokens or URLs typed into node fields at that time. Old values stay in version history until the version is overwritten, the workflow or its history is deleted, or you clear site data. The version Compare view hides values in secret-looking fields, but the hidden values still exist in the stored version.
- **Clearing site data removes local data.** Clearing this site's data in browser settings removes workflows, runs, version history, saved connections, API keys, run retention settings, and other local settings. The Connections page shows a local-only notice so you can confirm where this data lives. Run retention can also delete older runs from this browser automatically when you save a policy or add a new run.
- **Imports can run Code steps.** Imported Terressamation or n8n workflows can contain Code steps, which run as unsandboxed JavaScript. In the browser edition, Code steps run in this page and can read data stored in this browser or contact other sites. Workflows that contain Code steps ask for trust confirmation before import; only import files from people you trust. Expressions are different: they use a limited interpreter that cannot reach browser or Node globals.
- Some outside services block calls from a browser (CORS). Ollama at `http://localhost` may also be blocked when the site is opened over HTTPS. Use an HTTPS OpenAI-compatible endpoint or the server edition for those cases.
- Local browser demo webhooks, forms, chat, schedules, API keys, and connections work only in this browser. External webhook URLs, public form or chat links for other people, always-on schedules, and REST API keys for outside apps need the server edition.

## What leaves your device

In the browser edition:

- **Loading the site.** The studio is a static site on GitHub Pages. Opening it makes normal HTTPS requests to GitHub Pages for the page files, styles, fonts, and scripts. Like any website, GitHub's servers see standard request details such as your IP address and browser user agent. No workspace data is included.
- **Running a workflow step that calls an outside API.** That step sends its request data directly from your browser to the service you configured. For example, an OpenAI-compatible node sends your prompt and key to the endpoint you chose. Those providers' own privacy terms apply.
- **Clicking Test on a connection.** The browser calls the chosen provider (Ollama or your OpenAI-compatible endpoint) to check the key.
- **Custom API nodes and integration nodes.** They call the URL in the node definition when the workflow runs.

Terressamation itself does not receive any of this traffic. Demo AI runs inside the page and makes no network calls. The site has no GitHub API calls, and nothing in the app commits to, pushes to, or writes to `caydenwolfe/terressamation` or any GitHub repository.

## GitHub Pages limits

The published site uses GitHub Pages on a free GitHub account with a public repository. GitHub publishes these limits in [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits):

| Limit | Value |
| --- | --- |
| Published site size | No larger than 1 GB |
| Source repository size | Recommended under 1 GB |
| Bandwidth | Soft limit of 100 GB per month |
| Builds | Soft limit of 10 builds per hour from a branch |
| Deployment timeout | 10 minutes |
| Rate limiting | GitHub may return HTTP 429 during heavy traffic |

- **Soft limits.** GitHub may contact you or stop serving a site that goes over the bandwidth or build soft limits. There is no charge on the free plan for normal Pages traffic, but it is not unlimited hosting.
- **Allowed use.** GitHub Pages is not allowed for online businesses, e-commerce, or commercial SaaS. This project is a free open-source tool.
- **What this repository does to stay small.** The browser edition is static files only. The `docs/` folder, which holds both the built site and the guides, is about 2.4 MB in total, far below 1 GB. There is no GitHub Actions Pages workflow: Pages serves the committed `docs/` folder, so deploys use the normal branch build allowance. The app has no analytics, no third-party scripts, and no GitHub API calls.
- **Your data is not part of this.** Your workspace data is never stored in the repository or on GitHub servers. A local browser demo uses only your browser's local storage on your device.
- **If you want zero GitHub hosting.** Run the server edition on your own machine or network. It serves the same studio with its own server features and makes no GitHub requests.

## Server edition

In the server edition, you control the machine, the data folder, and the network:

- Workflows, executions, folders, custom nodes, variables, API keys, run retention settings, and saved connections live in `TERRESSAMATION_DATA_DIR` (default `./.data`). Saved connections are encrypted at rest with AES-256-GCM. API keys are stored as SHA-256 hashes with scope and optional expiry metadata, so expired or narrowly scoped keys can be limited without revealing the raw key. The run retention policy in `retention.json` deletes older executions from your data folder when a policy is saved, when a new run is recorded, and when the server starts.
- The studio access key protects the studio UI and the internal `/api/*` routes. Public trigger routes (`/api/webhooks`, `/api/forms`, `/api/chat`) stay open while a workflow is Live, and API v1 needs a valid API key.
- Do not expose the development server to the internet. Read [`SECURITY.md`](../SECURITY.md) before putting the server edition online.
- The maintainers do not receive your server data. There is no telemetry.

## How we check

The repository has automated tests for these promises. Run `npm run check` or the focused files:

- `tests/browser-local-demo.test.ts` — browser credentials, API keys, local webhooks, forms, chat, schedules, and API v1 behavior; checks that secrets are masked and that API key storage holds only a hash.
- `tests/backend-isolation.test.ts` — checks that browser API calls make no network requests, that browser code does not use `document.cookie`, that the browser storage key does not appear in server code, that public trigger routes never return secrets, and that studio routes reject requests without the access key.
- `tests/expression-security.test.ts` — checks that the expression interpreter blocks code execution, global access, prototype tricks, and runaway expressions.
- `tests/outbound-security.test.ts` — checks the outbound URL guard: cloud metadata is always blocked, private network access needs an explicit opt-in, redirects and DNS answers are checked, timeouts cover the response body, response size is capped, and iCloud Calendar stays on iCloud hosts.
- `tests/import-export-security.test.ts` — checks export scrubbing for secrets, webhook URLs, and custom API definitions; import size, depth, node, and edge limits; and reserved field names.
- `tests/security.test.ts` and `tests/server-security.test.ts` — server access-key checks, CSRF and origin checks, API key verification, generic public trigger errors, security headers, trusted proxy handling, and sensitive-name redaction.
- `tests/browser-edition.test.ts` — browser backend seeding, runs, variables, persistence, and local trigger behavior.
- `tests/api-key-scopes.test.ts` — API key scopes, expiry, legacy key defaults, and secret non-disclosure in server and browser editions.
- `tests/schedule-cron.test.ts` — cron parsing, timezone handling, daylight saving behavior, and scheduler timezone use.
- `tests/links-local.test.ts` — Variables/Connections/Developers links, local-only wording, timezone clearing, and cron n8n export.
- `tests/workflow-cli.test.ts` — CLI run/test mode, offline blocking, exit codes, and no `.data` folder creation.
- `tests/retention.test.ts` — retention validation, server and browser pruning by count and age, persistence, and API routes.
- `tests/expression-ux.test.ts` — expression suggestions, keyboard acceptance, sample previews, safe evaluation, and error handling.
- `tests/workflow-diff.test.ts`, `tests/import-preview.test.ts`, `tests/data-views.test.ts`, `tests/workflow-lint.test.ts`, `tests/builder-clipboard.test.ts`, and `tests/builder-templates.test.ts` — checks for the other new builder and run features.

These checks run in `node scripts/self-check.mjs` along with typecheck, the production build, and production smoke tests.

## Legal pages and contact

The website has plain-language legal pages at `#/privacy`, `#/terms`, `#/cookies`, `#/accessibility`, and `#/licenses`. They are maintained by an individual open-source developer, not a company, and they are not legal advice.

- **Privacy questions or requests:** email <kidder797@gmail.com> with the subject “Terressamation privacy”.
- **Other policies:** [Terms of Use](TERMS.md), [Cookie Policy](COOKIE_POLICY.md), [Accessibility Statement](ACCESSIBILITY.md), [Licenses](LICENSES.md).
- **Security reports:** read the [Security policy](../SECURITY.md) and email <kidder797@gmail.com> with the subject “Terressamation security”.

See also: [Usage guide](USAGE.md), [Node reference](NODES.md), [Security policy](../SECURITY.md), the in-app **Documentation** tab at `#/documentation`, and the **Sponsors** page at `#/sponsors`.
