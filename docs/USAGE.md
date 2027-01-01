# Usage guide

Terressamation is a free AI automation studio. The fastest way to use it is the **browser edition** at <https://caydenwolfe.github.io/terressamation/>. It runs the full studio, the workflow engine, and Demo AI inside your browser. There is nothing to install, no account, and no server.

This guide shows how to use the studio, where your data lives, and how to run your own copy if you want the extra server features. For the full privacy statement, read [PRIVACY.md](PRIVACY.md). For every node and how it works in code, open the **Documentation** tab in the site (`#/documentation`) or read [NODES.md](NODES.md).

## 1. Open Terressamation

Open <https://caydenwolfe.github.io/terressamation/> in any modern browser: Chrome, Edge, Firefox, Safari, or a mobile browser.

- No account and no sign-up.
- No download. The page is the studio.
- On first load, Terressamation adds three example workflows and two real demo runs so nothing is empty.
- A thin bar at the top says **Browser edition** and shows a short summary. Open **Documentation** in the sidebar for the node reference, local demo guides, and privacy statement.

## 2. Run your first automation

1. Open **Templates** in the sidebar.
2. Pick a blueprint, for example **AI Lead Qualifier** or **Review Responder**, and click **Use template**.
3. The workflow opens in the builder. Click **Run** (or press `Ctrl+Enter` / `Cmd+Enter`).
4. Read the result in the **Run complete** panel. Click any step to see its input, output, timing, and logs.
5. Edit any node in the **Inspector**, then run again. Changes save automatically.

You can also start from scratch with **New workflow**, or type a task in the prompt box on the Studio page and press **Find my start** to match it to a template.

## 3. Studio tour

| Page | What it does |
| --- | --- |
| **Studio** | Home. New workflow, prompt starter, recent workflows, stats, and how-to cards. |
| **Templates** | 12 ready blueprints across Sales, Support, Research, Marketing, Finance, Productivity, Hiring, Engineering, and Operations. Filter by category or open a template preview. |
| **Runs** | Search and filter run history. Open a run to see every step as JSON, Table, or Schema, copy the output, copy a link to the run, or retry the workflow. Click **Retention** to set how many runs to keep and how long to keep them. |
| **Variables** | Shared values for expressions such as `{{ $vars.COMPANY_NAME }}`. Plain values only, not secrets. Links to **Connections** for provider secrets and **Developers** for REST API keys. |
| **Connections** | Saved provider keys and header auth, plus a link to **Developers** for REST API keys. Works in both editions: the browser edition keeps everything in this browser on this device and shows a local-only notice; the server edition stores connections encrypted at rest. |
| **Developers** | API keys for `/api/v1` with Read / Run / Write scopes and optional expiry, trigger links, and a **Try it locally** API console. The browser edition makes local demo keys; the server edition makes keys for outside apps. |
| **Guide** | Built-in handbook: quick start, node library, n8n comparison, and planned features. |
| **Documentation** | Searchable reference for every node, how each node works in code, local demo steps, privacy, and setup links. |
| **Sponsors** | How to support the project by email. No payment is taken on the site. |

The sidebar footer links to the legal pages: Privacy, Terms, Accessibility, Cookies, and Licenses.

### Builder basics

- **Add a node:** click **+ Nodes** or press `N` / `/` to search, then click or drag it onto the canvas.
- **Connect nodes:** drag from an output port to an input port. Branching nodes have named outputs such as `true` / `false`.
- **Edit a node:** click it to open the Inspector. Rename steps, set fields, use `{{ ... }}` expressions, or enable **Retry on fail** and **Continue on error** under settings.
- **Expression suggestions and preview:** in a text or textarea field, type `{{` to see suggestions for built-in roots, workspace variables (`$vars.NAME`), and step names (`$node["Step"].json`). Press `Ctrl/⌘+Space` to open suggestions anywhere, Arrow Up/Down to move, Enter or Tab to accept, and Escape to close. When a field contains `{{ ... }}`, a **Live preview** under the field shows the result with sample data (`name: Ada Lovelace`, `email: ada@example.com`, and a few other sample fields) and your workspace variables and step names. The preview uses the same safe interpreter as runs; unbalanced braces or expression errors show inline. It uses sample data, not real run output.
- **Undo / redo:** use the toolbar buttons or `Ctrl+Z` / `Ctrl+Shift+Z` (`Cmd` on Mac).
- **Select several steps:** click a step, then Shift-click, Ctrl-click, or Cmd-click other steps. You can also hold Shift and drag a box on the canvas. A small counter shows how many steps are selected.
- **Copy, paste, and duplicate:** with steps selected, press `Ctrl/⌘+C` to copy, `Ctrl/⌘+X` to cut, `Ctrl/⌘+V` to paste, or `Ctrl/⌘+D` to duplicate. Pasted steps land slightly offset and keep connections between selected steps. The clipboard stays inside this browser tab, and each paste is one undo step. `Delete` or `Backspace` removes all selected steps or the selected connection.
- **Templates drawer:** click **Templates** in the node library header (or the **Templates** button on the canvas) to search templates and click **Insert template**. It adds the template's steps and connections to the current workflow, selects the new steps, and takes one undo step. Nothing in the workflow is replaced.
- **Checks before publishing:** click **Checks** in the builder toolbar to see errors, warnings, and notes. Checks cover empty workflows, missing or disabled triggers, missing or duplicate public paths (including Live clashes with other workflows), missing required fields, steps not connected to a trigger, dead-end steps, and likely secrets typed in ordinary fields. Use **Copy report** to copy the list. When you set a draft workflow to **Live** and Checks finds errors, a **Publish preflight** dialog lists them; choose **Cancel** to fix them or **Publish anyway**.
- **Run one step:** use the step test in the Inspector, or run the whole workflow and click a step in the run panel. Step input, output, and final results have **JSON**, **Table**, and **Schema** tabs. Use the arrow keys on the tabs, scroll wide tables sideways, and use **Copy JSON** in the JSON tab. Very large outputs show a capped number of rows, columns, or schema fields with a note.
- **Version history, compare, and restore:** every meaningful save records the previous version. Open the version list from the builder toolbar to restore a version, or click **Compare** next to a version to see a visual diff against the current workflow. The diff covers details, settings, added/removed/renamed/changed steps with old and new field values, and added/removed connections; secret-looking values are hidden. Restore replaces the whole workflow and asks for confirmation first; the current state is saved as a version before restoring.
- **Workflow timeout:** open workflow settings in the builder and set **Workflow timeout** in seconds (1 to 600), then leave the field blank to remove the limit. If a run passes the deadline, Terressamation stops the whole workflow, marks the run as error with `Workflow timed out after N seconds.`, and does not start later steps. The limit covers waits, retry delays, network requests, and sub-workflows. A Code step with a long synchronous loop cannot be interrupted mid-line; the timeout is checked when it returns. Works in both editions.
- **Shortcuts:** press `?` in the builder for the keyboard shortcut list.
- **Import / export:** use the import button or the export menu in the builder. **Terressamation JSON** round-trips everything. **n8n JSON** is a best-effort import for core nodes. Every import shows a preview first: source format, file name, workflow name, step/connection/trigger counts, warnings, and skipped items. Nothing is created until you confirm. Workflows that contain Code steps keep an explicit trust warning and a trust button; only import files from people you trust, because Code steps run unsandboxed JavaScript. Files over 2 MB are rejected. Export files never include saved credentials and scrub secret-named fields and sensitive rows. Free-text fields such as Code, notes, prompts, URLs, and body text are exported as written, so review an export before sharing it.

### New core nodes

- **Stop and Error** (`core.stopError`): add an **Error message** (expressions allowed). The run stops with status error and shows that message. If the node or workflow uses **Continue on error**, input items pass on with an `error` field instead.
- **GraphQL Request** (`core.graphql`): set the **GraphQL endpoint** and **Query**, plus optional **Variables (JSON)**, headers, a saved HTTP header connection, and timeout. Each item outputs `{ data, errors, _http }`. GraphQL errors returned with HTTP 200 stay in `errors` and add a step log note; HTTP failures stop the node. It uses the same outbound guard as HTTP Request, so private and local addresses are blocked by default. See [CONNECTIONS.md](CONNECTIONS.md#outbound-requests-and-local-services).
- **Markdown** (`core.markdown`): choose **Markdown to HTML** or **HTML to Markdown**, enter **Text** (expressions allowed), and set **Save result in field** (default `output`). The node keeps the item's fields and adds the converted output and `format`. Raw HTML in Markdown is escaped, unsafe link schemes are removed, and `script` and `style` blocks are dropped.

### App and integration nodes

The palette has 31 app nodes besides Slack and Discord: Google Calendar, iCloud Calendar, Gmail, Google Sheets, Google Drive, Google Tasks, Google Contacts, Microsoft Outlook, Microsoft Teams, Notion, Airtable, Trello, Asana, ClickUp, GitHub, GitLab, Linear, Jira, Stripe, Shopify, HubSpot, Salesforce, Zendesk, Telegram, Twilio, WhatsApp Business, Dropbox, Zoom, Calendly, Open-Meteo Weather, and Hacker News.

1. Add the service node, then pick its **Operation** (for example **Google Calendar → List events**). The settings below change to match the operation.
2. Add the token, API key, or email and password in the node settings. Open-Meteo and Hacker News need no key. **iCloud Calendar** uses your Apple ID and an app-specific password from appleid.apple.com (Sign in and Security), not your normal Apple ID password.
3. Run the workflow. List operations output one item per record, so you can pass the results to the next node.

In the **browser edition**, the node calls the service API directly from your browser. The service must allow cross-origin requests (CORS). Tokens you type in node settings, and any connection you save on Connections, stay in this browser's local storage and go only to the service you configured. Do not use production keys there.

In both editions, you can pick a saved **HTTP header** connection in the node's **Saved connection** field instead of typing a token. In the browser edition this is a local demo connection kept in this browser; in the server edition it is encrypted at rest. Secret-named fields, sensitive header and query rows, webhook URLs, and sensitive URL values are scrubbed from Terressamation JSON, n8n JSON, and template exports. Free-text fields such as notes, prompts, Code, and arbitrary body text are exported as written, so review exports before sharing them.

For step-by-step setup for every service (where to create keys, OAuth scopes, token lifetimes, and app-specific passwords), see [CONNECTIONS.md](CONNECTIONS.md). For every node and how it runs in code, see [NODES.md](NODES.md) or the in-app **Documentation** tab. You can also build your own nodes for any HTTP API under **Custom API**; the guide includes a [custom API nodes walkthrough](CONNECTIONS.md#custom-api-nodes).

> Reverse-engineered private or undocumented APIs can break without warning and may break a service's terms. The nodes above use the services' documented REST, GraphQL, and CalDAV APIs.

## 4. Where your data lives in the browser edition

**Your work stays yours.** Everything you create in the browser edition stays in **this browser on this device**. Workflows, runs, prompts, variables, folders, custom API node definitions, saved provider keys, API key hashes, local form and chat replies, retention settings, and schedule state are never sent to GitHub or to any Terressamation server. Only workflow steps that call outside APIs send data to those APIs. See [PRIVACY.md](PRIVACY.md) for the full statement and data map.

- Saved in your browser's local storage for this site: workflows, runs, version history, variables, folders, custom API node definitions, saved connections, API key hashes and scope/expiry metadata, run retention settings, and schedule state. The **Connections** page shows a local-only notice: other browsers and devices cannot see this data. Anyone who uses this browser profile on this device can open it, so use a separate profile or clear site data on a shared computer.
- Nothing is uploaded. There is no server, no account, no tracking, and no cookies for work data.
- A different browser, device, or private window starts with fresh example data and no saved connections or API keys.
- Clearing this site's data in your browser settings resets the studio, removes saved connections, removes local API keys, clears run history and retention settings. Only the latest 500 runs (by default; change it in **Runs → Retention**) and 30 versions per workflow are kept; older runs are trimmed first if browser storage fills up.
- Saved provider keys in the browser edition are masked in the app but stored in local storage without a passcode. Do not use production keys on a shared computer. Use a separate browser profile or clear site data when you finish.
- **Run retention.** Click **Retention** on the Runs page to set **Keep last** runs (10–5,000; default 500) and **Delete runs older than** Forever or 1–3,650 days. Saving removes matching runs in this browser immediately, and new runs follow the same policy. The policy stays in local storage; clearing site data resets it.

### Folders and downloads

- **Folders.** On the Studio page, click **New folder** to make a folder. Use the folder chips to filter saved workflows. Use the small pencil icon to rename a folder and the trash icon to delete it. Deleting a folder does not delete workflows; they move to **No folder**.
- **Move a workflow.** Use the folder selector at the bottom of a workflow card to move it to a folder or to **No folder**.
- **Download a workflow.** Click the download icon on a workflow card, or **Export** in the builder, to save the workflow as a JSON file. The file keeps custom API node definitions. Exports scrub secret-named fields, sensitive header and query rows, webhook URLs, and sensitive URL values, but free-text fields such as Code, notes, prompts, URLs, and body text are written as-is. Review the file before sharing it. Import the file on another device or in the server edition to move or restore the workflow.

### Privacy, cookies, and shared computers

- **Per-browser, not per-account.** The browser edition has no accounts. Workflows, folders, custom nodes, saved provider keys, API key hashes, and run history belong to the browser profile on this device. Another person who uses the **same browser profile** on the same device can open this site and read them. For a shared computer, use a separate browser profile or clear this site's data when you are done.
- **Same GitHub Pages account, same browser origin.** All project sites for an account are served from `https://<account>.github.io`. Browser storage is separated by origin, not by project path, so any other page published under the same GitHub account could read this site's local storage in this browser. Use a separate browser profile, avoid production keys in the browser edition, or use the server edition or a dedicated custom domain for stronger isolation.
- **Why cookies are not used for work data.** Cookies are small pieces of text with a limit of about 4 KB each. The browser sends them with every request for the site — on GitHub Pages that means to GitHub's servers — and page scripts can read them. Cookies are too small for workflows and keys, they would send secrets to the web host on every page load, and they would not hide data from other users of the same browser. The browser edition keeps all work data in local storage instead and sets no cookies for it. Local storage stays on the device and is not attached to web requests.
- **Storage limits and old copies.** Local storage holds about 5 MB per site. Terressamation trims older runs first when storage fills up. If storage is still full after trimming, saving can stop while the tab keeps working in memory. Version history keeps full copies of earlier workflows, including old tokens or URLs typed in node fields, until you overwrite or delete the version, delete the workflow, or clear site data.
- **Imports can run Code steps.** Every import shows a preview first and creates nothing until you confirm. Imported workflows can contain Code steps, which run unsandboxed JavaScript. In the browser edition, Code runs in this page and can read data in this browser's storage and contact other sites. Workflows that contain Code steps keep an explicit trust confirmation before import; only import files from people you trust. Expressions use a safe interpreter and cannot reach browser or Node globals.
- **Server edition.** In the server edition, workflows, folders, custom nodes, connections, and API keys live in your data folder on your server, behind the studio access key. Use the server edition when several people need separate devices, encrypted connections, public links, or one shared access key.

### Local demo: connections, API keys, webhooks, forms, chat, and schedules

The browser edition now includes local demo versions of server features. They run inside this browser only and save their data in local storage. Nothing is sent to GitHub or any Terressamation server.

- **Saved provider keys (Connections).** Open **Connections**, click **Add connection**, and choose Ollama, OpenAI-compatible, or HTTP headers. For OpenAI-compatible, enter the API key and optional base URL. Click **Test** to call the provider and check the key. In an AI node, pick the saved connection; in an HTTP Request node, pick a saved HTTP header connection in **Saved connection**. The provider must allow browser calls (CORS). Ollama at `http://localhost` may be blocked on an HTTPS page; use an HTTPS OpenAI-compatible endpoint or the server edition for that. Saved secrets stay in this browser's local storage, are masked in the app, and are left out of exports.
- **API keys.** Open **Developers**, enter a key name, tick the scopes the key needs (**Read**, **Run**, **Write**; all three are on by default), pick an expiry (**Never expires**, 1, 7, 30, 90, or 365 days), and click **Create key**. Copy the key when it is shown: only a SHA-256 hash and the key's name, scopes, and expiry date are kept in this browser. The key list shows scope badges, expiry status, and an **Expired** badge. Use the key in the **Try it locally** console on the same page to call the in-browser API (for example `GET /api/v1/workflows` or `POST /api/v1/workflows/<id>/run`). A key without the needed scope gets a 403 error; an expired key gets a 401 error. These local keys work only in this browser demo. For real HTTP API keys that outside apps can use, run the server edition. Keys created before scopes and expiry existed keep full access and never expire.
- **Webhooks.** Open a workflow with a Webhook Trigger, flip **Live** in the top bar, and click **Open local webhook tester** in the trigger settings (or open `#/webhooks/<path>`). Pick the method, edit the JSON body, add the auth header name and token if the trigger uses header auth, and click **Send test request**. The workflow runs in this browser. A real URL that other services can call (`/api/webhooks/<path>`) needs the server edition.
- **Forms and chat.** Open a workflow with a Form Trigger or Chat Trigger, flip **Live**, and open the local link shown in the trigger settings (`#/forms/<path>` or `#/chat/<path>`). Submissions and messages run the workflow in this browser and stay on this device. A public link for other people needs the server edition.
- **Schedules.** Open a workflow with a Schedule Trigger and flip **Live**. Pick **Minutes**, **Hours**, **Day at a time** (24-hour time), or **Custom (cron)** with a cron expression. Set the workflow **Timezone** in workflow settings (for example `America/New_York` or `UTC`) to use an IANA timezone for daily and cron runs; leave it blank for this device's local time. Cron supports 5 fields (`minute hour day month weekday`) or 6 fields with leading seconds, lists, ranges, steps, and month/weekday names; weekday `0` or `7` is Sunday. When both day-of-month and weekday are restricted, either can match. Daylight saving changes are handled safely. While this site is open in a tab, Terressamation checks schedules about every 15 seconds and runs due workflows in this browser. The first time it sees a schedule it starts the clock without running it. If a due time passed while the tab was closed, it catches up with one run when the tab is visible again. Schedules do not run while the site is closed; use the server edition for always-on schedules.
- **Try-it links and run links.** On the Studio page, Live workflow cards show **Open form**, **Open chat**, and **Test webhook** links for each active trigger with a path. They open the public page or the local webhook tester. Opening a run on **Runs** updates the address to `/executions/<id>` (browser edition: `#/executions/<id>`), so restarting the browser or sharing the address opens the same run detail on that browser or server. Use **Copy link** in the run detail header to copy it. Links do not contain a login; on a shared browser or server, anyone who can open the studio can open the linked run. A run removed by **Retention** or by clearing site data no longer opens from an old link.
- **Run retention.** Click **Retention** on the Runs page, choose **Keep last** (10–5,000 runs) and **Delete runs older than** (Forever or 1–3,650 days), and click **Save retention**. Cleanup runs right away, on each new run, and when the studio loads. The dialog shows an inline error if a value is out of range, and the toast reports how many old runs were removed.

## 5. Triggers in the browser edition

| Trigger | In the browser edition |
| --- | --- |
| **Manual** | Works. This is the main way to run workflows. |
| **Webhook** | Local demo: test it in this browser with the local webhook tester (`#/webhooks/<path>`) while the workflow is Live. A real URL that outside services can call needs the server edition. |
| **Form** | Local demo: a form page (`#/forms/<path>`) works on this device in this browser while the workflow is Live. A public link for other people needs the server edition. |
| **Chat** | Local demo: a chat page (`#/chat/<path>`) works on this device in this browser while the workflow is Live. A public link for other people needs the server edition. |
| **Schedule** | Local demo: due runs fire while this site is open in a tab, including cron and workflow timezone schedules, and it catches up one run when the tab becomes visible again. Always-on schedules need the server edition. |

Local demo triggers work only while the workflow is **Live** and only inside this browser. Draft workflows do not accept trigger requests. External, public, and background triggers need the server edition.

## 6. AI in the browser edition

The browser edition uses **Demo AI** by default. It is free, offline, needs no key, and gives deterministic drafts for every template and sample. It is not a real language model; it is built so you can learn the builder and test workflows without cost or setup.

In the browser edition you can save your own Ollama or OpenAI-compatible connection on **Connections** and pick it in an AI node. The provider must allow cross-origin calls from the browser, and browsers may block `http://localhost` Ollama calls from an HTTPS page. If a provider is blocked, use an HTTPS OpenAI-compatible endpoint or run the server edition. The server edition supports Ollama, OpenAI-compatible endpoints, and AI Horde with encrypted connections. Saved browser connections stay in this browser only and are never sent to GitHub or any Terressamation server.

## 7. iPhone and iPad Home Screen web clip

You can pin the website to your Home Screen. It opens full screen with the Terressamation icon.

1. Open <https://caydenwolfe.github.io/terressamation/> in **Safari** on iPhone or iPad.
2. Tap **Share**.
3. Tap **Add to Home Screen**, then tap **Add**.

The icon opens the browser edition in a standalone window with its own icon. The studio also shows a small tip with these steps; dismiss it once and it stays hidden. On Android, choose **Install app** or **Add to Home screen** in Chrome.

A web clip opens the website, so it needs an internet connection to load. Workflows and runs stay saved in that browser's local storage. A web clip does not run workflows in the background.

## 8. Optional: run the server edition

The repository also contains a self-hosted server edition for Node.js. It serves the same studio plus public webhook URLs, public form and chat pages, always-on scheduled runs, encrypted saved connections, REST API keys for outside apps, and a studio access key. Use it when you need those features, encrypted keys, or data in your own data folder instead of browser storage.

**Requirements:** Node.js 20.19 or newer.

Development mode (open on your machine, no access key):

```bash
git clone https://github.com/caydenwolfe/terressamation.git
cd terressamation
npm ci
npm run dev
```

Open <http://localhost:3000>. Data is stored in `./.data/`. The development server binds to `127.0.0.1` by default and Vite blocks `.data`, `.env*`, `secret.key`, and `access-key.txt`. Set `TERRESSAMATION_DEV_HOST` only when you need LAN or preview access, and never expose the development server to the internet: its API is open unless `TERRESSAMATION_ACCESS_KEY` is set.

Production mode (one port, locked with an access key):

```bash
npm run build
npm start
```

On first start, the server writes a generated studio access key to `<data folder>/access-key.txt`. Enter that key on the unlock screen. Set `TERRESSAMATION_ACCESS_KEY` before the first start to choose your own. Only `/api/health` and the public trigger routes stay open without the key.

Docker Compose is also included:

```bash
docker compose up --build -d
docker compose exec terressamation cat /data/access-key.txt
```

Server edition notes:

- **Data folder:** `workflows.json`, `executions.json`, `variables.json`, `versions.json`, `retention.json` (run retention policy), credentials, API key hashes, and the generated keys. Back up the data folder and your encryption key together.
- **Connections and API keys:** create connections on **Connections** and REST API keys on **Developers**. Saved connections are encrypted at rest with AES-256-GCM on the server and never appear in exports. Workflow exports scrub secret-named fields and sensitive rows, but free-text fields such as Code, notes, prompts, URLs, and body text are exported as written.
- **API keys are scoped admin-level credentials:** give each key only the scopes it needs (**Read**, **Run**, **Write**) and an optional expiry (1–3650 days or never). Keys without a scope get HTTP 403; expired keys get HTTP 401 `This API key has expired.` Any key can still read or change workflows allowed by its scopes, and workflow responses include tokens typed directly into node fields. Prefer Connections for secrets and revoke keys you no longer need. See [API.md](API.md) and the OpenAPI spec at `/openapi.yaml` for endpoint-to-scope details.
- **Schedules:** the server scheduler supports the same cron expressions and workflow timezone as the browser edition and runs while the server is running. An invalid cron expression does not run on a short loop; fix the expression in the Schedule Trigger.
- **Run retention:** **Runs → Retention** saves the policy in `retention.json` on the server and removes old runs from `executions.json` immediately, on new runs, and on startup. The same settings are available through `GET /api/retention` and `PUT /api/retention` (studio access key required). Limits are 10–5,000 runs and 1–3,650 days or no age limit; the run detail link for a removed run no longer opens.
- **Workflow CLI test runner:** with the repository checked out, run exported workflows and test cases from a terminal with `npm run workflow -- run my-workflow.json --input '{"name":"Ada"}' --offline --json` or `npm run workflow -- test my-workflow.json --cases my-workflow.cases.json`. The runner uses the same engine, stays in memory, does not read or write your app data folder, and never needs a running server. `--offline` blocks all network requests. See [CLI.md](CLI.md) for commands, flags, cases format, and exit codes.
- **Public triggers:** publish a workflow with **Live** to open its webhook, form, or chat link. Webhooks can also require a header token. Failed public runs return a generic error and an execution ID; full details stay in the studio run history.
- **Outbound requests:** HTTP, custom API, integration, and AI requests allow only http/https, always block cloud metadata and link-local addresses, and block loopback/private network targets unless you set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` (needed for local Ollama or LAN services). On the server, DNS failures or timeouts block the request. Redirects are re-checked up to 5 hops, timeouts cover the full response body, and responses are capped at 10 MB. iCloud Calendar only calls `https://*.icloud.com`.
- **Security:** the server edition is single-user with one shared access key. Keep it on a private network or behind HTTPS and authenticating proxy for remote access. Read [`SECURITY.md`](../SECURITY.md) before exposing it.
- **Full feature list:** see [`FEATURES.md`](FEATURES.md), [`API.md`](API.md), and the OpenAPI spec at `/openapi.yaml`.

Important server environment variables:

| Variable | What it does |
| --- | --- |
| `TERRESSAMATION_ACCESS_KEY` | Studio access key. In production, use this or the generated `access-key.txt`. |
| `TERRESSAMATION_ENCRYPTION_KEY` | Key for saved connection encryption. In production, use this or the generated `secret.key`. Back it up. |
| `TERRESSAMATION_DATA_DIR` | Data folder. Default `./.data`. |
| `TERRESSAMATION_ALLOW_OPEN=true` | Opens the studio API in production without a key. Only for isolated local use. |
| `TERRESSAMATION_TRUST_PROXY` | Express "trust proxy" value: a hop count such as `1`, or trusted proxy addresses/subnets such as `127.0.0.1` or `loopback`. Set this behind a reverse proxy so rate limits use real client IPs. Leave it unset when clients connect directly; `X-Forwarded-*` headers are not trusted by default. |
| `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` | Allows outbound requests to loopback and private network targets, such as Ollama at `127.0.0.1` or a LAN API. Cloud metadata and link-local addresses are still blocked. Off by default. |
| `TERRESSAMATION_DEV_HOST` | Host for `npm run dev`. Default `127.0.0.1`. Set `0.0.0.0` only for deliberate LAN or preview access. |
| `PREVIEW_HOSTNAME` | Extra allowed host names for `npm run dev` (comma-separated). No preview domains are trusted by default. |
| `VITE_TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` | Browser-build equivalent of the private network opt-in. Set it at build time if you need local or LAN endpoints from the static site. |

## 9. Troubleshooting

| Problem | Fix |
| --- | --- |
| Studio opens with example data only | Local storage was cleared, or you are in a private window or another browser. Saved connections and local API keys are cleared too. That is normal. Import a saved workflow JSON to restore workflows; add connections and keys again. |
| Workflow did not save | Check that the browser allows site data and is not in private mode with storage blocked. The browser edition keeps working in memory for the current page if storage is full. |
| Browser storage is full | Older runs are trimmed automatically. If storage is still full after trimming, saving can stop while the tab works in memory. Delete workflows or runs you no longer need, or export what matters (review the export first) and clear site data. |
| A node shows an error about a connection or key | Add a saved connection on **Connections** and pick it in the node, or switch the node to **Demo AI**. In the browser edition, the provider must allow CORS, and `http://localhost` Ollama may be blocked on an HTTPS page. Check the key, base URL, and service permissions. For encrypted keys, use the server edition. |
| Browser connection Test fails | The browser calls the provider directly. Check the API key and base URL, check that the provider allows browser calls, and avoid `http://localhost` from an HTTPS page. Try an HTTPS OpenAI-compatible endpoint or the server edition. |
| Local API key does not work from curl or another app | Browser-edition API keys work only with the **Try it locally** console and the in-browser API. For keys that outside apps can call, run the server edition. |
| Local webhook, form, or chat link does not work | Local demo triggers need the workflow to be **Live** and run only in this browser. External webhook URLs and public links need the server edition. |
| A schedule did not run | Browser schedules run only while the site is open in a tab. Check that the workflow is Live, that the schedule is due, and that the tab is visible. Check the cron expression (5 fields, or 6 with leading seconds) and the workflow timezone; an invalid expression does not run. For always-on schedules, use the server edition. |
| A REST API key gets 401 or 403 | On **Developers**, check whether the key shows **Expired** (create a new key) and whether it has the scope the endpoint needs: **Read** for GET routes, **Run** for workflow run/retry, **Write** for create, edit, delete, and publish. |
| A copied run link opens a missing-run message | The run may have been cleared, pruned by **Retention**, or created in another browser/server. Open the run on the same browser or server where it ran, or copy a fresh link from **Runs**. |
| The Retention dialog will not save | **Keep last** must be a whole number from 10 to 5,000. **Delete runs older than** must be **Forever** or a whole number of days from 1 to 3,650. Fix the inline error and save again. |
| `npm run dev` fails with a host error on a remote preview hostname | Start it with `TERRESSAMATION_DEV_HOST=0.0.0.0 PREVIEW_HOSTNAME=<host> npm run dev`. The dev server binds `127.0.0.1` by default and only allows host names you set in `PREVIEW_HOSTNAME` or `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`. |
| Server edition unlock screen rejects the key | Use `TERRESSAMATION_ACCESS_KEY` or read `<data folder>/access-key.txt`. After 8 wrong tries the same client IP waits 5 minutes, but a correct key still unlocks and resets the counter. Behind a reverse proxy, set `TERRESSAMATION_TRUST_PROXY` so limits see real client IPs. |
| Server request to localhost or a LAN address is blocked | Outbound loopback and private network addresses are blocked by default. Set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` before starting the server when you need local Ollama or LAN services. Cloud metadata addresses stay blocked. |
| Export is missing a token I typed into a note or URL | Exports scrub secret-named fields and sensitive rows, but free-text fields such as Code, notes, prompts, URLs, and body text are exported as written. Remove secrets from those fields before exporting, or use Connections for secrets. |
| Credentials say "Missing connection" after moving data | The encryption key changed or `secret.key` was lost. Restore the original key and data, or create the connection again. |
| A long server run times out at a proxy | Raise the proxy read timeout and shorten HTTP Request or Wait steps. |

## 10. Privacy and safety

- **Your work stays yours.** In the browser edition, workflows, runs, prompts, saved provider keys, API keys, form replies, and chat messages stay in this browser on this device. They are never sent to GitHub or any Terressamation server. Only workflow steps that call outside APIs send data to those APIs. Demo AI makes no network calls. See [PRIVACY.md](PRIVACY.md) for the full statement, data map, and GitHub Pages limits.
- **Browser edition:** the site is static files on GitHub Pages. Opening the page loads files from GitHub Pages like any website. All workflow logic runs in your browser. The app uses no cookies for work data, no analytics, and no third-party scripts. Local demo webhooks, forms, chat, schedules, connections, and API keys work only in this browser; **Connections** shows a local-only notice, and other browsers and devices cannot see this data. Anyone who uses this browser profile on this device can open it. Local storage is per browser profile, not per person, and is shared across every site under the same `caydenwolfe.github.io` origin. Saved connections are not passcode-encrypted. Exports scrub common secret fields but keep free-text fields as written. Import previews, version compare, Checks, expression suggestions, and live previews run locally. Imported Code steps run unsandboxed in the page; only import trusted files. Expressions use a safe interpreter. Run retention settings and cleanup stay in this browser and delete old local runs; clearing site data resets the policy.
- **Server edition:** you control the machine, the data folder, and the network. Webhooks, forms, and chat are public by design while a workflow is Live, and failed public runs return only a generic error and execution ID. API keys can be limited to Read, Run, and Write scopes with optional expiry; expired keys return 401 and missing scopes return 403. Run retention settings are saved in `retention.json` and delete old runs from your data folder. Code nodes run trusted JavaScript in-process; only run workflows you wrote or reviewed. Expressions use a safe interpreter. Outbound HTTP blocks metadata addresses and private networks by default; set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` only when needed. Use `TERRESSAMATION_TRUST_PROXY` behind a reverse proxy.
- **Repository:** `npm run check` runs typecheck, tests, a production build, and a smoke test before every release. Isolation tests (`tests/browser-local-demo.test.ts`, `tests/backend-isolation.test.ts`) check that local browser API calls make no network requests, no cookies are used, public trigger routes do not return secrets, and studio routes reject requests without the access key. Security tests cover the expression interpreter (`tests/expression-security.test.ts`), outbound URL guard (`tests/outbound-security.test.ts`), export scrubbing and import limits (`tests/import-export-security.test.ts`), and server checks (`tests/security.test.ts`, `tests/server-security.test.ts`).

Report security issues through the private process in [`SECURITY.md`](../SECURITY.md).
