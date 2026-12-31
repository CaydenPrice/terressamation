# Changelog

All notable changes to Terressamation are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.5.1] - 2026-12-31

### Security

- **Gmail header injection guard.** Gmail Send now rejects line breaks in the To, Cc, and From fields and flattens line breaks in the subject. Untrusted form or chat input that reaches these fields through expressions can no longer add extra email headers.
- **Sensitive query redaction.** Webhook and form trigger runs now save sensitive query parameters (`token`, `key`, `secret`, `api_key`, `password`, `auth`, `session`, `cookie`) as `[redacted]` in run history, like sensitive headers.
- **Content Security Policy for the browser edition.** The GitHub Pages build now includes a CSP meta tag. Scripts load only from the site itself (`'unsafe-eval'` stays allowed for the workflow expression engine), inline and third-party scripts are blocked, and frames and plugins are locked down. This limits the damage from injected scripts and helps protect tokens kept in browser storage.

### Changed

- Rebuilt the `docs/` browser edition at version 1.5.1.

## [1.5.0] - 2026-12-31

### Added

- **31 new app and integration nodes.** The palette now has 60+ node types. New `app.*` nodes call service APIs directly: Google Calendar, iCloud Calendar (CalDAV with an Apple ID app-specific password), Gmail, Google Sheets, Google Drive, Google Tasks, Google Contacts, Microsoft Outlook, Microsoft Teams, Notion, Airtable, Trello, Asana, ClickUp, GitHub, GitLab, Linear, Jira, Stripe, Shopify, HubSpot, Salesforce, Zendesk, Telegram, Twilio, WhatsApp Business, Dropbox, Zoom, Calendly, Open-Meteo Weather, and Hacker News. Open-Meteo and Hacker News need no key. Each node has an operation picker and shows only the settings for that operation.
- **Integration engine.** A shared integration registry in `shared/integrations/` builds the node definitions, and `server/integrations.ts` runs them: URL and query templates, path and body expressions, JSON and form bodies, bearer, header, and basic auth, saved HTTP header connections (`credentialId`), result shaping (one item per record for lists), timeouts, and clear error messages. iCloud Calendar uses CalDAV discovery, REPORT, PUT, and DELETE in `server/icloud-calendar.ts`; Gmail Send builds a MIME message.

### Changed

- **Sponsorship contact.** The Studio button is now **Contact for sponsorship** and opens an email to <kidder797@gmail.com>. README links, `FUNDING.yml`, and docs use the same address.
- **GitHub username.** All links, badges, clone URLs, package metadata, and docs now point to `caydenwolfe/terressamation` and <https://caydenwolfe.github.io/terressamation/>.
- **Guide** node library text now describes the 60+ node catalog including Google Calendar, iCloud Calendar, Gmail, Notion, GitHub, and Stripe.

## [1.4.0] - 2026-12-31

### Added

- **Working browser edition on GitHub Pages.** The published site at <https://caydenwolfe.github.io/terressamation/> is now the real Terressamation studio, not a static preview page. The workflow engine, Demo AI, and a browser-local store run entirely in the visitor's browser, with seeded example workflows and runs on first load. Workflows, runs, version history, and variables save in local storage. A top bar explains what stays local and what needs the server edition.
- **Usage guide.** New [`docs/USAGE.md`](docs/USAGE.md) covers using the studio in the browser, the iPhone Home Screen web clip, browser data, triggers, AI, troubleshooting, and the optional server edition.
- **Browser edition build.** `npm run build:web` typechecks and builds the static browser app into `docs/` with relative paths and hash routing for GitHub Pages.
- **Browser edition tests.** New tests cover the in-browser backend (seeding, template runs, version history, retry, variables, forms, storage errors) and check the browser crypto stand-in against Node's crypto for MD5, SHA-1, SHA-256, SHA-512, and HMAC.

### Changed

- **README refreshed** with the logo, a direct link to the live studio, browser-versus-server comparison, screenshots, and the usage guide in place of the deployment guide.
- **Deployment guide replaced by the usage guide.** `docs/DEPLOYMENT.md` was removed; self-hosting notes now live in `docs/USAGE.md`.
- **Dashboard wording adapts in the browser edition** ("Runs in your browser" instead of "Self-hosted on your machine").
- The web app manifest now uses relative paths so the installable app works from a GitHub Pages sub-path.
- Version bumped to 1.4.0.

### Removed

- The static HTML and CSS preview page in `docs/` (`site.css` and the old launch page) is replaced by the built browser edition.

## [1.3.0] - 2026-12-31

### Added

- **Animated front-page hero.** The Studio headline reveals word by word, the lime highlighter sweeps in behind "Amplify the thinking.", and a small line cycles through real use cases. Motion turns off for visitors who prefer reduced motion.
- **Four new preset workflows** (12 total): Review Responder, Applicant Screener, Bug Report Triage, and Contract Reviewer. Each one runs in Demo AI mode with sample data.
- **Demo AI interview invite.** The Applicant Screener template drafts a short interview invite without an API key.
- **Static GitHub Pages preview.** A plain HTML and CSS launch page in `docs/` with a strict content security policy, no scripts, no forms, and no tracking. Published at <https://caydenwolfe.github.io/terressamation/>.

### Changed

- Version bumped to 1.3.0.

## [1.2.0] - 2026-12-31

### Added

- **Renamed the project to Terressamation.** Brand, logo, package name, environment variables (`TERRESSAMATION_*`), logs, Docker Compose names, API key prefix (`trm_`), docs, and tests use the new name.
- **Mobile support.** Phone and tablet layouts respect notches and the Home indicator (safe-area padding), inputs use 16px text on small screens so iOS Safari does not zoom on focus, and touch controls use `touch-action: manipulation`.
- **iPhone web clip.** Added a web app manifest, Apple touch icon, 192px, 512px, and maskable PNG icons, iOS standalone meta tags, and an `IosInstallHint` tip for iPhone and iPad visitors that can be dismissed. The Guide has a new iPhone web clip card.
- **Repository launch assets.** Added the logo, banner, and social preview in `assets/`, plus `.github/FUNDING.yml` for GitHub Sponsors. Screenshots were regenerated with the new brand and mobile views.
- **README for the public launch:** free n8n alternative pitch, Made by AI section, mobile and web clip guide, sponsor section, and clone instructions.

### Changed

- Version bumped to 1.2.0.
- API keys now start with `trm_`.

### Security

- No security changes in this release. The studio access key, rate limits, CSP, and request guards from 1.1.0 are unchanged.

## [1.1.0] - 2026-12-31

### Added

- **Form Trigger and public form pages.** Define fields as JSON, publish a workflow, and share `/forms/<path>`. Submissions run the workflow and return the configured success response.
- **Chat Trigger and public chat pages.** Share `/chat/<path>` for a lightweight chat page backed by the workflow's AI step.
- **New core nodes:** Date & Time, Crypto, CSV, Sub-workflow, and Respond to Webhook.
- **Webhook header-token auth.** Protect Live webhook endpoints with a configurable header and token.
- **Node-level reliability controls:** retry on fail with max tries and wait time, plus continue on error per node.
- **Workflow error handler setting.** Choose another workflow to run when a workflow execution fails.
- **Workflow version history.** Each save snapshots the previous version; browse and restore snapshots from the builder.
- **Instance variables.** Store shared values on the Variables page and read them with `$vars` in expressions.
- **Public REST API v1 with API keys.** Create, list, and revoke keys on the Developers page; call `/api/v1` with `Authorization: Bearer` or `X-API-Key`.
- **Execution retry.** Re-run an execution with its original trigger input.
- **In-app Guide and keyboard shortcuts panel.** A built-in handbook with a How to use Terressamation walkthrough, node library, n8n feature status, and planned features, plus a `?` shortcuts panel in the builder.
- **Home page updates:** an "Always free" promise band, three open sponsor slots with a sponsor link, and a How to use section that links to the Guide. Add sponsors in `src/lib/sponsors.ts`.
- **Templates gallery additions** for form intake and chat use cases.
- **Self-hosting and community files:** Dockerfile, Docker Compose, GitHub Actions CI, contribution guide, security policy, code of conduct, and project documentation under `docs/`.

### Changed

- Expanded the feature map and README to compare Terressamation with n8n honestly.
- Export sanitization now also removes webhook auth token settings from workflow files.

### Security

- **Studio access key.** Production now locks the studio UI and internal `/api` routes with one shared access key. Set `TERRESSAMATION_ACCESS_KEY` or use the generated `<data folder>/access-key.txt` (mode `600`). The UI shows an unlock screen; development stays open unless a key is set. Public forms, chat, webhooks, `/api/health`, and API v1 keep their own access rules.
- **Request hardening.** Cross-origin writes to studio routes are blocked, public routes and wrong access keys are rate limited, production sends security headers and a strict CSP, sensitive webhook headers are redacted from saved runs, custom response headers are validated, workflows are capped at 300 nodes and 600 connections, and expression objects drop prototype keys.
- API key hashes are compared in constant time, data files are written with mode `600`, and `lastUsedAt` writes are throttled.
- Added tests that exported workflow JSON never contains credential ids, API keys, tokens, or sensitive header/query rows.

## [1.0.0] - 2026-12-31

### Added

- Initial release: MIT-licensed, self-hosted AI workflow studio built with Express, React 19, Vite, and React Flow.
- 25 node types across triggers, AI, logic, data, core, and actions.
- Demo AI offline, Ollama, OpenAI-compatible, and AI Horde providers.
- Visual builder with undo/redo, autosave, run panel, per-step input/output/logs, and live/draft modes.
- Real webhooks and a polling scheduler.
- Encrypted credential vault using AES-256-GCM.
- Six runnable templates with Demo AI quality tests.
- Terressamation JSON and best-effort n8n JSON import/export with secret stripping.
- Studio dashboard, template gallery, run history, connections page, and seeded demo data.
- Self-check harness covering typecheck, unit tests, production build, and production API smoke tests.
