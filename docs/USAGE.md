# Usage guide

Terressamation is a free AI automation studio. The fastest way to use it is the **browser edition** at <https://caydenwolfe.github.io/terressamation/>. It runs the full studio, the workflow engine, and Demo AI inside your browser. There is nothing to install, no account, and no server.

This guide shows how to use the studio, where your data lives, and how to run your own copy if you want the extra server features.

## 1. Open Terressamation

Open <https://caydenwolfe.github.io/terressamation/> in any modern browser: Chrome, Edge, Firefox, Safari, or a mobile browser.

- No account and no sign-up.
- No download. The page is the studio.
- On first load, Terressamation adds three example workflows and two real demo runs so nothing is empty.
- A thin bar at the top says **Browser edition** and lists what stays local and what needs the server.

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
| **Runs** | Search and filter run history. Open a run to see every step, copy the output, or retry the workflow. |
| **Variables** | Shared values for expressions such as `{{ $vars.COMPANY_NAME }}`. Plain values only, not secrets. |
| **Connections** | Saved provider keys and header auth. **Server edition only.** The browser edition shows a friendly note. |
| **Developers** | REST API keys for `/api/v1`. **Server edition only.** |
| **Guide** | Built-in handbook: quick start, node library, n8n comparison, and planned features. |

### Builder basics

- **Add a node:** click **+ Nodes** or press `N` / `/` to search, then click or drag it onto the canvas.
- **Connect nodes:** drag from an output port to an input port. Branching nodes have named outputs such as `true` / `false`.
- **Edit a node:** click it to open the Inspector. Rename steps, set fields, use `{{ ... }}` expressions, or enable **Retry on fail** and **Continue on error** under settings.
- **Undo / redo:** use the toolbar buttons or `Ctrl+Z` / `Ctrl+Shift+Z` (`Cmd` on Mac).
- **Run one step:** use the step test in the Inspector, or run the whole workflow and click a step in the run panel.
- **Version history:** every meaningful save records the previous version. Open the history from the builder toolbar to browse or restore one. The current state is saved first, so restore is safe.
- **Shortcuts:** press `?` in the builder for the keyboard shortcut list.
- **Import / export:** use the export menu in the builder. **Terressamation JSON** round-trips everything. **n8n JSON** is a best-effort import for core nodes. Export files never include saved credentials.

### App and integration nodes

The palette has 31 app nodes besides Slack and Discord: Google Calendar, iCloud Calendar, Gmail, Google Sheets, Google Drive, Google Tasks, Google Contacts, Microsoft Outlook, Microsoft Teams, Notion, Airtable, Trello, Asana, ClickUp, GitHub, GitLab, Linear, Jira, Stripe, Shopify, HubSpot, Salesforce, Zendesk, Telegram, Twilio, WhatsApp Business, Dropbox, Zoom, Calendly, Open-Meteo Weather, and Hacker News.

1. Add the service node, then pick its **Operation** (for example **Google Calendar → List events**). The settings below change to match the operation.
2. Add the token, API key, or email and password in the node settings. Open-Meteo and Hacker News need no key. **iCloud Calendar** uses your Apple ID and an app-specific password from appleid.apple.com (Sign in and Security), not your normal Apple ID password.
3. Run the workflow. List operations output one item per record, so you can pass the results to the next node.

In the **browser edition**, the node calls the service API directly from your browser. The service must allow cross-origin requests (CORS). Tokens you type in node settings are saved in this browser's local storage, so do not use production keys there.

In the **server edition**, you can also pick a saved **HTTP header** connection in the node's **Saved connection** field instead of typing a token. Tokens, passwords, and API keys are stripped from Terressamation JSON, n8n JSON, and template exports.

For step-by-step setup for every service (where to create keys, OAuth scopes, token lifetimes, and app-specific passwords), see [CONNECTIONS.md](CONNECTIONS.md). You can also build your own nodes for any HTTP API under **Custom API**; the guide includes a [custom API nodes walkthrough](CONNECTIONS.md#custom-api-nodes).

> Reverse-engineered private or undocumented APIs can break without warning and may break a service's terms. The nodes above use the services' documented REST, GraphQL, and CalDAV APIs.

## 4. Where your data lives in the browser edition

Everything you create in the browser edition stays in **this browser on this device**:

- Workflows, runs, version history, variables, folders, and custom API node definitions are saved in your browser's local storage for the site.
- Nothing is uploaded. There is no server, no account, and no tracking.
- A different browser, device, or private window starts with fresh example data.
- Clearing this site's data in your browser settings resets the studio. Only the latest 500 runs and 30 versions per workflow are kept; older runs are trimmed first if browser storage fills up.
- Do not type real API keys, passwords, or private data into variables, notes, or node fields in the browser edition. Use the server edition for credentials.

### Folders and downloads

- **Folders.** On the Studio page, click **New folder** to make a folder. Use the folder chips to filter saved workflows. Use the small pencil icon to rename a folder and the trash icon to delete it. Deleting a folder does not delete workflows; they move to **No folder**.
- **Move a workflow.** Use the folder selector at the bottom of a workflow card to move it to a folder or to **No folder**.
- **Download a workflow.** Click the download icon on a workflow card, or **Export** in the builder, to save the workflow as a JSON file. The file keeps custom API node definitions and strips tokens, passwords, and API keys. Import the file on another device or in the server edition to move or restore the workflow.

### Privacy, cookies, and shared computers

- **Per-browser, not per-account.** The browser edition has no accounts. Saved workflows, folders, and custom nodes belong to the browser profile on this device. Another person who uses the **same browser profile** on the same device can open this site and see them. For a shared computer, use a separate browser profile or clear this site's data when you are done.
- **Why cookies are not used for saved workflows.** Cookies are small pieces of text with a limit of about 4 KB each. The browser sends them to the web server with every request, and page scripts can read them. That is too small for workflows, folders, and custom nodes, and cookies would not keep the data away from other users of the same browser. They also add no security on a static site with no server. The browser edition keeps workspace data in local storage instead, and puts nothing in cookies.
- **Server edition.** In the server edition, workflows, folders, and custom nodes live in your data folder on your server, behind the studio access key. Use the server edition when several people need separate devices or shared access with one key.

## 5. Triggers in the browser edition

| Trigger | In the browser edition |
| --- | --- |
| **Manual** | Works. This is the main way to run workflows. |
| **Webhook** | Editable and testable with sample data. The public URL `/api/webhooks/...` needs the server edition. |
| **Form** | Editable and testable with the hosted form preview in the builder. A shareable public form link needs the server edition. |
| **Chat** | Editable and testable with the hosted chat preview. A shareable public chat link needs the server edition. |
| **Schedule** | Editable, and the schedule description is shown. Automatic timed runs need the server edition. |

Webhooks, forms, and chat only accept requests while the workflow is **Live** on a server edition. In the browser edition, **Live** is just a label that is saved with the workflow.

## 6. AI in the browser edition

The browser edition uses **Demo AI** by default. It is free, offline, needs no key, and gives deterministic drafts for every template and sample. It is not a real language model; it is built so you can learn the builder and test workflows without cost or setup.

Ollama, OpenAI-compatible endpoints, and AI Horde can be selected in AI nodes, but saved connections and keys belong to the **server edition**. For real model output without a bill, run the server edition on your machine with Ollama, or add an OpenAI-compatible connection there.

## 7. iPhone and iPad Home Screen web clip

You can pin the website to your Home Screen. It opens full screen with the Terressamation icon.

1. Open <https://caydenwolfe.github.io/terressamation/> in **Safari** on iPhone or iPad.
2. Tap **Share**.
3. Tap **Add to Home Screen**, then tap **Add**.

The icon opens the browser edition in a standalone window with its own icon. The studio also shows a small tip with these steps; dismiss it once and it stays hidden. On Android, choose **Install app** or **Add to Home screen** in Chrome.

A web clip opens the website, so it needs an internet connection to load. Workflows and runs stay saved in that browser's local storage. A web clip does not run workflows in the background.

## 8. Optional: run the server edition

The repository also contains a self-hosted server edition for Node.js. It serves the same studio plus public webhooks, hosted forms and chat pages, scheduled runs, encrypted saved connections, API keys, and a studio access key. Use it when you need those features or want data in your own folder instead of browser storage.

**Requirements:** Node.js 20.19 or newer.

Development mode (open on your machine, no access key):

```bash
git clone https://github.com/caydenwolfe/terressamation.git
cd terressamation
npm ci
npm run dev
```

Open <http://localhost:3000>. Data is stored in `./.data/`. Do not expose the development server to the internet.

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

- **Data folder:** `workflows.json`, `executions.json`, `variables.json`, `versions.json`, credentials, and the generated keys. Back up the data folder and your encryption key together.
- **Connections and API keys:** create them on the Connections and Developers pages. Secrets are encrypted at rest with AES-256-GCM on the server and never appear in exports.
- **Public triggers:** publish a workflow with **Live** to open its webhook, form, or chat link. Webhooks can also require a header token.
- **Security:** the server edition is single-user with one shared access key. Keep it on a private network or behind HTTPS and authenticating proxy for remote access. Read [`SECURITY.md`](../SECURITY.md) before exposing it.
- **Full feature list:** see [`FEATURES.md`](FEATURES.md) and [`API.md`](API.md).

## 9. Troubleshooting

| Problem | Fix |
| --- | --- |
| Studio opens with example data only | Local storage was cleared or you are in a private window or another browser. That is normal. Import a saved workflow JSON to restore it. |
| Workflow did not save | Check that the browser allows site data and is not in private mode with storage blocked. The browser edition keeps working in memory for the current page if storage is full. |
| Browser storage is full | Older runs are trimmed automatically. Delete workflows or runs you no longer need, or export what matters and clear site data. |
| A node shows an error about a connection or key | Saved connections and provider keys need the server edition. Switch the node to **Demo AI**, or run the server edition. |
| Public webhook, form, chat, or schedule link does not work | Those live triggers and automatic schedules need the server edition. |
| `npm run dev` fails with a host error on a remote preview hostname | Start it with `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=<host> npm run dev`. |
| Server edition unlock screen rejects the key | Use `TERRESSAMATION_ACCESS_KEY` or read `<data folder>/access-key.txt`. After 8 wrong tries the same IP waits 5 minutes. |
| Credentials say "Missing connection" after moving data | The encryption key changed or `secret.key` was lost. Restore the original key and data, or create the connection again. |
| A long server run times out at a proxy | Raise the proxy read timeout and shorten HTTP Request or Wait steps. |

## 10. Privacy and safety

- **Browser edition:** the site is static files on GitHub Pages. All workflow logic runs in your browser. Your workflows and runs are not sent anywhere. Demo AI makes no network calls. Outbound HTTP nodes in workflows you build do use the network when you run them, from your browser.
- **Server edition:** you control the machine, the data folder, and the network. Webhooks, forms, and chat are public by design while a workflow is Live. Code nodes run trusted JavaScript in-process; only run workflows you wrote or reviewed.
- **Repository:** `npm run check` runs typecheck, tests, a production build, and a smoke test before every release.

Report security issues through the private process in [`SECURITY.md`](../SECURITY.md).
