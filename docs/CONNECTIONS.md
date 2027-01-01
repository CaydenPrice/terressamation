# Service setup guide

This guide shows how to connect each Terressamation integration node to its service: where to get an API key, token, or app-specific password, which scopes or permissions to grant, and what to enter in the node settings.

It covers all 256 app and integration nodes, the built-in Slack and Discord webhook nodes, and custom API nodes.

Your keys and tokens stay yours. In the browser edition, whatever you type in node settings or save on **Connections** stays in this browser on this device. It goes only to the service you call when you click Test or run a workflow, and it is never sent to GitHub or any Terressamation server. Read [PRIVACY.md](PRIVACY.md) for the full statement and the in-app **Documentation** tab (`#/documentation`) for how each node works in code; the complete node reference is in [NODES.md](NODES.md).

> Links point to each provider's own console or documentation. Provider menus change over time. If a label looks different, look for the same feature in the provider's settings or developer console.

## Before you start

### Where credentials go

Integration nodes read credentials from the node settings, or from a saved connection:

| Edition | How auth works | Where secrets are stored |
| --- | --- | --- |
| Browser edition | Type the token, API key, or email and password in the node settings, or save a connection on **Connections** (local demo) and pick it in the node | This browser's local storage for this site, inside the workflow or saved connection. Never uploaded. Saved connections are masked in the app; secrets typed into node settings are stored in plain text in the workflow config, though secret-named fields (including webhook auth fields) are masked in the inspector and removed from exports. |
| Server edition | Type the token in the node settings, or pick a saved connection in the **Saved connection** field | Node fields in the workflow config or data folder; saved connections encrypted at rest with AES-256-GCM on the server |

- In both editions you can add an **HTTP header** connection under **Connections** (for example `Authorization: Bearer …`) and select it in the node's **Saved connection** field. In the browser edition it is a local demo connection kept in this browser only; the server edition encrypts it at rest. Some services need extra headers, such as `Notion-Version`, so a token field is usually simpler.
- The browser edition calls the service API directly from your browser. The service must allow cross-origin requests (CORS). Some providers block browser calls. Use the server edition for those. For the AI connections on **Connections**, Ollama at `http://localhost` may also be blocked by the browser on an HTTPS page.
- Saved provider keys in the browser edition stay in local storage without a passcode. Do not use production keys on a shared computer; use a separate browser profile or the server edition.
- **Exports are scrubbed, not a guarantee.** Terressamation JSON, n8n JSON, and template exports remove secret-named fields (such as `token`, `password`, `apiKey`, `authToken`, and similar names), sensitive header and query rows, Slack and Discord webhook URLs, embedded URL usernames and passwords, sensitive URL query values, and literal secrets found in custom API node header, query, and body templates. Free-text fields are exported as written: Code steps, notes, prompts, variable values, and arbitrary URL or body text may contain secrets that no scrubber can detect. Review every export before sharing it, and use saved Connections for secrets instead of typing them into nodes.
- **Imports, preview, and Code steps.** Every import shows a summary preview first: source format, file name, workflow name, step and connection counts, warnings, and skipped items. Nothing is created until you confirm. Imported Terressamation or n8n workflows can include Code steps, which run as unsandboxed JavaScript. In the browser edition, Code runs in this page and can read data in this browser's storage and contact other sites. Workflows that contain Code steps keep an explicit trust warning and trust button before import; only import files from people you trust. Files over 2 MB are rejected by the Import button, and the parser also rejects oversized, deeply nested, or too-large workflows (more than 200 nodes or 500 connections).

### Browser edition: local to this browser

The browser edition has no accounts and no server. On **Connections**, saved provider keys and HTTP header connections stay in this browser's local storage on this device. They are never sent to GitHub or to any Terressamation server, and other browsers and devices cannot see them. Anyone who uses this browser profile on this device can open them, so use test or limited keys on a shared computer and clear this site's browser data to remove them. The Connections page shows this local-only notice and links to **Developers** for REST API keys. Webhook auth fields (`authToken`, `basicPassword`, and `hmacSecret`) are stored in plain text in the workflow config and version history, shown masked in the inspector, and removed from exports; they are not encrypted at rest.

- A different browser, device, or private window starts with no saved connections or keys.
- Someone who uses the **same browser profile** on the same device can open the site and read saved connections. On a shared computer, use a separate browser profile or clear this site's data when you finish.
- Browser-edition connections are masked in the app and never written into exports, but they are **not encrypted with a passcode**. Use test or limited keys in the browser edition, or use the server edition for encrypted connections.
- Clearing this site's data in your browser settings removes saved connections, API keys, workflows, runs, and local settings. Export anything you need first.
- The **Variables** page links here with an app link, so it works on the website as well as on the server edition.

See [PRIVACY.md](PRIVACY.md) and [USAGE.md](USAGE.md#privacy-cookies-and-shared-computers) for the full data map and shared-computer advice.

### REST API keys are managed on Developers

**Connections** stores provider keys and HTTP header connections for nodes. REST API keys for `/api/v1` are separate and live on **Developers** (the `/api-keys` and `/keys` URLs also open Developers). Variables page links to both pages.

- Each REST API key can be limited to any of three scopes: **Read** (view workflows, runs, templates, and nodes), **Run** (trigger workflows and retry runs), or **Write** (create, edit, delete, and publish workflows).
- Keys can expire after 1–3650 days or be set to **Never expires**. Keys created before scopes and expiry existed keep full access with no expiry.
- In `/api/v1`, an expired key returns HTTP 401 with `This API key has expired.` A key without the needed scope returns HTTP 403 with `This API key does not have the "<scope>" scope.`
- In the browser edition, local demo keys work only with the in-browser API and **Try it locally** console on the same browser. In the server edition, keys work for outside apps and scripts and are stored only as SHA-256 hashes on your server. Treat every API key as an admin credential for the data it can reach; prefer Connections for secrets typed into node fields. See [API.md](API.md) for the full REST reference and OpenAPI spec.

### Outbound requests and local services

Every HTTP Request, GraphQL Request, Custom API, integration, webhook, and AI request follows the same outbound rules:

- Only `http://` and `https://` URLs are allowed. URLs with embedded usernames or passwords are rejected.
- Cloud metadata and link-local addresses (for example `169.254.169.254`, `metadata.google.internal`, and IPv6 link-local or metadata addresses) are always blocked.
- Loopback and private network addresses (`localhost`, `127.0.0.1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, and local hostnames) are blocked by default. This includes local Ollama and other LAN services. To allow them on the server edition, set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` before starting the server. For a browser build, use `VITE_TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` at build time. Only enable this when you trust every workflow and trigger that can run on that instance.
- On the server, every DNS answer for a host name is checked before the request. If DNS fails, returns no answers, or times out, the request is blocked. Redirects are followed manually, each redirect target is checked again, and chains are capped at 5 hops. Cross-origin redirects do not keep authorization headers.
- Timeouts cover the whole request, including reading the response body. Response bodies are capped at 10 MB. Error messages remove URL usernames, passwords, and query values.
- iCloud Calendar only talks to `https://*.icloud.com` hosts, including event update and delete URLs. The Apple ID app-specific password is not sent to any other host.

### Token lifetime

OAuth 2.0 **access tokens** from Google, Microsoft, Salesforce, Zoom, and similar providers usually expire after about one hour. When a token expires the node fails with HTTP 401. Get a fresh token and update the value, or pass it with an expression such as `{{ $json.access_token }}` or a variable.

Long-lived keys and tokens (API keys, personal access tokens, app-specific passwords, integration secrets) keep working until you revoke or rotate them.

### Common errors

| Error | Likely cause |
| --- | --- |
| HTTP 401 | Token is missing, expired, or revoked; wrong email or key |
| HTTP 403 | Token is valid but lacks a scope or permission, the API is not enabled, or the app or integration was not shared with the target item |
| HTTP 404 | Wrong ID, URL, subdomain, or store address; or the app or integration cannot see the item |
| HTTP 429 | Rate limit reached; wait or lower the number of items |
| Browser "Failed to fetch" | The provider blocks cross-origin calls (CORS) or the token is invalid; try the server edition |
| `401 This API key has expired.` from `/api/v1` | The REST API key passed its expiry date. Create a new key on **Developers**, or set expiry to **Never expires**. |
| `403 This API key does not have the "write" scope.` from `/api/v1` | The REST API key lacks that scope. Create a key with the needed Read, Run, or Write scope on **Developers**. |

---

## Quick reference

| Service | Node type | Auth needed | Where to get it |
| --- | --- | --- | --- |
| [Google Calendar](#google-calendar-notes) | `app.google-calendar` | OAuth access token | Google Cloud project + OAuth Playground |
| [iCloud Calendar](#icloud-calendar) | `app.icloud-calendar` | Apple ID + app-specific password | appleid.apple.com |
| [Gmail](#gmail-notes) | `app.gmail` | OAuth access token | Google Cloud project + OAuth Playground |
| [Google Sheets](#google-sheets-notes) | `app.google-sheets` | OAuth access token | Google Cloud project + OAuth Playground |
| [Google Drive](#google-drive-notes) | `app.google-drive` | OAuth access token | Google Cloud project + OAuth Playground |
| [Google Tasks](#google-tasks-notes) | `app.google-tasks` | OAuth access token | Google Cloud project + OAuth Playground |
| [Google Contacts](#google-contacts-notes) | `app.google-contacts` | OAuth access token | Google Cloud project + OAuth Playground |
| [Microsoft Outlook](#microsoft-services) | `app.outlook` | Microsoft Graph token | Microsoft Entra app registration |
| [Microsoft Teams](#microsoft-services) | `app.microsoft-teams` | Microsoft Graph token | Microsoft Entra app registration |
| [Notion](#notion) | `app.notion` | Integration secret | notion.so/my-integrations |
| [Airtable](#airtable) | `app.airtable` | Personal access token | airtable.com/create/tokens |
| [Trello](#trello) | `app.trello` | API key + token | trello.com/power-ups/admin |
| [Asana](#asana) | `app.asana` | Personal access token | Asana developer console |
| [ClickUp](#clickup) | `app.clickup` | Personal token | ClickUp Settings → Apps |
| [GitHub](#github) | `app.github` | Personal access token | github.com/settings/tokens |
| [GitLab](#gitlab) | `app.gitlab` | Personal access token | gitlab.com user settings |
| [Linear](#linear) | `app.linear` | API key | Linear personal API keys |
| [Jira](#jira) | `app.jira` | Email + API token + site URL | id.atlassian.com |
| [Stripe](#stripe) | `app.stripe` | Secret or restricted key | dashboard.stripe.com/apikeys |
| [Shopify](#shopify) | `app.shopify` | Admin API access token + store URL | Shopify admin → Develop apps |
| [HubSpot](#hubspot) | `app.hubspot` | Private app token | HubSpot Settings → Integrations |
| [Salesforce](#salesforce) | `app.salesforce` | OAuth access token + instance URL | Salesforce connected app |
| [Zendesk](#zendesk) | `app.zendesk` | Agent email + API token + subdomain | Zendesk Admin Center |
| [Telegram](#telegram) | `app.telegram` | Bot token | @BotFather |
| [Twilio](#twilio) | `app.twilio` | Account SID + auth token | Twilio console |
| [WhatsApp Business](#whatsapp-business) | `app.whatsapp` | Cloud API token + phone number ID | Meta app dashboard |
| [Dropbox](#dropbox) | `app.dropbox` | Access token | Dropbox App Console |
| [Zoom](#zoom) | `app.zoom` | Access token | Zoom App Marketplace |
| [Calendly](#calendly) | `app.calendly` | Personal access token | Calendly API and webhooks |
| [Open-Meteo Weather](#open-meteo-weather) | `app.open-meteo` | No key | Nothing to do |
| [Hacker News](#hacker-news) | `app.hackernews` | No key | Nothing to do |
| [Slack](#slack) | `action.slack` | Incoming webhook URL | api.slack.com/apps |
| [Discord](#discord) | `action.discord` | Channel webhook URL | Discord channel settings |
| [Custom API nodes](#custom-api-nodes) | `custom.<id>` | None, bearer, header, or basic | Your own API service |

---

## Google services

Nodes: **Google Calendar**, **Gmail**, **Google Sheets**, **Google Drive**, **Google Tasks**, **Google Contacts**.

All six nodes use one Google OAuth 2.0 **access token** in the **Google access token** field. The token starts with `ya29.` and expires after about one hour.

### One-time Google Cloud setup

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. Open **APIs & Services → Library** and enable the APIs you need:
   - **Google Calendar API** for Google Calendar
   - **Gmail API** for Gmail
   - **Google Sheets API** for Google Sheets
   - **Google Drive API** for Google Drive
   - **Google Tasks API** for Google Tasks
   - **People API** for Google Contacts
3. Open **Google Auth Platform → Branding** (or **APIs & Services → OAuth consent screen**). Give the app a name, pick **External** (or **Internal** for a Google Workspace org), and add your own Google account under **Audience → Test users** while the app is in Testing.
4. Open **Clients → Create client** (or **Credentials → Create credentials → OAuth client ID**). Pick **Web application** and add this authorized redirect URI: `https://developers.google.com/oauthplayground`. Create the client and copy the **Client ID** and **Client secret**.

### Get an access token with OAuth 2.0 Playground

1. Open the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
2. Click the gear icon, enable **Use your own OAuth credentials**, and paste your Client ID and Client secret.
3. In **Step 1**, enter the scopes for the node you use (see the table below). To enter more than one scope, separate them with spaces or add them one at a time.
4. Click **Authorize APIs**, sign in with your Google account, and allow access.
5. In **Step 2**, click **Exchange authorization code for tokens** and copy the **Access token**.
6. Paste the token into the node's **Google access token** field.

For schedules and long-running workflows, create your own OAuth flow and pass a fresh token with an expression (for example `{{ $json.access_token }}`) or store it in a variable. When an app is in Testing mode, refresh tokens also expire after 7 days. Publish the app or add test users again if that happens.

### Scopes per node

| Node | Operations | Least-privilege scopes |
| --- | --- | --- |
| **Google Calendar** | List calendars, list events, create, update, delete events, free/busy | `https://www.googleapis.com/auth/calendar.events` + `https://www.googleapis.com/auth/calendar.readonly` for list calendars and free/busy. Or `https://www.googleapis.com/auth/calendar` for all calendar actions |
| **Gmail** | Send email | `https://www.googleapis.com/auth/gmail.send` |
| **Gmail** | List messages, get message | `https://www.googleapis.com/auth/gmail.readonly` |
| **Google Sheets** | Read range, append row, update range, clear range | `https://www.googleapis.com/auth/spreadsheets` |
| **Google Drive** | List files, get file | `https://www.googleapis.com/auth/drive.readonly` |
| **Google Drive** | Create folder, delete file | `https://www.googleapis.com/auth/drive.file` for items the app creates or opens, or `https://www.googleapis.com/auth/drive` for full access |
| **Google Tasks** | List tasks, create task, complete task | `https://www.googleapis.com/auth/tasks` |
| **Google Contacts** | List contacts | `https://www.googleapis.com/auth/contacts.readonly` |
| **Google Contacts** | Create contact | `https://www.googleapis.com/auth/contacts` |

### Google Calendar notes

- **Calendar ID**: `primary` for your main calendar, or the calendar's email address for a shared calendar. Use **List calendars** first to find IDs.
- **Starts after** defaults to `{{ $now }}`. Event IDs come from **List events**.
- **Timezone** and times use ISO 8601 date-time text.

### Gmail notes

- **Send email** builds a MIME message and calls `/users/me/messages/send`. The **From** field is optional. It must be your own Gmail address or a verified **Send mail as** alias.
- To list or read messages, add the `gmail.readonly` scope to the token.

### Google Sheets notes

- Paste the **Spreadsheet ID** from the sheet URL (`https://docs.google.com/spreadsheets/d/<ID>/edit`).
- **Range** uses A1 notation, for example `Sheet1!A1:C10`.

### Google Drive notes

- Use **List files** to find file IDs. A folder is a file with a folder MIME type.
- **Create folder** needs a name and optional parent ID.

### Google Tasks notes

- Use `@default` as the **Task list ID** for your main list, or list task lists to find another ID.

### Google Contacts notes

- **List contacts** reads your **Connections** (your saved contacts), not other Google directories.
- **Create contact** needs the `contacts` scope, not only `contacts.readonly`.

---

## iCloud Calendar

Node: **iCloud Calendar** (`app.icloud-calendar`). It uses CalDAV at `https://caldav.icloud.com/` to list, create, update, and delete calendar events.

**iCloud Calendar does not use an API key.** Apple calls the credential an **app-specific password**. Your normal Apple ID password will not work here.

### Setup

1. Make sure two-factor authentication (2FA) is on for your Apple ID. Apple requires it for app-specific passwords.
2. Sign in at [account.apple.com](https://account.apple.com/) (the old `appleid.apple.com` address redirects there) with your Apple ID.
3. Open **Sign-In and Security → App-Specific Passwords** (some accounts show **App-Specific Passwords** directly).
4. Click **Generate an app-specific password** (the plus button), give it a label such as `Terressamation`, and confirm.
5. Copy the password shown in the form `xxxx-xxxx-xxxx-xxxx`. Apple shows it only once.
6. In the iCloud Calendar node, enter:
   - **Apple ID**: your full Apple ID email address, for example `you@icloud.com` or your Apple ID email
   - **App-specific password**: the `xxxx-xxxx-xxxx-xxxx` value
7. Run the **List events** operation to test. Use **Calendar name** to pick a calendar by display name; leave it blank to use the first calendar. The result includes an `href` and `etag` for each event. Pass them to **Update event** or **Delete event** so updates do not overwrite changes made on another device.

### Notes

- App-specific passwords work only over HTTPS, which Terressamation uses.
- Do not use your main Apple ID password, and do not paste the app-specific password into notes, variables, or exported workflows.
- You can revoke the password at any time from the same **App-Specific Passwords** screen. Revoking it signs Terressamation out immediately.
- If your workflow runs on the server edition, the password is stored in the workflow config or data folder like other node fields. Save the workflow carefully.
- If a request returns HTTP 401, generate a new app-specific password, check that your Apple ID email is exact, and confirm iCloud Calendar is enabled for that Apple ID.
- For safety, iCloud Calendar refuses non-HTTPS URLs and any host outside `icloud.com`. Update and delete event URLs must point to `https://*.icloud.com`; the node will not send your Apple ID password to any other host, even if `eventUrl` comes from an expression over form or webhook data.
- iCloud uses CalDAV, not the Google-style REST API. Some very old iCloud accounts need an app-specific password first before CalDAV works with third-party apps. Apple's guide: [Use app-specific passwords](https://support.apple.com/en-us/102654).

---

## Microsoft services

Nodes: **Microsoft Outlook** (`app.outlook`) and **Microsoft Teams** (`app.microsoft-teams`). Both use a **Microsoft Graph access token** (starts with `eyJ...`) and call `https://graph.microsoft.com/v1.0`. Tokens expire after about one hour.

### Setup with a Microsoft Entra app registration

1. Open the [Microsoft Entra admin center](https://entra.microsoft.com/) and go to **Applications → App registrations → New registration**.
2. Name the app (for example `Terressamation`) and choose who can sign in:
   - **Accounts in any organizational directory and personal Microsoft accounts** for both work and personal accounts
   - **Accounts in this organizational directory only** for a single tenant
3. Under **Redirect URI**, choose **Public client/native (mobile & desktop)** and use a loopback or native redirect such as `https://login.microsoftonline.com/common/oauth2/nativeclient`, or add a web redirect for your own OAuth relay. Register the app and copy the **Application (client) ID**.
4. For delegated access with a client secret, open **Certificates & secrets → Client secrets → New client secret** and copy the value. For a desktop or public client, you can skip the secret and use proof key for code exchange (PKCE). Native apps are not recommended for client secrets.
5. Open **API permissions → Add a permission → Microsoft Graph → Delegated permissions** and add the permissions you need (see the table below). Grant admin consent if your tenant requires it.
6. Get an access token with an OAuth 2.0 authorization code flow (or device code flow). For a quick test you can also sign in to [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer/), consent to the needed permissions, and copy the access token from the **Access token** tab. Graph Explorer tokens work for testing but are short-lived.
7. Paste the token into the node's **Microsoft Graph token** field.

### Delegated permissions per node

| Node | Operations | Delegated permissions |
| --- | --- | --- |
| **Microsoft Outlook** | List messages | `Mail.Read` or `Mail.ReadWrite` |
| **Microsoft Outlook** | Send email | `Mail.Send` |
| **Microsoft Outlook** | List events, create event | `Calendars.Read` or `Calendars.ReadWrite` |
| **Microsoft Teams** | List teams | `Team.ReadBasic.All` |
| **Microsoft Teams** | Send channel message | `ChannelMessage.Send` (and `Team.ReadBasic.All` to find team and channel IDs) |

Add `offline_access` and `openid profile` if you want a refresh token for your own OAuth flow.

### Notes

- Outlook **To** addresses and event start/end times use text and ISO 8601 values. Send operations need your own mailbox.
- For Teams, run **List teams** first to find the team ID, then find the channel ID (for example with **Get channels** in Graph Explorer). The node needs both IDs to post.
- If a tenant blocks user consent, ask an administrator to grant consent for the app.

---

## Developer and DevOps services

### GitHub

Node: `app.github`. Auth: bearer **GitHub token**.

1. Open [github.com/settings/tokens](https://github.com/settings/tokens).
2. Pick **Fine-grained tokens → Generate new token** (preferred) or **Tokens (classic) → Generate new token**.
   - Fine-grained: select the repositories the workflow uses. Under **Repository permissions**, grant **Issues: Read and write** (list and create issues, add comments), **Pull requests: Read-only** (list pull requests), and **Contents: Read-only** (get repository details). **Metadata: Read-only** is added automatically.
   - Classic: select the `repo` scope for private repositories or `public_repo` for public ones.
3. Set an expiration date, create the token, and copy it (`github_pat_...` or `ghp_...`).
4. Paste it into the **GitHub token** field. Tokens expire on the date you choose.

Operations: get repository, list issues, create issue, comment on issue, list pull requests. Use the repository owner and name without the `https://github.com/` prefix.

### GitLab

Node: `app.gitlab`. Auth: **PRIVATE-TOKEN** header with a **GitLab access token** (`glpat-...`).

1. Open [gitlab.com/-/user_settings/personal_access_tokens](https://gitlab.com/-/user_settings/personal_access_tokens) and choose **Add new token**.
2. Give it a name, expiry date, and the `api` scope (or `read_api` if you only read; creating issues needs `api`).
3. Create it and copy the token.
4. Paste it into the **GitLab access token** field. The node sends it in the `PRIVATE-TOKEN` header and calls `https://gitlab.com/api/v4`. Use project IDs or URL-encoded `namespace/project` paths in project fields.

### Linear

Node: `app.linear`. Auth: bearer **Linear API key** (`lin_api_...`), GraphQL `https://api.linear.app/graphql`.

1. In Linear, open **Settings → Account → Security & access → Personal API keys** (menu names vary slightly by workspace).
2. Create a key for Terressamation and copy it. Linear shows the key once.
3. Paste it into the **Linear API key** field.
4. For **Create issue**, enter the team ID. You can find it in Linear under **Settings → Teams** or in the URL of a team page, and use **List issues** to check access.

Token expiry is controlled by the key settings in Linear. Revoke keys you no longer use.

### Jira

Node: `app.jira`. Auth: basic **Atlassian account email** + **API token**, plus the **Site URL** field.

1. Open [id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens) and choose **Create API token**.
2. Give it a label and copy the token (`ATATT...`).
3. In the Jira node, enter:
   - **Site URL**: your Jira Cloud address, for example `https://acme.atlassian.net` (no trailing slash needed)
   - **Atlassian account email**: the email address of your Atlassian account
   - **API token**: the token you copied
4. For **Search issues**, the **JQL query** default uses `project = PROJ`. Change `PROJ` to your project key (for example `project = ENG ORDER BY created DESC`).
5. For **Create issue**, fill **Project key**, **Issue type** (for example `Task`, `Bug`, or `Story`; must exist in the project's issue type scheme), **Summary**, and optional **Description**.

Jira Cloud accepts API tokens for basic auth until you revoke them. Newer Atlassian accounts may require API token auth with your account email; do not use your account password.

### Stripe

Node: `app.stripe`. Auth: bearer **Stripe secret key** (`sk_test_...` or `sk_live_...`). Stripe API requests need form-encoded bodies; the node handles that format.

1. Open the [Stripe API keys page](https://dashboard.stripe.com/apikeys). Start in **Test mode** first.
2. Use a **Restricted key** (`rk_...`) when possible. Choose **Create restricted key**, grant the minimum permissions the workflow needs:
   - **Customers**: Read (list) and Write (create)
   - **Charges**: Read (list charges)
   - **PaymentIntents**: Write (create payment intent)
   - **Invoices**: Read (list invoices)
3. If you use the secret key instead, copy the **Secret key** for test or live mode. Never put a live secret key in an exported workflow or the browser edition.
4. Paste the key into the **Stripe secret key** field.

Amounts use the smallest currency unit (for example `1000` = $10.00 in USD). Use test mode with Stripe test cards until the workflow is ready.

### Shopify

Node: `app.shopify`. Auth: **X-Shopify-Access-Token** header with an **Admin API access token** (`shpat_...`), plus the **Admin API base URL** field.

1. In Shopify admin, open **Settings → Apps and sales channels → Develop apps → Create an app**.
2. Open **Configure Admin API scopes** and enable the scopes you need:
   - `read_orders` for **List orders** and **Get order**
   - `read_products` for **List products**
   - `write_products` for **Create product**
3. Save and click **Install app**.
4. Open **API credentials** and copy the **Admin API access token**. Shopify shows it only once.
5. In the node, set **Admin API base URL** to `https://your-store.myshopify.com/admin/api/2025-01`, replacing `your-store` with your shop's handle.
6. Paste the token into the **Admin API access token** field.

Shopify releases API versions every few months and supports each version for about a year. If Shopify reports that `2025-01` is unsupported, change the version in the base URL to a current one (for example `2025-10` or later) from [Shopify API versioning](https://shopify.dev/docs/api/usage/versioning).

### HubSpot

Node: `app.hubspot`. Auth: bearer **HubSpot private app token** (`pat-na1-...`).

1. In HubSpot, open **Settings → Integrations → Private apps → Create a private app**.
2. Open the **Scopes** tab and add:
   - `crm.objects.contacts.read` (list contacts)
   - `crm.objects.contacts.write` (create and update contacts)
   - `crm.objects.deals.read` and `crm.objects.deals.write` (create deals)
3. Create the app and copy the **Access token** from the **Auth** tab.
4. Paste it into the **HubSpot private app token** field.

Private app tokens stay valid until you rotate or delete the app.

### Salesforce

Node: `app.salesforce`. Auth: bearer **Salesforce access token**, plus the **Instance URL** field.

1. In Salesforce Setup, open **App Manager → New Connected App**.
2. Enable **OAuth Settings**, set a callback URL for your OAuth flow (for example `https://localhost/callback`), and add the `api` scope (add `refresh_token, offline_access` for refresh tokens).
3. Save the app, then open **Manage Consumer Details** to copy the **Consumer Key** and **Consumer Secret**. You may need to verify your identity.
4. Get an access token with an OAuth 2.0 flow:
   - Authorization code flow (recommended): send users to `https://login.salesforce.com/services/oauth2/authorize` (or your My Domain login URL), then exchange the code at `/services/oauth2/token`.
   - For a quick test, you can use a connected app with the OAuth 2.0 username-password flow enabled if your org allows it, or a service integration user.
5. Enter **Instance URL** using your Salesforce My Domain, for example `https://acme.my.salesforce.com`, without a trailing slash. API requests go to `/services/data/vXX.X/sobjects/...` on that host.
6. Paste the token into the **Salesforce access token** field.

Salesforce access tokens expire based on session settings (often 15 minutes to 2 hours). Build a refresh step in your own OAuth flow and pass the new token with an expression. **Run SOQL query** takes standard SOQL, for example `SELECT Id, Name FROM Account LIMIT 10`. For **Create record** and **Update record**, use the API object name (for example `Lead` or `Account`) and a JSON object of fields.

### Zendesk

Node: `app.zendesk`. Auth: basic **Agent email** + **API token**, plus the **Subdomain** field.

1. In Zendesk Admin Center, open **Apps and integrations → APIs → Zendesk API**.
2. Open the **Token access** section (under **Settings**) and enable **Token access** if it is off. Add your app or allow all if your security policy permits.
3. Click **Add API token**, give it a description (for example `Terressamation`), and copy the token. It is shown once.
4. In the node, enter:
   - **Subdomain**: the part before `.zendesk.com` in your Zendesk address (for example `acme` for `acme.zendesk.com`)
   - **Agent email**: the email address of a Zendesk **agent** account (not a light agent or end user)
   - **API token**: the token you copied

Zendesk API tokens do not expire on their own. Revoke them in the same screen if needed. Requester email and other ticket fields are operation settings.

---

## Project and task services

### Notion

Node: `app.notion`. Auth: bearer **Notion integration token** (`ntn_...` or `secret_...`). The node sends `Notion-Version: 2022-06-28`.

1. Open [notion.so/my-integrations](https://www.notion.so/my-integrations) (or **Settings → Connections → Develop or manage integrations** in Notion) and click **New integration**.
2. Name it (for example `Terressamation`), pick your workspace, and choose the capabilities you need: **Read content**, **Insert content**, **Update content**.
3. Save it and copy the **Internal Integration Secret**.
4. Open each page or database the workflow uses in Notion, click the `•••` menu (or **Share**), open **Connections**, and add your integration. Pages the integration cannot see return "not found" or HTTP 404.
5. Paste the token into the **Notion integration token** field. Use the page or database ID from the Notion URL (the 32-character ID before the page title, or from **Search** results).

**Tip:** For **Query database**, use the database ID. For **Create page**, provide the parent database ID and JSON properties. Notion integration tokens do not expire until you regenerate them.

### Airtable

Node: `app.airtable`. Auth: bearer **Airtable personal access token** (`pat...`).

1. Open [airtable.com/create/tokens](https://airtable.com/create/tokens) and click **Create new token**.
2. Give it a name (for example `Terressamation`) and add scopes:
   - `data.records:read` (list records)
   - `data.records:write` (create, update, delete records)
   - `schema.bases:read` (optional, helps when picking table names)
3. Under **Access**, add the bases the workflow uses. A token cannot read a base it is not scoped to.
4. Create the token and copy it. Airtable shows it once.
5. Paste it into the **Airtable personal access token** field.

For each operation, fill **Base ID** (starts with `app`, from the base URL `https://airtable.com/appXXXXXXXXXXXXXX/...`) and **Table name or ID** (for example `Leads` or `tblXXXXXXXXXXXXXX`). **Fields (JSON)** uses Airtable field names as keys, for example `{"Name": "{{ $json.name }}"}`.

### Trello

Node: `app.trello`. Auth: **API key** and **Token** fields. Trello sends these as query parameters, and both must be present.

1. Open [trello.com/power-ups/admin](https://trello.com/power-ups/admin) (or [trello.com/app-key](https://trello.com/app-key)) to find your **API key**.
2. On the same page, click the **Token** link (or **Manually generate a Token**), choose the workspace and permissions (read and write for cards and comments), and authorize. Copy the token.
3. In the node, paste **API key** and **Token**. You need both fields for every operation.
4. Run **List my boards** to get board IDs, then list cards in a list to get list IDs. Card IDs come from list results.

Trello member tokens stay valid until you revoke them on the same page. Revoke unused tokens there. Treat the token like a password; it grants access to your boards.

### Asana

Node: `app.asana`. Auth: bearer **Asana personal access token**.

1. Open the [Asana developer console](https://app.asana.com/0/my-apps) (or **My apps → Developer apps** in Asana) and click **Create new token**.
2. Give it a name, agree to the terms, and copy the token.
3. Paste it into the **Asana personal access token** field.
4. Run **List workspaces** to get workspace IDs, then **List projects** and **List tasks**. **Create task** needs a project ID and a name. **Complete task** needs the task ID.

Tokens do not expire automatically. Revoke the token in the developer console if it leaks.

### ClickUp

Node: `app.clickup`. Auth: bearer **ClickUp personal token** (`pk_...`).

1. In ClickUp, open **Settings → Apps → API Token** (or click your avatar → **Settings → Apps**).
2. Click **Generate** (or **View Token**) and copy your personal token.
3. Paste it into the **ClickUp personal token** field.
4. Use **List tasks** with a list ID to test. List IDs appear in ClickUp list URLs. **Create task** and **Update task** need the list ID and task ID fields shown in the node.

ClickUp personal tokens do not expire until you regenerate them in Settings. Some ClickUp plans restrict API access; check your plan if a request returns HTTP 403.

---

## CRM and scheduling services

### Calendly

Node: `app.calendly`. Auth: bearer **Calendly personal access token**.

1. Open Calendly's **Integrations → API and webhooks** page (or go to [calendly.com/integrations/api_webhooks](https://calendly.com/integrations/api_webhooks)).
2. Under **Personal access tokens**, click **Generate new token**. Name it (for example `Terressamation`), set an expiry if offered, and choose the scope needed to read scheduled events and invitees.
3. Copy the token. Calendly shows it once.
4. Paste it into the **Calendly personal access token** field.
5. Run **Get current user** first. The result includes your user URI (`https://api.calendly.com/users/...`) and current organization URI (`https://api.calendly.com/organizations/...`). Pass these to **List scheduled events** as **Organization URI** and **User URI** (or use expressions from the previous step). Pass an event UUID from the results to **List invitees**.

Organization-level tokens belong to the organization owner; user-level tokens only see that user's events.

### Zoom

Node: `app.zoom`. Auth: bearer **Zoom access token**.

1. Sign in to the [Zoom App Marketplace](https://marketplace.zoom.us/) with your Zoom account and open **Develop → Build App**.
2. Choose **Server-to-Server OAuth** (for an account-owned integration) or **General App** with OAuth user authorization.
3. For **Server-to-Server OAuth**, add scopes such as `meeting:read:list_meetings` (or `meeting:read`), `meeting:write` (create and delete meetings), and `user:read` (read your own meetings), then copy the **Account ID**, **Client ID**, and **Client Secret**.
4. Request an access token. For Server-to-Server OAuth, call `POST https://zoom.us/oauth/token?grant_type=account_credentials&account_id=<ACCOUNT_ID>` with HTTP Basic auth (`Client ID:Client Secret`). The response contains `access_token`, valid for about 1 hour. You can make this call with an HTTP Request node in a workflow.
5. Paste the access token into the **Zoom access token** field.

Zoom meeting times use ISO 8601, for example `2026-01-15T15:00:00Z`, and **Duration** is in minutes. Zoom returns HTTP 124 for an expired token.

### Microsoft Outlook and Microsoft Teams

Covered under [Microsoft services](#microsoft-services).

---

## Communication services

### Slack

Node: `action.slack`. Auth: **Slack webhook URL** (an incoming webhook). No token field.

1. Open [api.slack.com/apps](https://api.slack.com/apps) and click **Create New App → From scratch**.
2. Name the app (for example `Terressamation`), pick your workspace, and create it.
3. Open **Incoming Webhooks**, turn **Activate Incoming Webhooks** on, and click **Add New Webhook to Workspace**.
4. Choose the channel the app posts to and allow access. Copy the webhook URL (`https://hooks.slack.com/services/...`).
5. Paste it into the node's **Slack webhook URL** field. Write your message in **Message**. Slack formatting (`*bold*`, links, line breaks) works.

Webhook URLs are bearer secrets: anyone with the URL can post to that channel. Exports scrub Slack and Discord webhook URLs, but do not rely on that alone: free-text fields such as notes and messages are exported as written. Review exports before sharing them. Remove the webhook in the Slack app settings if it leaks.

### Discord

Node: `action.discord`. Auth: **Discord webhook URL**. No token field.

1. In Discord, open **Server Settings → Integrations → Webhooks** and click **New Webhook** (or **Create Webhook**).
2. Pick the channel, give the webhook a name, and click **Copy Webhook URL** (`https://discord.com/api/webhooks/...`).
3. Paste it into the node's **Discord webhook URL** field. Set **Message** (the default uses `{{ $json.summary }}`) and optionally a **Bot name**.
4. Save. Discord webhooks post directly to the chosen channel.

Keep the webhook URL private. Anyone with it can post to that channel. Exports scrub Discord webhook URLs, but free-text fields are exported as written, so review exports before sharing. Delete and recreate the webhook if it leaks.

### Telegram

Node: `app.telegram`. Auth: **Bot token** field (used in the URL path `https://api.telegram.org/bot<token>`).

1. Open Telegram and start a chat with [@BotFather](https://t.me/BotFather).
2. Send `/newbot`, choose a display name and a username ending in `bot`.
3. BotFather gives you a token like `123456789:AAE...`. Copy it into the node's **Bot token** field.
4. To get a **Chat ID**, send a message to your bot (or add it to a channel/group), then run the node's **Get recent updates** operation and read `message.chat.id` from the output. For a channel, use `@yourchannel` if the bot is an admin, or the numeric `-100...` ID.
5. Run **Send message** with **Chat ID** and **Message**. Choose **Format** `HTML` or `MarkdownV2` if you use formatting.

The bot token is a secret. Terressamation strips `token` fields from exports. If the token leaks, revoke it with `/revoke` in BotFather and update the workflow. Bot API docs: [core.telegram.org/bots/api](https://core.telegram.org/bots/api).

### Twilio

Node: `app.twilio`. Auth: basic **Account SID** + **Auth token**. The node sends SMS and lists messages.

1. Open the [Twilio Console](https://console.twilio.com/) dashboard and copy the **Account SID** (`AC...`) and **Auth token**.
2. In the node, enter **Account SID** and **Auth token**.
3. For **Send SMS**, enter:
   - **To number**: destination in E.164 format, for example `+15551234567`
   - **From number**: a Twilio phone number you own in your account, or a verified caller ID. Trial accounts can send only to verified destination numbers.
   - **Message**: the SMS text
4. **List messages** filters by **To number**, **From number**, and **Max results**.

The Auth token is a secret; revoke and regenerate it in the console if it leaks (this breaks existing workflows until you update them). Message bodies are sent form-encoded by the node.

### WhatsApp Business

Node: `app.whatsapp`. Auth: bearer **WhatsApp Cloud API token**, plus the **Phone number ID** field. It uses the Meta Graph API (`https://graph.facebook.com/v21.0`).

1. Open [developers.facebook.com/apps](https://developers.facebook.com/apps) and create an app (choose **Business** as the use case or app type).
2. In the app dashboard, add the **WhatsApp** product.
3. In **WhatsApp → API Setup**, connect a Meta Business Portfolio, add and verify a WhatsApp Business phone number, and copy the **Phone number ID**.
4. Copy a token:
   - **Temporary access token**: shown on the API Setup page. It expires in about 24 hours. Use it only for testing.
   - **System User token (recommended)**: open Meta Business Settings → Users → System users, create or select a system user, assign the app and the WhatsApp Business account with full control, then generate a token with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions. System user tokens can be set to never expire.
5. In the node, paste the token into **WhatsApp Cloud API token** and the numeric phone number ID into **Phone number ID**.
6. **To number** uses international format without a plus sign, for example `15551234567`.

Important WhatsApp rules:
- In development mode, you can send only to phone numbers added to the test recipient list.
- A free-form text message is allowed only inside the 24-hour customer service window (after the user messages you last). Outside that window, use an approved message template. The node's **Send message** operation sends plain text, so plan your workflow around the 24-hour window.
- If a request fails with permissions errors, check that the token belongs to a system user or app with access to the same business portfolio as the phone number.

---

## Storage and file services

### Dropbox

Node: `app.dropbox`. Auth: bearer **Dropbox access token** (`sl...`).

1. Open the [Dropbox App Console](https://www.dropbox.com/developers/apps) and click **Create app**.
2. Choose **Scoped access**, pick **App folder** (access to one folder) or **Full Dropbox**, and name the app.
3. Open the **Permissions** tab and enable:
   - `files.metadata.read` (list folders, get metadata)
   - `files.metadata.write` (create folders)
4. Click **Submit** to save permissions.
5. Open the **Settings** tab and click **Generate** under **Generated access token**. Copy the token.
6. Paste it into the **Dropbox access token** field.

Dropbox generated access tokens are short-lived (currently about 4 hours). When requests fail with HTTP 401, generate a new token, or implement a refresh-token OAuth flow and pass the new access token with an expression. Paths in the node use Dropbox path format, for example `/Photos` or `""` for the root folder (App folder apps see only their app folder).

---

## No-key services

### Open-Meteo Weather

Node: `app.open-meteo`. **No API key is needed.** Open-Meteo offers a free non-commercial endpoint at `https://api.open-meteo.com/v1/forecast`.

- Enter **Latitude** and **Longitude** in decimal degrees (the defaults use New York City).
- **Current weather** returns temperature, humidity, weather code, and wind speed.
- **Hourly forecast** takes **Days** (1–16) and returns hourly temperature, precipitation probability, and weather code.
- For commercial use or heavy traffic, see the [Open-Meteo terms](https://open-meteo.com/en/terms) and paid options.

### Hacker News

Node: `app.hackernews`. **No API key is needed.** It uses the free [Hacker News Firebase API](https://github.com/HackerNews/API) at `https://hacker-news.firebaseio.com/v0`.

- **Top story IDs** returns the current top story IDs (optional max results).
- **Get story or comment** takes an item ID from the results and returns the story text, URL, score, and comment count.
- The API is experimental and rate-limited without keys; do not poll more than needed.

---

## Custom API nodes

Custom API nodes let you build your own node for any HTTP API that is not in the built-in catalog. Open **Custom API** in the sidebar (route `/custom-api`) to create, edit, and delete definitions. Saved custom nodes appear in the builder's node palette under **Actions** with a `Code2` icon.

### What a custom node definition contains

| Setting | What it does |
| --- | --- |
| **Name** | Label shown in the palette, on the canvas, and in run logs |
| **ID** | Short slug used in the node type `custom.<id>` (letters, numbers, dashes; filled from the name if left blank) |
| **Description** | Short text shown in the palette |
| **Method** | `GET`, `POST`, `PUT`, `PATCH`, or `DELETE` |
| **URL** | Full request URL. Use `{fieldKey}` placeholders and `{{ $json.name }}` expressions |
| **Auth** | `none`, `bearer` (adds `Authorization: Bearer <token>`), `header` (adds your chosen header, default `X-API-Key`, with the token), or `basic` (adds `Authorization: Basic` with username and password) |
| **Auth header** | Header name used when Auth is `header` |
| **Headers** | JSON object of headers, for example `{"Accept":"application/json"}`. Values support placeholders and expressions |
| **Query** | JSON object of query parameters, for example `{"q":"{query}","limit":"10"}` |
| **Body** | Request body template. Use a JSON object for JSON APIs; the node sends it as JSON or form-encoded data based on **Content type** |
| **Content type** | `json`, `form`, or `none`. GET and DELETE requests do not send a body |
| **Result key** | Optional dotted path in the JSON response. If it points to an array, the node outputs one item per entry (for example `data.items` or `results`) |
| **Fields** | Your own settings shown in the node panel: key, label, type (text, textarea, number, boolean, JSON, select), default value, placeholder, and required flag |

### Credentials and auth fields

The credential fields are added to every custom node automatically:

- **Auth `bearer` or `header`** adds a **token** setting named **API token**.
- **Auth `basic`** adds **username** and **password** settings.

These settings hold your secret values. You cannot use `token`, `username`, `password`, `__proto__`, `constructor`, or `prototype` as custom field keys. The node definition itself should contain no secret; secrets live in each node's settings in the workflow. Secret-named fields, sensitive header and query rows, sensitive URL values, and detectable literal secrets in `customDef` header, query, and body templates are scrubbed from Terressamation JSON, n8n JSON, and template exports. Free-text template values and notes are exported as written, so keep literal secrets out of node definitions, URLs, and body templates.

### Placeholders and expressions

- `{fieldKey}` inserts the value of a custom field or a standard setting. In the URL, values are URL-encoded. In JSON headers, query, and body, an exact `"{fieldKey}"` keeps the value's type (number, boolean, object), and an embedded `{fieldKey}` is replaced as text.
- `{{ $json.name }}` and other expressions are resolved from the incoming item before placeholders are filled. They work in the URL, headers, query, and body.
- Unknown `{names}` are left as literal text, so normal JSON braces are safe.
- Example body for a `POST https://api.example.com/v1/tickets/{ticketId}` node with fields `title` and `priority`:

```json
{
  "title": "{title}",
  "priority": "{priority}",
  "note": "Created by {{ $json.requester }}"
}
```

- With **Result key** set to `data.tickets`, an API response like `{"data":{"tickets":[{...},{...}]}}` outputs two items instead of one wrapper item.

### Example: add a weather-alert API

1. Open **Custom API** and fill the form:
   - **Name**: `Alert API`
   - **ID**: `alert-api` (node type `custom.alert-api`)
   - **Method**: `GET`
   - **URL**: `https://api.example.com/alerts/{region}`
   - **Auth**: `header`, **Auth header**: `X-API-Key`
   - **Query**: `{"limit":"{limit}"}`
   - **Result key**: `data.alerts`
   - **Fields**: `region` (text, required), `limit` (number, default 5)
2. Save. Add the node from the palette, enter your API key in **API token** and a region such as `us-east`, then run the workflow. Each alert in `data.alerts` becomes one output item.

### Notes for custom nodes

- Definitions are saved in your workspace (`custom-nodes.json` in the server data folder, or this browser's local storage in the browser edition).
- A copy of the definition is embedded in each workflow node, so downloaded or exported workflows keep working when imported elsewhere. If you edit a definition later, nodes already added to workflows keep their old copy until you add a new node.
- In the browser edition, the request runs directly from the browser, so the API must allow cross-origin requests (CORS) and any token you enter is saved in this browser's local storage. Use test keys there.
- Custom nodes do not use saved Connections. Auth values come from the node's own settings. Custom API requests follow the outbound rules above: metadata addresses are always blocked, private and loopback targets need `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1`, redirects are re-checked, timeouts cover the response body, and responses are capped at 10 MB.

---

## Security best practices

- **Use least privilege.** Request only the scopes, permissions, and bases or repositories the workflow needs. Prefer Stripe restricted keys, GitHub fine-grained tokens, and read-only scopes where you can.
- **Start in test mode.** Use Stripe test keys, a development Meta app, or a test workspace before connecting production data.
- **Keep tokens short-lived.** Set expiry dates on personal access tokens and rotate keys on a schedule. Revoke tokens you no longer use.
- **Never put secrets in exports or screenshots.** Secret-named fields, sensitive header and query rows, webhook URLs, and sensitive URL values are scrubbed from exports, but free-text fields such as Code steps, notes, prompts, and arbitrary body text are exported as written. Check a downloaded workflow before sharing it, and prefer Connections or node auth fields over pasting keys into notes or templates.
- **Prefer the server edition for real credentials.** The server edition encrypts saved Connections and keeps data off shared browser profiles. The browser edition keeps everything in this browser's local storage; avoid production keys on shared computers.
- **Revoke on a leak.** If a token or webhook URL leaks, revoke or regenerate it at the provider first, then update your workflows. Deleting a workflow does not revoke keys at the provider.
- **Watch your logs.** Run history can contain API responses. Avoid storing full secrets in variable values or notes, and clear old runs if they contain sensitive data.

## More app integration setup

### Tavily Web Search

`app.tavily` · Base URL: `https://api.tavily.com`

**What it does.** Search the web and get short results that AI steps can read.

**Auth.** Auth: **Tavily API key** (sent as Bearer token). Create a free API key at tavily.com. The free plan includes 1,000 searches a month.

**Field notes.**

- **Search query** (`query`): What to search for. Use {{ $json.field }} to search for a value from the item.
- **Max results** (`maxResults`): Use 1 to 20.
- **Search depth** (`searchDepth`): Basic is faster and cheaper. Advanced reads more pages.
- **Include a short AI answer** (`includeAnswer`): Adds an answer field to each result when the plan allows it.

**Operations.** Search the web (POST /search).

### Slack Bot

`app.slack-bot` · Base URL: `https://slack.com/api`

**What it does.** Send Slack messages, list channels, and look up users with a Slack bot token.

**Auth.** Auth: **Slack bot token** (sent as Bearer token). Install a Slack app in your workspace and copy its Bot User OAuth Token from OAuth & Permissions. Add the chat:write, channels:read, and users:read.email scopes.

**Field notes.**

- **Channel ID** (`channel`): Channel ID or name the bot can post to. Use List channels to find it.

**Operations.** Send message (POST /chat.postMessage), List channels (GET /conversations.list), Find user by email (GET /users.lookupByEmail).

### Discord Bot

`app.discord-bot` · Base URL: `https://discord.com/api/v10`

**What it does.** List Discord servers and channels, read the bot user, and send channel messages.

**Auth.** Auth: **Authorization header value** in the `Authorization` header. Enter "Bot " (with the space) then your bot token from the Discord Developer Portal Bot page. Discord expects the word Bot before the token.

**Field notes.**

- **Server ID** (`guildId`): Right-click a server in Discord with Developer Mode on and choose Copy Server ID.
- **Channel ID** (`channelId`): Right-click a channel in Discord with Developer Mode on and choose Copy Channel ID.

**Operations.** Get bot user (GET /users/@me), List servers (GET /users/@me/guilds), List server channels (GET /guilds/{guildId}/channels), Send channel message (POST /channels/{channelId}/messages).

### Mattermost

`app.mattermost` · Base URL: `https://your-mattermost.example.com`

**What it does.** Post messages and list channels and users on your Mattermost team chat server.

**Auth.** Auth: **Mattermost access token** (sent as Bearer token). Use a personal access token from Profile → Security → Personal access tokens, or a bot access token. Base URL setting: **Mattermost URL**. Your Mattermost site URL, for example https://chat.example.com. Requests fail until you set it.

**Field notes.**

- **Channel ID** (`channelId`): Use List channels to find a channel ID.
- **Team ID** (`teamId`): The team ID from the Mattermost URL or Team Settings.

**Operations.** Create post (POST /api/v4/posts), List public channels (GET /api/v4/teams/{teamId}/channels), List users (GET /api/v4/users).

### Zulip

`app.zulip` · Base URL: `https://your-domain.zulipchat.com`

**What it does.** Send Zulip channel messages and list users and channels with a bot email and API key.

**Auth.** Auth: **Bot email** and **API key**. Use a bot email address and its API key from Personal settings → Bots → Manage bot, or a user email and API key from Account & privacy. Base URL setting: **Zulip site URL**. Your Zulip organization URL, for example https://acme.zulipchat.com. Requests fail until you set it.

**Operations.** Send channel message (POST /api/v1/messages), List users (GET /api/v1/users), List channels (GET /api/v1/streams).

### Rocket.Chat

`app.rocketchat` · Base URL: `https://your-rocketchat.example.com`

**What it does.** Post messages and list channels and users in a Rocket.Chat workspace.

**Auth.** Auth: **Rocket.Chat OAuth2 access token** (sent as Bearer token). Use an OAuth2 access token from a Rocket.Chat OAuth app (sent as Authorization: Bearer). Personal access tokens that send X-Auth-Token and X-User-Id headers are not supported by the one-token auth field yet; use the HTTP Request node for those. Base URL setting: **Rocket.Chat URL**. Your workspace URL, for example https://chat.example.com. Requests fail until you set it.

**Operations.** Post message (POST /api/v1/chat.postMessage), List channels (GET /api/v1/channels.list), List users (GET /api/v1/users.list).

### Basecamp

`app.basecamp` · Base URL: `https://3.basecampapi.com/{accountId}`

**What it does.** List Basecamp projects and to-do lists, and create to-dos in a project.

**Auth.** Auth: **Basecamp access token** (sent as Bearer token). Create a Launchpad OAuth app at launchpad.37signals.com/integrations, finish the OAuth flow, and paste the access token here.

**Field notes.**

- **Account ID** (`accountId`): The numeric account ID in your Basecamp URL, for example 1234567.
- **Project ID** (`projectId`): The project (bucket) ID from List projects or the project URL.
- **To-do list ID** (`todolistId`): Use List to-do lists to find the list ID.

**Operations.** List projects (GET /projects.json), List to-do lists (GET /buckets/{projectId}/todolists.json), Create to-do (POST /buckets/{projectId}/todolists/{todolistId}/todos.json).

### Wrike

`app.wrike` · Base URL: `https://www.wrike.com/api/v4`

**What it does.** List Wrike folders and tasks, and create a task inside a folder.

**Auth.** Auth: **Wrike permanent access token** (sent as Bearer token). Create a permanent access token in Wrike → Apps & Integrations → API, or use an OAuth2 access token. Base URL setting: **API URL**. Use https://www.wrike.com/api/v4, https://app-eu.wrike.com/api/v4, or https://app-us2.wrike.com/api/v4 for your region.

**Field notes.**

- **Folder ID** (`folderId`): Use List folders, or the folder ID from the Wrike URL.

**Operations.** List folders (GET /folders), List tasks (GET /tasks), Create task (POST /folders/{folderId}/tasks).

### Smartsheet

`app.smartsheet` · Base URL: `https://api.smartsheet.com/2.0`

**What it does.** List Smartsheet sheets and rows, and add a row with cells to a sheet.

**Auth.** Auth: **Smartsheet API token** (sent as Bearer token). Generate an API access token in Smartsheet → Personal Settings → API Access, then paste it here.

**Field notes.**

- **Sheet ID** (`sheetId`): The numeric sheet ID from List sheets or the sheet URL.
- **Cells (JSON array)** (`cells`): A JSON array of cell objects with columnId and value. Find column IDs in the sheet response.

**Operations.** List sheets (GET /sheets), List rows in a sheet (GET /sheets/{sheetId}), Add row (POST /sheets/{sheetId}/rows).

### Coda

`app.coda` · Base URL: `https://coda.io/apis/v1`

**What it does.** List docs, tables, and rows in Coda and insert a new row into a table.

**Auth.** Auth: **Coda API token** (sent as Bearer token). Create an API token in Coda under Account settings → API settings.

**Field notes.**

- **Cells (JSON array)** (`cells`): Each entry needs a column and a value, for example [{"column":"Name","value":"Ada"}].

**Operations.** List docs (GET /docs), List tables (GET /docs/{docId}/tables), List rows (GET /docs/{docId}/tables/{tableId}/rows), Insert row (POST /docs/{docId}/tables/{tableId}/rows).

### Todoist

`app.todoist` · Base URL: `https://api.todoist.com/api/v1`

**What it does.** List projects and tasks in Todoist, create a task, and close it when done.

**Auth.** Auth: **Todoist API token** (sent as Bearer token). Find your personal API token in Todoist under Settings → Integrations → Developer.

**Field notes.**

- **Project ID (optional)** (`projectId`): Leave blank to list tasks from every project.

**Operations.** List projects (GET /projects), List tasks (GET /tasks), Create task (POST /tasks), Close task (POST /tasks/{taskId}/close).

### Miro

`app.miro` · Base URL: `https://api.miro.com/v2`

**What it does.** List boards, read a board, create a board, and add a sticky note in Miro.

**Auth.** Auth: **Miro access token** (sent as Bearer token). Create an access token in Miro under Settings → Integrations → API tokens, or use an OAuth token.

**Operations.** List boards (GET /boards), Get board (GET /boards/{boardId}), Create board (POST /boards), Create sticky note (POST /boards/{boardId}/sticky_notes).

### Figma

`app.figma` · Base URL: `https://api.figma.com/v1`

**What it does.** Read Figma files, list comments on a file, and post a new comment.

**Auth.** Auth: **Figma personal access token** in the `X-Figma-Token` header. Create a personal access token in Figma under Settings → Security → Personal access tokens. Grant file content and comment scopes.

**Field notes.**

- **File key** (`fileKey`): The key in the file link: figma.com/file/<fileKey>/name.

**Operations.** Get file (GET /files/{fileKey}), List comments (GET /files/{fileKey}/comments), Post comment (POST /files/{fileKey}/comments).

### Cal.com

`app.cal-com` · Base URL: `https://api.cal.com/v2`

**What it does.** List event types and bookings, create a booking, and cancel a booking in Cal.com.

**Auth.** Auth: **Cal.com API key** (sent as Bearer token). Create an API key in Cal.com under Settings → Developer → API keys. Keys usually start with cal_.

**Operations.** List event types (GET /event-types), List bookings (GET /bookings), Create booking (POST /bookings), Cancel booking (POST /bookings/{bookingId}/cancel).

### Eventbrite

`app.eventbrite` · Base URL: `https://eventbriteapi.com/v3`

**What it does.** List events and attendees, read one event, and create a new Eventbrite event.

**Auth.** Auth: **Eventbrite private token** (sent as Bearer token). Create a private token in Eventbrite under Account settings → Developer → API keys.

**Operations.** List organization events (GET /organizations/{organizationId}/events/), Get event (GET /events/{eventId}/), List attendees (GET /events/{eventId}/attendees/), Create event (POST /organizations/{organizationId}/events/).

### Habitica

`app.habitica` · Base URL: `https://habitica.com/api/v3`

**What it does.** Manage Habitica tasks and scores. Add a saved HTTP header connection with x-api-user, x-api-key, and x-client headers.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Get user (GET /user), List tasks (GET /tasks/user), Create task (POST /tasks/user), Score task (POST /tasks/{taskId}/score/{direction}).

### Toggl

`app.toggl` · Base URL: `https://api.track.toggl.com/api/v9`

**What it does.** List workspaces and time entries, start a time entry, and stop a running timer in Toggl.

**Auth.** Auth: **API token** and **Password**. Use your Toggl API token as the username and the literal text api_token as the password. Find your token at track.toggl.com under Profile → API token.

**Operations.** List workspaces (GET /me/workspaces), List time entries (GET /me/time_entries), Create time entry (POST /workspaces/{workspaceId}/time_entries), Stop time entry (PATCH /workspaces/{workspaceId}/time_entries/{timeEntryId}/stop).

### SendGrid

`app.sendgrid` · Base URL: `https://api.sendgrid.com`

**What it does.** Send transactional email, list templates, and list sender identities with SendGrid.

**Auth.** Auth: **SendGrid API key** (sent as Bearer token). Create an API key in SendGrid Settings > API Keys with Mail Send and Template Read access.

**Operations.** Send email (POST /v3/mail/send), List templates (GET /v3/templates), List sender identities (GET /v3/senders).

### Mailgun

`app.mailgun` · Base URL: `https://api.mailgun.net/v3/your-domain`

**What it does.** Send email and read delivery events through the Mailgun REST API.

**Auth.** Auth: **Username** and **Mailgun API key**. The username is "api" and the password is your private Mailgun API key. Base URL setting: **Domain URL**. Use your sending domain, for example https://api.mailgun.net/v3/mg.example.com for the US region, or https://api.eu.mailgun.net/v3/mg.example.com for the EU region.

**Operations.** Send email (POST /messages), List delivery events (GET /events).

### Postmark

`app.postmark` · Base URL: `https://api.postmarkapp.com`

**What it does.** Send transactional email and read templates and outbound messages with Postmark.

**Auth.** Auth: **Postmark server token** in the `X-Postmark-Server-Token` header. Copy the Server API token from a server in your Postmark account.

**Operations.** Send email (POST /email), List templates (GET /templates), List outbound messages (GET /messages/outbound).

### Resend

`app.resend` · Base URL: `https://api.resend.com`

**What it does.** Send email and list domains and sent emails with Resend.

**Auth.** Auth: **Resend API key** (sent as Bearer token). Create an API key in Resend Dashboard > API Keys. Sending needs a verified domain or the onboarding sender.

**Operations.** Send email (POST /emails), List domains (GET /domains), List sent emails (GET /emails).

### Brevo

`app.brevo` · Base URL: `https://api.brevo.com`

**What it does.** Send transactional email and manage contacts with Brevo (formerly Sendinblue).

**Auth.** Auth: **Brevo API key** in the `api-key` header. Create an API key in Brevo SMTP & API > API Keys.

**Field notes.**

- **Attributes (JSON)** (`attributes`): Optional contact attributes, for example {"FIRSTNAME":"Ada"}.

**Operations.** Send email (POST /v3/smtp/email), List contacts (GET /v3/contacts), Create contact (POST /v3/contacts).

### Mailchimp

`app.mailchimp` · Base URL: `https://us1.api.mailchimp.com/3.0`

**What it does.** List audiences and campaigns and add subscribers with Mailchimp.

**Auth.** Auth: **Username** and **Mailchimp API key**. Mailchimp accepts any username, usually "anystring", with your API key as the password. Base URL setting: **API base URL**. Use your data center, for example https://us1.api.mailchimp.com/3.0. The data center is the part after the dash in your API key.

**Field notes.**

- **Audience ID** (`listId`): The list ID from List audiences or the audience URL in Mailchimp.

**Operations.** List audiences (GET /lists), Add audience member (POST /lists/{listId}/members), List campaigns (GET /campaigns).

### ConvertKit

`app.convertkit` · Base URL: `https://api.convertkit.com/v3`

**What it does.** List subscribers and forms and add subscribers with ConvertKit.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **ConvertKit API key** (`token`): Find your API key in ConvertKit Settings > Advanced. It is sent as the api_key query parameter.

**Operations.** List subscribers (GET /subscribers), Add subscriber (POST /subscribers), List forms (GET /forms).

### Klaviyo

`app.klaviyo` · Base URL: `https://a.klaviyo.com`

**What it does.** Read profiles and lists and create profiles with the Klaviyo API.

**Auth.** Auth: **Authorization value** in the `Authorization` header. Type Klaviyo-API-Key, one space, then your private API key. Requests use API revision 2024-10-15.

**Operations.** List profiles (GET /api/profiles), Create or update profile (POST /api/profiles), List lists (GET /api/lists).

### Customer.io

`app.customerio` · Base URL: `https://track.customer.io`

**What it does.** Identify customers, track events, and read profiles in Customer.io.

**Auth.** Auth: **Customer.io App API key** (sent as Bearer token). Create an App API key in Customer.io under Settings → Account Settings → API Credentials. Use the Track API region for your account.

**Field notes.**

- **Event data (JSON)** (`data`): Optional JSON object with event properties.

**Operations.** Create or update customer (PUT /api/v1/customers/{customerId}), Track event (POST /api/v1/customers/{customerId}/events), Get customer (GET /api/v1/customers/{customerId}).

### ActiveCampaign

`app.activecampaign` · Base URL: `https://your-account.api-us1.com`

**What it does.** Manage contacts and read tags in ActiveCampaign.

**Auth.** Auth: **ActiveCampaign API token** in the `Api-Token` header. Find the API token in ActiveCampaign under Settings → Developer. Base URL setting: **Account API URL**. Find your API URL in ActiveCampaign under Settings → Developer. It looks like https://youraccount.api-us1.com.

**Operations.** List contacts (GET /api/3/contacts), Create contact (POST /api/3/contacts), List tags (GET /api/3/tags).

### Buttondown

`app.buttondown` · Base URL: `https://api.buttondown.email/v1`

**What it does.** Read subscribers, add subscribers, and send newsletters with Buttondown.

**Auth.** Auth: **Buttondown authorization value** in the `Authorization` header. Find the key in Buttondown under Settings → Programming. Enter the whole header value, starting with 'Token ', for example Token abc123.

**Field notes.**

- **Status** (`status`): Subscriber status such as active, unsubscribed, or all. Leave blank for all.
- **Tags (JSON array)** (`tags`): Optional array of tag strings, for example ["newsletter"].

**Operations.** List subscribers (GET /subscribers), Add subscriber (POST /subscribers), Send email (POST /emails).

### MailerLite

`app.mailerlite` · Base URL: `https://connect.mailerlite.com/api`

**What it does.** List subscribers, add subscribers, and read groups in MailerLite.

**Auth.** Auth: **MailerLite API token** (sent as Bearer token). Create an API token in MailerLite under Integrations → API.

**Field notes.**

- **Status** (`status`): Subscriber status, for example active, unsubscribed, bounced, or junk.

**Operations.** List subscribers (GET /subscribers), Add subscriber (POST /subscribers), List groups (GET /groups).

### Mailjet

`app.mailjet` · Base URL: `https://api.mailjet.com`

**What it does.** Send transactional email and list contacts with Mailjet.

**Auth.** Auth: **API key** and **API secret**. Find the API key and secret in Mailjet under Account → API Key Management.

**Operations.** Send email (POST /v3.1/send), List contacts (GET /v3/REST/contact).

### SparkPost

`app.sparkpost` · Base URL: `https://api.sparkpost.com/api/v1`

**What it does.** Send email and list templates through the SparkPost API.

**Auth.** Auth: **SparkPost API key** in the `Authorization` header. Create an API key in SparkPost under Account → API Keys.

**Operations.** List templates (GET /templates), Send email (POST /transmissions).

### Elastic Email

`app.elasticemail` · Base URL: `https://api.elasticemail.com/v4`

**What it does.** Send email and list contacts with Elastic Email.

**Auth.** Auth: **Elastic Email API key** in the `X-ElasticEmail-ApiKey` header. Create an API key in Elastic Email under Settings → API Settings.

**Operations.** Send email (POST /emails), List contacts (GET /contacts).

### Loops

`app.loops` · Base URL: `https://app.loops.so/api/v1`

**What it does.** Create and find contacts and list mailing lists with Loops.

**Auth.** Auth: **Loops API key** (sent as Bearer token). Create an API key in Loops under Settings → API.

**Operations.** Create contact (POST /contacts/create), Find contact (GET /contacts/find), List mailing lists (GET /lists).

### Pipedrive

`app.pipedrive` · Base URL: `https://{companyDomain}.pipedrive.com/api/v2`

**What it does.** List and create deals, and list people in your Pipedrive CRM.

**Auth.** Auth: **Pipedrive API token** in the `x-api-token` header. Find your API token in Pipedrive under Company settings → Personal preferences → API.

**Field notes.**

- **Company domain** (`companyDomain`): The part before .pipedrive.com in your Pipedrive address, for example acme.
- **Max results** (`limit`): Use 1 to 500.

**Operations.** List deals (GET /deals), Create deal (POST /deals), List people (GET /persons).

### Zoho CRM

`app.zoho-crm` · Base URL: `https://www.zohoapis.com/crm/v2`

**What it does.** List and create leads and contacts in Zoho CRM.

**Auth.** Auth: **Zoho authorization value** in the `Authorization` header. Paste the full Authorization header value from your Zoho OAuth flow, for example Zoho-oauthtoken 1000.abc. Access tokens expire after about an hour. For accounts in the EU, India, or China, change the base URL in a saved HTTP connection or use an expression.

**Field notes.**

- **Max results** (`perPage`): Use 1 to 200.

**Operations.** List leads (GET /Leads), Create lead (POST /Leads), List contacts (GET /Contacts), Create contact (POST /Contacts).

### Salesflare

`app.salesflare` · Base URL: `https://api.salesflare.com`

**What it does.** List and create contacts, accounts, and opportunities in Salesflare.

**Auth.** Auth: **Salesflare API key** (sent as Bearer token). Create an API key in Salesflare under Settings → API keys. Send it as a Bearer token.

**Operations.** List contacts (GET /contacts), Create contact (POST /contacts), List opportunities (GET /opportunities), List accounts (GET /accounts).

### Attio

`app.attio` · Base URL: `https://api.attio.com/v2`

**What it does.** Query and create records for people, companies, or custom objects in Attio.

**Auth.** Auth: **Attio API key** (sent as Bearer token). Generate a workspace access token in Attio under Developers → New access token.

**Field notes.**

- **Object slug** (`object`): people, companies, deals, or a custom object slug.
- **Values (JSON)** (`values`): Attribute values for the new record, as a JSON object.

**Operations.** Query records (POST /objects/{object}/records/query), Create record (POST /objects/{object}/records), List people (POST /objects/people/records/query), List companies (POST /objects/companies/records/query).

### Copper

`app.copper` · Base URL: `https://api.copper.com/developer_api/v1`

**What it does.** Search and create people and companies in Copper CRM.

**Auth.** Auth: **Copper API key** in the `X-PW-AccessToken` header. Generate an API key in Copper under System settings → API Keys. Copper also requires X-PW-UserEmail (the token owner email). To send it, add a saved HTTP connection with an X-PW-UserEmail header, or test the token with email optional.

**Operations.** Search people (POST /people/search), Create person (POST /people), Search companies (POST /companies/search), Create company (POST /companies).

### Freshsales

`app.freshsales` · Base URL: `https://your-domain.myfreshworks.com/crm/sales/api`

**What it does.** Read and create contacts in Freshsales (Freshworks CRM).

**Auth.** Auth: **Freshsales authorization value** in the `Authorization` header. Paste the full Authorization header value: Token token=<your API key>. Find the key under Profile Settings → API Settings. Older accounts may use the classic freshsales.io base URL. Base URL setting: **Bundle URL**. Your Freshsales API base URL, for example https://acme.myfreshworks.com/crm/sales/api (classic: https://acme.freshsales.io/api).

**Field notes.**

- **View ID** (`viewId`): Freshsales lists contacts by saved view. Find view IDs with List contact views or in the CRM URL.

**Operations.** List contacts in view (GET /contacts/view/{viewId}), List contact views (GET /contacts/filters), Get contact (GET /contacts/{contactId}), Create contact (POST /contacts).

### Teamleader

`app.teamleader` · Base URL: `https://api.focus.teamleader.eu`

**What it does.** List contacts, companies, and deals in Teamleader Focus.

**Auth.** Auth: **Teamleader access token** (sent as Bearer token). Create an OAuth 2.0 token in the Teamleader Focus developer portal with contacts, companies, and deals scopes. Tokens expire after about an hour.

**Operations.** List contacts (POST /contacts.list), List companies (POST /companies.list), List deals (POST /deals.list).

### Capsule CRM

`app.capsule` · Base URL: `https://api.capsulecrm.com/api/v2`

**What it does.** List, search, and create parties and opportunities in Capsule CRM.

**Auth.** Auth: **Capsule API token** (sent as Bearer token). Create a personal API token in Capsule under My Preferences → API Authentication Tokens, or use an OAuth 2.0 access token.

**Field notes.**

- **Max results** (`perPage`): Use 1 to 100.
- **Organisation name** (`name`): Used when the party type is organisation.
- **First name** (`firstName`): Used when the party type is person.
- **Last name** (`lastName`): Used when the party type is person.

**Operations.** List parties (GET /parties), Search parties (GET /parties/search), Create party (POST /parties), List opportunities (GET /opportunities).

### Intercom

`app.intercom` · Base URL: `https://api.intercom.io`

**What it does.** List and create contacts, list conversations, and reply to customers in Intercom.

**Auth.** Auth: **Intercom access token** (sent as Bearer token). Create a private app or OAuth access token in the Intercom Developer Hub with contacts and conversations scopes.

**Field notes.**

- **Admin ID** (`adminId`): Teammate ID that authors the reply.

**Operations.** List contacts (GET /contacts), Create contact (POST /contacts), List conversations (GET /conversations), Reply to conversation (POST /conversations/{conversationId}/reply).

### Help Scout

`app.help-scout` · Base URL: `https://api.helpscout.net`

**What it does.** Read and create conversations and list customers in Help Scout inboxes.

**Auth.** Auth: **Help Scout OAuth token** (sent as Bearer token). Create an OAuth 2 app under Your Profile → My apps in Help Scout and exchange its client ID and secret for a bearer token valid for two days.

**Field notes.**

- **Mailbox ID** (`mailboxId`): Numeric ID of the Help Scout inbox.

**Operations.** List conversations (GET /v3/conversations), Create conversation (POST /v2/conversations), List customers (GET /v2/customers).

### Freshdesk

`app.freshdesk` · Base URL: `https://your-domain.freshdesk.com`

**What it does.** List and create support tickets and list contacts in Freshdesk.

**Auth.** Auth: **API key** and **Dummy password**. Use your personal Freshdesk API key as the username and any non-empty value such as X as the password. Base URL setting: **Freshdesk URL**. Your Freshdesk portal URL, for example https://acme.freshdesk.com. Use the address shown in your browser when you are signed in.

**Field notes.**

- **Priority** (`priority`): 1 Low, 2 Medium, 3 High, 4 Urgent.
- **Status** (`status`): 2 Open, 3 Pending, 4 Resolved, 5 Closed.

**Operations.** List tickets (GET /api/v2/tickets), Create ticket (POST /api/v2/tickets), List contacts (GET /api/v2/contacts).

### Gorgias

`app.gorgias` · Base URL: `https://yourdomain.gorgias.com`

**What it does.** List and create support tickets and list customers in Gorgias.

**Auth.** Auth: **Account email** and **API key**. Use the email address on your Gorgias account and an API key from Settings → REST API. Base URL setting: **Gorgias URL**. Your Gorgias helpdesk URL, for example https://acme.gorgias.com. You can copy the base API URL from Settings → REST API.

**Operations.** List tickets (GET /api/tickets), Create ticket (POST /api/tickets), List customers (GET /api/customers).

### Crisp

`app.crisp` · Base URL: `https://api.crisp.chat/v1`

**What it does.** List Crisp website conversations and send messages in a conversation.

**Auth.** Auth: **Token identifier** and **Token key**. Use a Website Token identifier and key from Crisp Settings → Workspace → Advanced configuration → REST API tokens.

**Field notes.**

- **Website ID** (`websiteId`): Find the website ID in the Crisp workspace settings for the website you want to reach.
- **Per page** (`perPage`): Use a value from 20 to 50.
- **Session ID** (`sessionId`): The conversation session identifier from List conversations.

**Operations.** List conversations (GET /website/{websiteId}/conversations/{page}), Send message (POST /website/{websiteId}/conversation/{sessionId}/message).

### Zoho Desk

`app.zoho-desk` · Base URL: `https://desk.zoho.com/api/v1`

**What it does.** List and create support tickets and list contacts in Zoho Desk.

**Auth.** Auth: **Zoho Desk OAuth token** (sent as Bearer token). Create an OAuth app or Self Client in the Zoho API Console with Desk.tickets.READ, Desk.tickets.CREATE, Desk.contacts.READ, and Desk.basic.READ scopes. Base URL setting: **API base URL**. Use your Zoho Desk data-centre URL when your account is outside the US, for example https://desk.zoho.eu/api/v1.

**Field notes.**

- **Organization ID** (`orgId`): Find your orgId in Zoho Desk Setup → Developer Space → API. The node sends it as the orgId query parameter; if your account requires the orgId header, add it in a saved connection.

**Operations.** List tickets (GET /tickets), Create ticket (POST /tickets), List contacts (GET /contacts).

### Front

`app.front` · Base URL: `https://api2.frontapp.com`

**What it does.** List Front conversations and contacts and send messages from a Front channel.

**Auth.** Auth: **Front API token** (sent as Bearer token). Create an API token in Front under Settings → Developers → API tokens, or use an OAuth access token.

**Field notes.**

- **Channel ID** (`channelId`): Sending channel ID or channel address alias.
- **Author ID** (`authorId`): Optional teammate ID to send on behalf of.

**Operations.** List conversations (GET /conversations), List contacts (GET /contacts), Send message (POST /channels/{channelId}/messages).

### Chatwoot

`app.chatwoot` · Base URL: `https://app.chatwoot.com`

**What it does.** List conversations and contacts, and send messages in Chatwoot inboxes.

**Auth.** Auth: **API access token** in the `api_access_token` header. Find your API access token in Chatwoot under Profile Settings. Base URL setting: **Chatwoot URL**. Use https://app.chatwoot.com for the cloud service, or your own Chatwoot server URL for a self-hosted install.

**Field notes.**

- **Account ID** (`accountId`): Numeric account ID from your Chatwoot URL or account settings.
- **Private note** (`private`): Turn on to save an internal note instead of replying to the customer.

**Operations.** List conversations (GET /api/v1/accounts/{accountId}/conversations), Send message (POST /api/v1/accounts/{accountId}/conversations/{conversationId}/messages), List contacts (GET /api/v1/accounts/{accountId}/contacts).

### PayPal

`app.paypal` · Base URL: `https://api-m.paypal.com`

**What it does.** List transactions, create orders, and capture approved payments with PayPal.

**Auth.** Auth: **PayPal access token** (sent as Bearer token). Get an OAuth 2.0 access token from your PayPal app (client credentials grant) and paste it here. Use a sandbox token with the sandbox base URL while testing.

**Field notes.**

- **Start date (ISO 8601)** (`startDate`): Must include seconds and a timezone. The range can be at most 31 days.
- **Amount** (`amount`): Decimal string, for example 10.00.

**Operations.** List transactions (GET /v1/reporting/transactions), Create order (POST /v2/checkout/orders), Capture order (POST /v2/checkout/orders/{orderId}/capture).

### Square

`app.square` · Base URL: `https://connect.squareup.com`

**What it does.** List and create payments and list customers through the Square API.

**Auth.** Auth: **Square access token** (sent as Bearer token). Create an access token in the Square Developer dashboard for your application. Use a sandbox token with https://connect.squareupsandbox.com to test.

**Field notes.**

- **Location ID** (`locationId`): Leave blank to use the default location.
- **Idempotency key** (`idempotencyKey`): Unique per payment. Reusing the same key retries safely.
- **Payment source ID** (`sourceId`): A card nonce from the Web Payments SDK, a card on file, or CASH / EXTERNAL for offline payments.
- **Amount (smallest currency unit)** (`amount`): For example 1000 = $10.00 in USD.

**Operations.** List payments (GET /v2/payments), Create payment (POST /v2/payments), List customers (GET /v2/customers).

### WooCommerce

`app.woocommerce` · Base URL: `https://your-store.example.com`

**What it does.** Read orders and create products in a WooCommerce store through the REST API.

**Auth.** Auth: **Consumer key** and **Consumer secret**. Create a read/write API key in WooCommerce: Settings → Advanced → REST API. The store must use HTTPS. Base URL setting: **Store URL**. Your WordPress site address, for example https://shop.example.com (no trailing slash). Leave blank to use the placeholder; requests fail until it is set.

**Operations.** List orders (GET /wp-json/wc/v3/orders), Get order (GET /wp-json/wc/v3/orders/{orderId}), Create product (POST /wp-json/wc/v3/products).

### BigCommerce

`app.bigcommerce` · Base URL: `https://api.bigcommerce.com/stores/{storeHash}/v3`

**What it does.** List orders and products, and create products in a BigCommerce store.

**Auth.** Auth: **BigCommerce API token** in the `X-Auth-Token` header. Create an API account in BigCommerce: Settings → Advanced settings → API accounts, then copy the OAuth access token.

**Field notes.**

- **Store hash** (`storeHash`): The short code in your store API path, for example abc123 in https://api.bigcommerce.com/stores/abc123/v3.

**Operations.** List orders (GET /orders), List products (GET /catalog/products), Create product (POST /catalog/products).

### Paddle

`app.paddle` · Base URL: `https://api.paddle.com`

**What it does.** List transactions, customers, and subscriptions with the Paddle billing API.

**Auth.** Auth: **Paddle API key** (sent as Bearer token). Create an API key in Paddle: Developer tools → Authentication → API keys. Use a sandbox key with https://sandbox-api.paddle.com to test.

**Operations.** List transactions (GET /transactions), List customers (GET /customers), List subscriptions (GET /subscriptions).

### Lemon Squeezy

`app.lemon-squeezy` · Base URL: `https://api.lemonsqueezy.com/v1`

**What it does.** List orders and subscriptions, and read one subscription, in Lemon Squeezy.

**Auth.** Auth: **Lemon Squeezy API key** (sent as Bearer token). Create an API key in Lemon Squeezy: Settings → API, then paste it here.

**Operations.** List orders (GET /orders), List subscriptions (GET /subscriptions), Get subscription (GET /subscriptions/{subscriptionId}).

### Gumroad

`app.gumroad` · Base URL: `https://api.gumroad.com/v2`

**What it does.** List sales and products, and read one sale, through the Gumroad API.

**Auth.** Auth: **Gumroad access token** (sent as Bearer token). Create a token in Gumroad: Settings → Advanced → Applications → Create application, then use the access token.

**Field notes.**

- **After date (YYYY-MM-DD)** (`after`): Only return sales after this date. Leave blank for no limit.
- **Before date (YYYY-MM-DD)** (`before`): Only return sales before this date. Leave blank for no limit.

**Operations.** List sales (GET /sales), Get sale (GET /sales/{saleId}), List products (GET /products).

### Razorpay

`app.razorpay` · Base URL: `https://api.razorpay.com/v1`

**What it does.** List payments and orders, and create payment links, through the Razorpay API.

**Auth.** Auth: **Key ID** and **Key secret**. Create API keys in the Razorpay dashboard: Account & Settings → API keys. Use test keys while you build.

**Field notes.**

- **Amount (paise)** (`amount`): For example 50000 = ₹500.00.

**Operations.** List payments (GET /payments), List orders (GET /orders), Create payment link (POST /payment_links).

### Mollie

`app.mollie` · Base URL: `https://api.mollie.com/v2`

**What it does.** Create and list payments and customers with the Mollie payments API.

**Auth.** Auth: **Mollie API key** (sent as Bearer token). Create an API key in the Mollie dashboard. Test keys start with test_; live keys start with live_.

**Field notes.**

- **Max payments** (`limit`): Use 1 to 250.
- **Currency** (`currency`): Three-letter ISO code, for example EUR or USD.
- **Amount** (`value`): Amount as a string with two decimals, for example 10.00.
- **Redirect URL** (`redirectUrl`): Optional. The customer returns to this page after paying.
- **Metadata (JSON)** (`metadata`): Optional JSON object stored on the payment.

**Operations.** List payments (GET /payments), Create payment (POST /payments), List customers (GET /customers), Create customer (POST /customers).

### CoinGecko

`app.coingecko` · Base URL: `https://api.coingecko.com/api/v3`

**What it does.** Read crypto prices and market data from CoinGecko. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Coin IDs** (`ids`): Comma-separated CoinGecko coin IDs.
- **Currencies** (`vsCurrencies`): Comma-separated currency codes, for example usd,eur.
- **Coins per page** (`perPage`): Use 1 to 250.

**Operations.** Simple price (GET /simple/price), List coin markets (GET /coins/markets), Get coin by ID (GET /coins/{id}).

### CoinMarketCap

`app.coinmarketcap` · Base URL: `https://pro-api.coinmarketcap.com/v1`

**What it does.** Get crypto quotes and market listings from the CoinMarketCap API.

**Auth.** Auth: **CoinMarketCap API key** in the `X-CMC_PRO_API_KEY` header. Create an API key in your CoinMarketCap developer portal.

**Field notes.**

- **Symbol** (`symbol`): One or more comma-separated symbols, for example BTC,ETH.
- **Max coins** (`limit`): Use 1 to 5000.

**Operations.** Latest quotes (GET /cryptocurrency/quotes/latest), Latest listings (GET /cryptocurrency/listings/latest).

### Binance Market Data

`app.binance` · Base URL: `https://api.binance.com`

**What it does.** Read public Binance prices, tickers, and candles. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Symbol** (`symbol`): Trading pair, for example BTCUSDT or ETHUSDT.
- **Candles** (`limit`): Use 1 to 1000.

**Operations.** Ticker price (GET /api/v3/ticker/price), 24 hour ticker (GET /api/v3/ticker/24hr), Candles (klines) (GET /api/v3/klines).

### Alpha Vantage

`app.alpha-vantage` · Base URL: `https://www.alphavantage.co`

**What it does.** Read stock quotes, daily series, and company facts from Alpha Vantage.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Alpha Vantage API key** (`token`): Get a free API key at alphavantage.co. Use demo to test with IBM data.
- **Output size** (`outputSize`): compact returns the latest 100 points; full returns up to 20 years.

**Operations.** Global quote (GET /query), Daily time series (GET /query), Company overview (GET /query).

### Finnhub

`app.finnhub` · Base URL: `https://finnhub.io/api/v1`

**What it does.** Get stock quotes, company profiles, and symbol search from Finnhub.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Finnhub API key** (`token`): Create a free API key in the Finnhub dashboard.

**Operations.** Stock quote (GET /quote), Company profile (GET /stock/profile2), Search symbols (GET /search).

### Frankfurter Rates

`app.frankfurter` · Base URL: `https://api.frankfurter.app`

**What it does.** Convert currencies and read exchange rates from Frankfurter. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **From currency** (`from`): Three-letter currency code. Leave blank for EUR.
- **To currencies** (`to`): Comma-separated codes, for example GBP,JPY.

**Operations.** Latest rates (GET /latest), Convert amount (GET /latest), List currencies (GET /currencies).

### Coinbase Rates

`app.coinbase` · Base URL: `https://api.coinbase.com/v2`

**What it does.** Read Coinbase exchange rates, currencies, and spot prices. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Pair** (`pair`): For example BTC-USD or ETH-USD.

**Operations.** Exchange rates (GET /exchange-rates), List currencies (GET /currencies), Spot price (GET /prices/{pair}/spot).

### Sentry

`app.sentry` · Base URL: `https://sentry.io`

**What it does.** Read Sentry issues, projects, and error events for your apps.

**Auth.** Auth: **Sentry auth token** (sent as Bearer token). Create an auth token in Sentry under Settings → Auth Tokens. Use an organization or project token with issue and project read access. Base URL setting: **Sentry URL**. Leave blank for https://sentry.io. For self-hosted Sentry, enter your base URL such as https://sentry.example.com.

**Field notes.**

- **Organization slug** (`orgSlug`): The organization slug from your Sentry URL, for example acme in sentry.io/organizations/acme/.
- **Project slug** (`projectSlug`): The project slug from your Sentry project settings.
- **Search query** (`query`): Sentry search syntax, for example is:unresolved or level:error.
- **Issue ID** (`issueId`): Numeric issue ID from List issues.

**Operations.** List issues (GET /api/0/projects/{orgSlug}/{projectSlug}/issues/), List projects (GET /api/0/organizations/{orgSlug}/projects/), List issue events (GET /api/0/issues/{issueId}/events/).

### PagerDuty

`app.pagerduty` · Base URL: `https://api.pagerduty.com`

**What it does.** List and create PagerDuty incidents and read your services.

**Auth.** Auth: **PagerDuty API key** in the `Authorization` header. Create an API key in PagerDuty under Integrations → API Access Keys. Enter it here as 'Token token=<key>' so the Authorization header is valid.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Service ID** (`serviceId`): Service ID from List services.

**Operations.** List incidents (GET /incidents), Create incident (POST /incidents), List services (GET /services).

### Opsgenie

`app.opsgenie` · Base URL: `https://api.opsgenie.com/v2`

**What it does.** List and create Opsgenie alerts and read one alert by ID.

**Auth.** Auth: **Opsgenie API key** in the `Authorization` header. Create an API integration key in Opsgenie. Enter it here as 'GenieKey <key>' so the Authorization header is valid. Base URL setting: **Opsgenie URL**. Leave blank for the US API (https://api.opsgenie.com/v2). For EU accounts enter https://api.eu.opsgenie.com/v2.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Search query** (`query`): Optional Opsgenie query, for example status:open.
- **Message** (`message`): Short alert summary, up to 130 characters.
- **Alias** (`alias`): Optional alias used to deduplicate alerts.

**Operations.** List alerts (GET /alerts), Create alert (POST /alerts), Get alert (GET /alerts/{identifier}).

### Vercel

`app.vercel` · Base URL: `https://api.vercel.com`

**What it does.** List Vercel deployments and projects, and read one deployment.

**Auth.** Auth: **Vercel access token** (sent as Bearer token). Create an access token in Vercel under Account Settings → Tokens.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Deployment ID** (`deploymentId`): The id or url from List deployments.

**Operations.** List deployments (GET /v6/deployments), List projects (GET /v9/projects), Get deployment (GET /v13/deployments/{deploymentId}).

### Netlify

`app.netlify` · Base URL: `https://api.netlify.com/api/v1`

**What it does.** List Netlify sites and deploys and start a new site build.

**Auth.** Auth: **Netlify personal access token** (sent as Bearer token). Create a personal access token in Netlify under User settings → Applications → Personal access tokens.

**Field notes.**

- **Site ID** (`siteId`): Site ID or API ID from List sites.

**Operations.** List sites (GET /sites), List site deploys (GET /sites/{siteId}/deploys), Start a build (POST /sites/{siteId}/builds).

### Cloudflare

`app.cloudflare` · Base URL: `https://api.cloudflare.com/client/v4`

**What it does.** List Cloudflare zones and DNS records and purge cached files.

**Auth.** Auth: **Cloudflare API token** (sent as Bearer token). Create an API token in Cloudflare under My Profile → API Tokens with Zone Read and Cache Purge permissions.

**Field notes.**

- **Zone name** (`name`): Optional domain filter, for example example.com.
- **Results per page** (`perPage`): Use 5 to 50.
- **Zone ID** (`zoneId`): Zone ID from List zones.
- **Record name** (`recordName`): Optional full record name, for example www.example.com.
- **Purge everything** (`purgeEverything`): Purges the whole zone cache when true.

**Operations.** List zones (GET /zones), List DNS records (GET /zones/{zoneId}/dns_records), Purge cache (POST /zones/{zoneId}/purge_cache).

### Render

`app.render` · Base URL: `https://api.render.com/v1`

**What it does.** List Render services and deploys and trigger a new deploy.

**Auth.** Auth: **Render API key** (sent as Bearer token). Create an API key in the Render Dashboard under Account Settings → API Keys.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Service ID** (`serviceId`): The service ID from List services, for example srv-….

**Operations.** List services (GET /services), List service deploys (GET /services/{serviceId}/deploys), Trigger deploy (POST /services/{serviceId}/deploys).

### DigitalOcean

`app.digitalocean` · Base URL: `https://api.digitalocean.com/v2`

**What it does.** List DigitalOcean droplets, App Platform apps, and domains.

**Auth.** Auth: **DigitalOcean API token** (sent as Bearer token). Create a personal access token in DigitalOcean under API → Tokens.

**Field notes.**

- **Results per page** (`perPage`): Use 1 to 200.
- **Tag name** (`tag`): Optional tag filter.

**Operations.** List droplets (GET /droplets), List apps (GET /apps), List domains (GET /domains).

### Bitbucket

`app.bitbucket` · Base URL: `https://api.bitbucket.org/2.0`

**What it does.** List repositories, pull requests, and issues in a Bitbucket workspace.

**Auth.** Auth: **Bitbucket username** and **App password**. Create an app password in Bitbucket personal settings with repository and issue read access.

**Field notes.**

- **Workspace** (`workspace`): Workspace slug or ID, for example acme.
- **Filter query** (`query`): Bitbucket query language, for example state="new".

**Operations.** List repositories (GET /repositories/{workspace}), List pull requests (GET /repositories/{workspace}/{repoSlug}/pullrequests), List issues (GET /repositories/{workspace}/{repoSlug}/issues).

### Docker Hub

`app.dockerhub` · Base URL: `https://hub.docker.com/v2`

**What it does.** List repositories and tags, and read repository details from Docker Hub.

**Auth.** Auth: **Docker Hub access token** (sent as Bearer token). Create a personal access token in Docker Hub account settings. Public repositories work with a token or a saved connection.

**Field notes.**

- **Namespace** (`namespace`): Docker Hub username or organization name.

**Operations.** List repositories (GET /namespaces/{namespace}/repositories), Get repository (GET /namespaces/{namespace}/repositories/{repository}), List tags (GET /namespaces/{namespace}/repositories/{repository}/tags).

### npm Registry

`app.npm` · Base URL: `https://registry.npmjs.org`

**What it does.** Search public npm packages and read package metadata and version details.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Package name** (`packageName`): Use the full name, for example react or @types/node. Slashes are URL-encoded automatically.
- **Version or tag** (`version`): A version number such as 19.0.0 or a dist-tag such as latest.

**Operations.** Search packages (GET /-/v1/search), Get package (GET /{packageName}), Get package version (GET /{packageName}/{version}).

### CircleCI

`app.circleci` · Base URL: `https://circleci.com/api/v2`

**What it does.** List project pipelines, read pipeline workflows, and trigger new CircleCI builds.

**Auth.** Auth: **CircleCI API token** in the `Circle-Token` header. Create a personal API token in CircleCI user settings. Project tokens are not supported by API v2.

**Field notes.**

- **Project slug** (`projectSlug`): VCS, organization, and repository, for example gh/acme/web. GitHub App projects use circleci as the VCS and project IDs.

**Operations.** List project pipelines (GET /project/{projectSlug}/pipeline), List pipeline workflows (GET /pipeline/{pipelineId}/workflow), Get workflow (GET /workflow/{workflowId}), Trigger pipeline (POST /project/{projectSlug}/pipeline).

### Buildkite

`app.buildkite` · Base URL: `https://api.buildkite.com/v2`

**What it does.** List Buildkite pipelines and builds, and create a new build for a pipeline.

**Auth.** Auth: **Buildkite API token** (sent as Bearer token). Create an API access token in Buildkite personal settings with read and build permissions.

**Field notes.**

- **Commit** (`commit`): Commit SHA or ref to build.

**Operations.** List pipelines (GET /organizations/{orgSlug}/pipelines), List builds (GET /organizations/{orgSlug}/pipelines/{pipelineSlug}/builds), Create build (POST /organizations/{orgSlug}/pipelines/{pipelineSlug}/builds).

### Grafana

`app.grafana` · Base URL: `https://your-domain.grafana.net`

**What it does.** Search dashboards, read dashboard details, and list data sources in Grafana.

**Auth.** Auth: **Grafana service account token** (sent as Bearer token). Create a service account token in Grafana administration with dashboard and data source read access. Base URL setting: **Grafana URL**. Your Grafana base URL, for example https://acme.grafana.net or https://grafana.example.com.

**Operations.** List dashboards (GET /api/search), Get dashboard (GET /api/dashboards/uid/{dashboardUid}), List data sources (GET /api/datasources).

### Datadog

`app.datadog` · Base URL: `https://api.datadoghq.com`

**What it does.** List Datadog monitors, query events, and list hosts with the Datadog API.

**Auth.** Auth: **Datadog API key** in the `DD-API-KEY` header. Datadog also needs an application key. Add DD-APPLICATION-KEY as a header in a saved HTTP connection and pick that connection here. Base URL setting: **Datadog API URL**. Use https://api.datadoghq.eu for the EU region.

**Field notes.**

- **Group states** (`groupStates`): Comma-separated states.
- **Start time** (`start`): Unix seconds or ISO time. Datadog requires start and end.
- **Filter** (`filter`): Optional text to filter host names.

**Operations.** List monitors (GET /api/v1/monitor), List events (GET /api/v1/events), List hosts (GET /api/v1/hosts).

### SonarCloud

`app.sonarcloud` · Base URL: `https://sonarcloud.io/api`

**What it does.** Search SonarCloud projects, read code measures and issues, and check the quality gate.

**Auth.** Auth: **SonarCloud token** (sent as Bearer token). Generate a personal access token in SonarCloud account security settings.

**Field notes.**

- **Metric keys** (`metricKeys`): Comma-separated metric keys.

**Operations.** Search projects and components (GET /components/search), Get component measures (GET /measures/component), Search issues (GET /issues/search), Get quality gate status (GET /qualitygates/project_status).

### Supabase

`app.supabase` · Base URL: `https://your-project.supabase.co`

**What it does.** Read, add, and delete rows in Supabase tables through the REST API.

**Auth.** Auth: **Supabase anon or service role key** in the `apikey` header. Find the anon or service_role key under Project Settings → API. The key is sent in the apikey header. For user-scoped access, also add an Authorization: Bearer header through a saved HTTP connection. Base URL setting: **Project URL**. Your Supabase project URL, for example https://acme.supabase.co. Find it under Project Settings → Data API. The request adds /rest/v1 after this address.

**Field notes.**

- **Table** (`table`): Table or view name in the public schema.
- **Columns** (`select`): Comma-separated columns, for example id,name,email. Use * for all columns.
- **Order by** (`order`): PostgREST order syntax, for example created_at.desc.
- **Row limit** (`limit`): Maximum rows to return. Use 1 to 1000.
- **Rows (JSON)** (`rows`): A JSON array of rows to add.
- **Row filter** (`id`): PostgREST filter for the id column. For example eq.42 finds the row with id 42. Use the filter format from the Supabase docs.

**Operations.** Select rows (GET /rest/v1/{table}), Insert rows (POST /rest/v1/{table}), Delete rows (DELETE /rest/v1/{table}).

### Firebase Firestore

`app.firestore` · Base URL: `https://firestore.googleapis.com/v1`

**What it does.** List, read, or query documents in a Google Cloud Firestore database.

**Auth.** Auth: **Google OAuth access token** (sent as Bearer token). Create an access token for a service account or OAuth flow with the Firebase/Firestore scope https://www.googleapis.com/auth/datastore. Tokens expire after about one hour.

**Field notes.**

- **Google Cloud project ID** (`projectId`): The project ID that owns the Firestore database. Leave the database ID as (default) unless you use a named database.
- **Collection** (`collection`): Top-level collection name.
- **Page size** (`pageSize`): Maximum documents to return per page (1 to 300).
- **Document ID** (`documentId`): The document ID inside the collection.
- **Max results** (`limit`): Maximum documents to return.

**Operations.** List documents (GET /projects/{projectId}/databases/(default)/documents/{collection}), Get document (GET /projects/{projectId}/databases/(default)/documents/{collection}/{documentId}), Run structured query (POST /projects/{projectId}/databases/(default)/documents:runQuery).

### Upstash Redis

`app.upstash-redis` · Base URL: `https://your-db.upstash.io`

**What it does.** Get, set, delete, and pipeline keys in an Upstash Redis database over REST.

**Auth.** Auth: **Upstash REST token** (sent as Bearer token). Copy the REST token from the database details page in the Upstash console. Base URL setting: **Database REST URL**. The REST URL from the Upstash console, for example https://us1-merry-cat-12345.upstash.io. Do not include a trailing slash.

**Field notes.**

- **Value** (`value`): A plain text value. Values are URL-encoded.
- **Commands (JSON)** (`commands`): A JSON array of Redis commands. Each command is an array with the command name first.

**Operations.** Get value (GET /get/{key}), Set value (POST /set/{key}/{value}), Delete key (POST /del/{key}), Run commands (pipeline) (POST /pipeline).

### Pinecone

`app.pinecone` · Base URL: `https://your-index.svc.region.pinecone.io`

**What it does.** Query, upsert, and fetch vectors in a Pinecone vector index.

**Auth.** Auth: **Pinecone API key** in the `Api-Key` header. Create an API key under API Keys in the Pinecone console. Base URL setting: **Index host URL**. The index host from the Pinecone console, for example https://acme-index-abc123.svc.us-east1-gcp.pinecone.io. Use the index host, not the control plane API.

**Field notes.**

- **Query vector (JSON)** (`vector`): A JSON array of numbers for the query embedding.
- **Top matches** (`topK`): How many nearest matches to return.
- **Namespace** (`namespace`): Optional namespace to search inside. Leave blank for the default namespace.
- **Vectors (JSON)** (`vectors`): A JSON array of vectors. Each vector needs an id and a values array.
- **Vector IDs** (`ids`): Comma-separated vector IDs to fetch.

**Operations.** Query vectors (POST /query), Upsert vectors (POST /vectors/upsert), Fetch vectors (GET /vectors/fetch).

### Qdrant

`app.qdrant` · Base URL: `http://localhost:6333`

**What it does.** List collections, upsert points, and search vectors in a Qdrant cluster.

**Auth.** Auth: **Qdrant API key** in the `api-key` header. Create an API key in the Qdrant Cloud console. Local instances without auth can add a dummy key. Base URL setting: **Qdrant URL**. Your Qdrant cluster URL, for example https://xyz.cloud.qdrant.io:6333 or http://localhost:6333. Leave blank to use http://localhost:6333.

**Field notes.**

- **Points (JSON)** (`points`): A JSON array of points. Each point needs an id and a vector array.
- **Query vector (JSON)** (`vector`): A JSON array of numbers for the query embedding.
- **Matches to return** (`limit`): How many nearest points to return.

**Operations.** List collections (GET /collections), Upsert points (PUT /collections/{collectionName}/points), Search points (POST /collections/{collectionName}/points/query).

### Weaviate

`app.weaviate` · Base URL: `http://localhost:8080/v1`

**What it does.** Inspect collections and create, read, or delete objects in Weaviate.

**Auth.** Auth: **Weaviate API key** (sent as Bearer token). Use the API key from Weaviate Cloud, or any saved HTTP connection with an Authorization header for secured clusters. Base URL setting: **Weaviate URL (with /v1)**. Your Weaviate instance URL including /v1, for example https://xyz.weaviate.cloud/v1. For a local instance with no auth, leave this default and add any placeholder token.

**Field notes.**

- **Properties (JSON)** (`properties`): A JSON object with the property values for the new object.

**Operations.** List collections (GET /schema), Create object (POST /objects), Get object (GET /objects/{className}/{id}), Delete object (DELETE /objects/{className}/{id}).

### Convex

`app.convex` · Base URL: `https://your-deployment.convex.cloud`

**What it does.** Call Convex queries, mutations, and actions on your backend deployment.

**Auth.** Auth: **Convex Authorization value** in the `Authorization` header. Paste "Convex <deploy-key>" with a deploy key from Settings → URL & Deploy Key, or "Bearer <token>" with a user token from your auth provider. Base URL setting: **Deployment URL**. Your development or production deployment URL from the Convex dashboard, for example https://acoustic-panther-728.convex.cloud. Do not include /api.

**Field notes.**

- **Function path** (`path`): The Convex function path, for example messages:list.
- **Arguments (JSON)** (`args`): A JSON object with the function arguments.

**Operations.** Run query (POST /api/query), Run mutation (POST /api/mutation), Run action (POST /api/action).

### Typesense

`app.typesense` · Base URL: `http://localhost:8108`

**What it does.** Search, list, index, and delete documents in a Typesense collection.

**Auth.** Auth: **Typesense API key** in the `X-TYPESENSE-API-KEY` header. Use the admin API key or a search-only key from the Typesense cluster. Base URL setting: **Typesense URL**. Your Typesense node URL, for example http://localhost:8108 or https://xyz.a1.typesense.net. Leave blank to use http://localhost:8108.

**Field notes.**

- **Search text** (`q`): Text to search for. Use * to match everything.
- **Search fields** (`queryBy`): Comma-separated string fields to search.
- **Filter** (`filterBy`): Optional Typesense filter, for example num_employees:>100.
- **Results per page** (`perPage`): How many documents to return.
- **Document (JSON)** (`document`): A JSON object with the document fields. The document needs the id field if your schema sets one.

**Operations.** Search documents (GET /collections/{collectionName}/documents/search), List collections (GET /collections), Upsert document (POST /collections/{collectionName}/documents), Delete document (DELETE /collections/{collectionName}/documents/{documentId}).

### Meilisearch

`app.meilisearch` · Base URL: `http://localhost:7700`

**What it does.** Search, list, add, and delete documents in Meilisearch indexes.

**Auth.** Auth: **Meilisearch API key** (sent as Bearer token). Use the master key or a search or write API key from Meilisearch. Base URL setting: **Server URL**. Your Meilisearch URL, for example https://search.example.com. Leave blank for http://localhost:7700.

**Field notes.**

- **Limit** (`limit`): Use 1 to 1000.

**Operations.** List indexes (GET /indexes), Search an index (GET /indexes/{indexUid}/search), Add documents (POST /indexes/{indexUid}/documents), Delete document (DELETE /indexes/{indexUid}/documents/{documentId}).

### ClickHouse

`app.clickhouse` · Base URL: `http://localhost:8123`

**What it does.** Run SQL queries and commands on a ClickHouse HTTP endpoint.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings. Base URL setting: **Server URL**. Your ClickHouse HTTP URL, for example https://abc.clickhouse.cloud:8443. Leave blank for http://localhost:8123.

**Field notes.**

- **Password** (`password`): Optional. The password is sent as a query parameter for the HTTP API. Prefer connections with a saved header on shared servers.

**Operations.** Run SELECT query (GET /), List tables (GET /), Run SQL command (POST /).

### Directus

`app.directus` · Base URL: `http://localhost:8055`

**What it does.** Read and write items in Directus collections through the REST API.

**Auth.** Auth: **Directus static token** (sent as Bearer token). Create a static token for a Directus user or role with access to the collection. Base URL setting: **Directus URL**. Your Directus server URL, for example https://cms.example.com. Leave blank for http://localhost:8055.

**Operations.** List items (GET /items/{collection}), Get item (GET /items/{collection}/{itemId}), Create item (POST /items/{collection}), Update item (PATCH /items/{collection}/{itemId}), Delete item (DELETE /items/{collection}/{itemId}).

### Elasticsearch

`app.elasticsearch` · Base URL: `http://localhost:9200`

**What it does.** Search, index, and fetch documents on an Elasticsearch cluster.

**Auth.** Auth: **Username** and **Password**. Use your Elasticsearch username and password, or the API key as the password. Base URL setting: **Elasticsearch URL**. Your Elasticsearch or Elastic Cloud URL, for example https://abc.es.us-east-1.aws.found.io:9243. Leave blank for http://localhost:9200.

**Operations.** Search an index (POST /{index}/_search), Get document (GET /{index}/_doc/{docId}), Index document (POST /{index}/_doc), Cluster health (GET /_cluster/health).

### Baserow

`app.baserow` · Base URL: `https://api.baserow.io`

**What it does.** List, create, and delete rows in a Baserow database table.

**Auth.** Auth: **Baserow token header** in the `Authorization` header. Baserow database tokens use the header value "Token YOUR_TOKEN". Paste the whole value, including Token. Base URL setting: **Baserow URL**. Use https://api.baserow.io for Baserow Cloud, or your own server URL. Leave blank for https://api.baserow.io.

**Operations.** List rows (GET /api/database/rows/table/{tableId}/), Create row (POST /api/database/rows/table/{tableId}/), List fields (GET /api/database/fields/table/{tableId}/), Delete row (DELETE /api/database/rows/table/{tableId}/{rowId}/).

### NocoDB

`app.nocodb` · Base URL: `https://app.nocodb.com`

**What it does.** List, create, update, and delete records in NocoDB tables.

**Auth.** Auth: **NocoDB API token** in the `xc-token` header. Create an API token in NocoDB account settings. The v2 REST API is used here. Base URL setting: **NocoDB URL**. Use https://app.nocodb.com for NocoDB Cloud, or your self-hosted URL. Leave blank for https://app.nocodb.com.

**Operations.** List records (GET /api/v2/tables/{tableId}/records), Create record (POST /api/v2/tables/{tableId}/records), Update record (PATCH /api/v2/tables/{tableId}/records), Delete record (DELETE /api/v2/tables/{tableId}/records).

### CouchDB

`app.couchdb` · Base URL: `http://localhost:5984`

**What it does.** List databases, read documents, and save documents in CouchDB.

**Auth.** Auth: **Username** and **Password**. Use a CouchDB admin or database user and password. Base URL setting: **CouchDB URL**. Your CouchDB URL, for example https://db.example.com. Leave blank for http://localhost:5984.

**Field notes.**

- **Document (JSON)** (`document`): To update an existing document, include its _rev value.

**Operations.** List databases (GET /_all_dbs), List documents (GET /{db}/_all_docs), Get document (GET /{db}/{docId}), Save document (PUT /{db}/{docId}).

### Google BigQuery

`app.bigquery` · Base URL: `https://bigquery.googleapis.com/bigquery/v2`

**What it does.** Run SQL queries and list datasets or tables in Google BigQuery.

**Auth.** Auth: **Google OAuth access token** (sent as Bearer token). Use a Google OAuth 2.0 access token with the BigQuery scope.

**Field notes.**

- **Project ID** (`projectId`): Your Google Cloud project ID.

**Operations.** Run SQL query (POST /projects/{projectId}/queries), List datasets (GET /projects/{projectId}/datasets), List tables (GET /projects/{projectId}/datasets/{datasetId}/tables), Get table (GET /projects/{projectId}/datasets/{datasetId}/tables/{tableId}), Insert rows (POST /projects/{projectId}/datasets/{datasetId}/tables/{tableId}/insertAll).

### Bluesky

`app.bluesky` · Base URL: `https://bsky.social`

**What it does.** Read profiles and timelines, and publish posts on Bluesky.

**Auth.** Auth: **Bluesky access token** (sent as Bearer token). Create an app password in Bluesky settings and exchange it for an access token with com.atproto.server.createSession, or paste a session access JWT here.

**Field notes.**

- **Posts to return** (`limit`): Use 1 to 100.
- **Post text** (`text`): Keep it within the Bluesky character limit.

**Operations.** Get profile (GET /xrpc/app.bsky.actor.getProfile), Get home timeline (GET /xrpc/app.bsky.feed.getTimeline), Create post (POST /xrpc/com.atproto.repo.createRecord).

### Mastodon

`app.mastodon` · Base URL: `https://mastodon.social`

**What it does.** Post statuses, read your home timeline, and search Mastodon.

**Auth.** Auth: **Mastodon access token** (sent as Bearer token). Create an application in Preferences → Development on your Mastodon instance and use its access token. Base URL setting: **Instance URL**. Your Mastodon server URL, for example https://mastodon.social. Leave blank to use mastodon.social.

**Field notes.**

- **Posts to return** (`limit`): Use 1 to 40.

**Operations.** Create status (POST /api/v1/statuses), Get home timeline (GET /api/v1/timelines/home), Search (GET /api/v2/search).

### Reddit

`app.reddit` · Base URL: `https://oauth.reddit.com`

**What it does.** Read posts from subreddits and search Reddit with an OAuth token.

**Auth.** Auth: **Reddit OAuth access token** (sent as Bearer token). Create a Reddit app at reddit.com/prefs/apps and get an OAuth access token with the read scope through the authorization code flow.

**Field notes.**

- **Subreddit** (`subreddit`): Name without r/.
- **Posts to return** (`limit`): Use 1 to 100.

**Operations.** List hot posts (GET /r/{subreddit}/hot), List new posts (GET /r/{subreddit}/new), Search subreddit (GET /r/{subreddit}/search).

### X (Twitter)

`app.x-twitter` · Base URL: `https://api.twitter.com/2`

**What it does.** Look up users, search recent posts, and publish posts on X.

**Auth.** Auth: **X API token** (sent as Bearer token). Create an app in the X developer portal. Read operations accept an app-only bearer token; posting needs a user-context OAuth 2.0 token.

**Field notes.**

- **Username** (`username`): Handle without the @ sign.
- **Max results** (`maxResults`): Use 10 to 100.

**Operations.** Look up user by username (GET /users/by/username/{username}), Search recent posts (GET /tweets/search/recent), Post tweet (POST /tweets).

### YouTube

`app.youtube` · Base URL: `https://www.googleapis.com/youtube/v3`

**What it does.** Search videos, read video details, and look up channels on YouTube.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **YouTube API key** (`token`): Create an API key in Google Cloud Console and enable the YouTube Data API v3. The key is sent as the key query parameter.
- **Max results** (`maxResults`): Use 1 to 50.
- **Video ID** (`videoId`): Comma-separated video IDs are allowed.
- **Channel handle** (`handle`): Include the @ sign.

**Operations.** Search videos (GET /search), Get video details (GET /videos), Get channel details (GET /channels).

### Twitch

`app.twitch` · Base URL: `https://api.twitch.tv/helix`

**What it does.** Read live streams, user profiles, and top games from Twitch.

**Auth.** Auth: **Client ID** in the `Client-Id` header. Twitch also needs an Authorization: Bearer <app access token> header. Save both headers in a Connections HTTP header connection and pick it here, or put the Authorization header in that connection.

**Field notes.**

- **Streamer login** (`userLogin`): Channel login, for example twitch. Leave blank for top streams.
- **Streams to return** (`first`): Use 1 to 100.
- **User logins** (`logins`): One or more comma-separated logins.

**Operations.** List live streams (GET /streams), Get users (GET /users), List top games (GET /games/top).

### Spotify

`app.spotify` · Base URL: `https://api.spotify.com/v1`

**What it does.** Search Spotify, read playlists, and list recently played tracks.

**Auth.** Auth: **Spotify access token** (sent as Bearer token). Create an app in the Spotify Developer Dashboard and get a user access token with the needed scopes through the authorization code flow.

**Field notes.**

- **Results per type** (`limit`): Use 1 to 50.

**Operations.** Search Spotify (GET /search), Get playlist (GET /playlists/{playlistId}), List recently played (GET /me/player/recently-played).

### DEV Community

`app.devto` · Base URL: `https://dev.to/api`

**What it does.** Read and publish DEV Community articles with your API key.

**Auth.** Auth: **DEV API key** in the `api-key` header. Create an API key in dev.to Settings → Extensions → DEV Community API Keys.

**Field notes.**

- **Tag** (`tag`): For example webdev or automation.
- **Author username** (`username`): Leave blank for all authors.
- **Articles to return** (`perPage`): Use 1 to 1000.

**Operations.** List articles (GET /articles), List my articles (GET /articles/me), Create article (POST /articles).

### TMDB

`app.tmdb` · Base URL: `https://api.themoviedb.org/3`

**What it does.** Search movies, read film details, and list weekly trends from The Movie Database.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **TMDB API key** (`token`): Create a free key at themoviedb.org under Settings → API. It is sent as the api_key query parameter on v3 requests.
- **Page** (`page`): Page of results to return.

**Operations.** Search movies (GET /search/movie), Get movie (GET /movie/{movieId}), Trending this week (GET /trending/all/week).

### OMDb

`app.omdb` · Base URL: `https://www.omdbapi.com`

**What it does.** Look up movie and series details by title or IMDb ID from the OMDb API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **OMDb API key** (`token`): Get a free key at omdbapi.com/apikey.aspx. It is sent as the apikey query parameter.
- **Type** (`type`): Leave blank to search every title type.
- **Page** (`page`): Page of results to return.

**Operations.** Search titles (GET /), Get by IMDb ID (GET /).

### Open Library

`app.open-library` · Base URL: `https://openlibrary.org`

**What it does.** Search books and read work and author details from the free Open Library API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Results to return** (`limit`): Use 1 to 100.

**Operations.** Search books (GET /search.json), Get work (GET /works/{workId}.json), Get author (GET /authors/{authorId}.json).

### Wikipedia

`app.wikipedia` · Base URL: `https://{language}.wikipedia.org`

**What it does.** Read page summaries, search articles, and pull plain-text extracts from Wikipedia.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Language code** (`language`): Two-letter Wikipedia language code, for example en, es, fr, or de.
- **Results to return** (`limit`): Use 1 to 50.

**Operations.** Page summary (GET /api/rest_v1/page/summary/{title}), Search articles (GET /w/api.php), Get page extract (GET /w/api.php).

### Stack Exchange

`app.stackexchange` · Base URL: `https://api.stackexchange.com/2.3`

**What it does.** Search Stack Overflow and other Stack Exchange sites for questions and answers.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Site** (`site`): Stack Exchange site slug, for example stackoverflow, serverfault, superuser, or askubuntu.
- **Page size** (`pageSize`): Use 1 to 100.
- **Sort by** (`sort`): Relevance applies to search; other sites and endpoints accept activity, creation, or votes.
- **Tagged with** (`tagged`): Optional. Semicolon-separated tags.

**Operations.** Search questions (GET /search/advanced), List questions (GET /questions), List answers (GET /answers).

### Google Books

`app.google-books` · Base URL: `https://www.googleapis.com/books/v1`

**What it does.** Search the Google Books catalog and read volume details such as authors and ISBNs.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Google Books API key** (`token`): Optional API key from Google Cloud Console. It is sent as the key query parameter to raise rate limits.
- **Max results** (`maxResults`): Use 1 to 40.

**Operations.** Search books (GET /volumes), Get volume (GET /volumes/{volumeId}).

### NewsAPI

`app.newsapi` · Base URL: `https://newsapi.org/v2`

**What it does.** Search news articles and pull top headlines by category and country from NewsAPI.

**Auth.** Auth: **NewsAPI key** in the `X-Api-Key` header. Create a free key at newsapi.org. It is sent in the X-Api-Key header.

**Field notes.**

- **Category** (`category`): Pick one category, or leave blank when you use a search query or country.
- **Country code** (`country`): Two-letter country code such as us, gb, or de.
- **Page size** (`pageSize`): Use 1 to 100.

**Operations.** Top headlines (GET /top-headlines), Search all articles (GET /everything), List sources (GET /top-headlines/sources).

### OpenWeatherMap

`app.openweathermap` · Base URL: `https://api.openweathermap.org/data/2.5`

**What it does.** Get current weather and multi-hour forecasts for any city or coordinate pair.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **OpenWeatherMap API key** (`token`): Create a free key at openweathermap.org. It is sent as the appid query parameter.
- **Units** (`units`): Metric uses Celsius, imperial uses Fahrenheit, standard uses Kelvin.
- **City** (`city`): City name, optionally with a country code.
- **Three-hour steps** (`count`): Use 1 to 40 steps. Each step covers three hours.

**Operations.** Current weather (GET /weather), Five-day forecast (GET /forecast), Current weather by coordinates (GET /weather).

### OpenAI API

`app.openai-api` · Base URL: `https://api.openai.com/v1`

**What it does.** Send chat prompts, list models, and create embeddings with your own OpenAI API key.

**Auth.** Auth: **OpenAI API key** (sent as Bearer token). Create a key at platform.openai.com/api-keys. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Messages (JSON)** (`messages`): A JSON array of chat messages with role and content.
- **Input text** (`input`): Text to turn into an embedding vector.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Create embedding (POST /embeddings).

### Anthropic Claude

`app.anthropic` · Base URL: `https://api.anthropic.com/v1`

**What it does.** Send messages to Claude models with your Anthropic API key and list available models.

**Auth.** Auth: **Anthropic API key** in the `x-api-key` header. Create a key in the Claude Console. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **System prompt** (`system`): Optional role and rules sent before the messages.
- **Messages (JSON)** (`messages`): A JSON array of user and assistant messages.

**Operations.** Create message (POST /messages), List models (GET /models).

### Google Gemini

`app.gemini` · Base URL: `https://generativelanguage.googleapis.com/v1beta`

**What it does.** Generate text and embeddings with Gemini models using a Google AI Studio API key.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Gemini API key** (`token`): Create a key in Google AI Studio. Sent as the key query parameter and kept in the workflow config; exports strip secrets.

**Operations.** Generate content (POST /models/{model}:generateContent), List models (GET /models), Embed content (POST /models/{model}:embedContent).

### Mistral AI

`app.mistral` · Base URL: `https://api.mistral.ai/v1`

**What it does.** Run chat completions, text embeddings, and model listings with Mistral AI.

**Auth.** Auth: **Mistral API key** (sent as Bearer token). Create a key in the Mistral console. Stored in the workflow config; exports strip secrets.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Create embedding (POST /embeddings).

### Cohere

`app.cohere` · Base URL: `https://api.cohere.com`

**What it does.** Generate chat replies and text embeddings with Cohere models using your own API key.

**Auth.** Auth: **Cohere API key** (sent as Bearer token). Create a key in the Cohere dashboard. Stored in the workflow config; exports strip secrets.

**Operations.** Chat (POST /v2/chat), Embed text (POST /v2/embed), List models (GET /v1/models).

### Groq

`app.groq` · Base URL: `https://api.groq.com/openai/v1`

**What it does.** Run fast chat completions and list models on Groq with an OpenAI-compatible API.

**Auth.** Auth: **Groq API key** (sent as Bearer token). Create a key in the Groq console. Stored in the workflow config; exports strip secrets.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models).

### Perplexity

`app.perplexity` · Base URL: `https://api.perplexity.ai`

**What it does.** Ask Perplexity models questions and get answers with web-grounded sources.

**Auth.** Auth: **Perplexity API key** (sent as Bearer token). Create a key in the Perplexity API portal. Stored in the workflow config; exports strip secrets.

**Operations.** Chat completion (POST /chat/completions), List models (GET /orchestrator/v1/models).

### OpenRouter

`app.openrouter` · Base URL: `https://openrouter.ai/api/v1`

**What it does.** Call many AI models through one OpenRouter API key and check key usage.

**Auth.** Auth: **OpenRouter API key** (sent as Bearer token). Create a key at openrouter.ai/keys. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Model** (`model`): Use a model id from openrouter.ai/models, such as openrouter/free.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Check API key (GET /key).

### Replicate

`app.replicate` · Base URL: `https://api.replicate.com/v1`

**What it does.** Run image, video, audio, and text models hosted on Replicate.

**Auth.** Auth: **Replicate API token** (sent as Bearer token). Create a token at replicate.com/account/api-tokens.

**Field notes.**

- **Model version** (`version`): Version ID from the model page, or owner/name if the model accepts it.
- **Input (JSON)** (`input`): Model inputs as a JSON object. Each model has its own input fields.

**Operations.** Create prediction (POST /predictions), Get prediction (GET /predictions/{predictionId}), List models (GET /models).

### Hugging Face Hub

`app.huggingface` · Base URL: `https://huggingface.co`

**What it does.** Search models, datasets, and demos on the Hugging Face Hub. No key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Search models (GET /api/models), Search datasets (GET /api/datasets), Search Spaces demos (GET /api/spaces).

### ElevenLabs

`app.elevenlabs` · Base URL: `https://api.elevenlabs.io/v1`

**What it does.** List voices and turn text into speech with ElevenLabs.

**Auth.** Auth: **ElevenLabs API key** in the `xi-api-key` header. Create an API key in your ElevenLabs profile settings.

**Field notes.**

- **Voice ID** (`voiceId`): Pick a voice ID from List voices. The default is the Rachel voice.
- **Text to speak** (`text`): Use {{ $json.field }} to speak values from earlier steps.
- **Model ID** (`modelId`): Model used for speech generation, for example eleven_multilingual_v2 or eleven_turbo_v2_5.

**Operations.** List voices (GET /voices), List models (GET /models), Text to speech (audio) (POST /text-to-speech/{voiceId}).

### Deepgram

`app.deepgram` · Base URL: `https://api.deepgram.com/v1`

**What it does.** Transcribe audio and read Deepgram projects and balances.

**Auth.** Auth: **Deepgram API key** (sent as Bearer token). Create an API key in the Deepgram console under API Keys.

**Field notes.**

- **Audio URL** (`url`): A public link to an audio file Deepgram can download.
- **Model** (`model`): Deepgram speech model name, for example nova-2 or nova-3.

**Operations.** List projects (GET /projects), List balances (GET /projects/{projectId}/balances), Transcribe audio URL (POST /listen).

### DeepL

`app.deepl` · Base URL: `https://api-free.deepl.com/v2`

**What it does.** Translate text and check DeepL usage and supported languages.

**Auth.** Auth: **DeepL API key** in the `DeepL-Auth-Key` header. Find your authentication key in your DeepL account. Free keys end with :fx. Base URL setting: **API URL**. Free keys use https://api-free.deepl.com/v2. DeepL API Pro keys use https://api.deepl.com/v2.

**Field notes.**

- **Target language** (`targetLang`): Language code such as EN, ES, DE, FR, or JA. See List languages for codes.
- **Source language (optional)** (`sourceLang`): Leave blank to let DeepL detect the source language.

**Operations.** Translate text (POST /translate), List languages (GET /languages), Get usage (GET /usage).

### Together AI

`app.together` · Base URL: `https://api.together.xyz/v1`

**What it does.** Run chat and embedding models with the Together AI API.

**Auth.** Auth: **Together AI API key** (sent as Bearer token). Create an API key in your Together AI account settings.

**Field notes.**

- **Model** (`model`): Use a chat model from the Together AI model list.
- **Embedding model** (`embeddingModel`): Use an embedding model from the Together AI model list.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Create embeddings (POST /embeddings).

### Fireworks AI

`app.fireworks` · Base URL: `https://api.fireworks.ai/inference/v1`

**What it does.** Run fast chat models and list models on Fireworks AI.

**Auth.** Auth: **Fireworks API key** (sent as Bearer token). Create an API key at fireworks.ai/account/settings/api-keys.

**Field notes.**

- **Model** (`model`): Model path from the Fireworks model library, for example accounts/fireworks/models/…

**Operations.** Chat completion (POST /chat/completions), List models (GET /models).

### DeepInfra

`app.deepinfra` · Base URL: `https://api.deepinfra.com/v1/openai`

**What it does.** Run chat models and list models with the DeepInfra API.

**Auth.** Auth: **DeepInfra API token** (sent as Bearer token). Create an API token in the DeepInfra dashboard.

**Field notes.**

- **Model** (`model`): Model name from the DeepInfra model catalog.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models).

## More app integration setup

### Google Maps

`app.google-maps` · Base URL: `https://maps.googleapis.com/maps/api`

**What it does.** Geocode addresses, find directions, and read elevation from Google Maps.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Google Maps API key** (`token`): Create an API key in Google Cloud Console and enable the Geocoding, Directions, and Elevation APIs.
- **Address** (`address`): Street address or place name to look up. Use {{ $json.field }} to use item data.
- **Start** (`origin`): Address or latitude,longitude of the start point.
- **End** (`destination`): Address or latitude,longitude of the end point.
- **Locations** (`locations`): One or more latitude,longitude pairs separated by |.

**Operations.** Geocode an address (GET /geocode/json), Get directions (GET /directions/json), Get elevation (GET /elevation/json).

### Mapbox

`app.mapbox` · Base URL: `https://api.mapbox.com`

**What it does.** Geocode places and calculate routes with Mapbox web services.

**Auth.** Auth: **Mapbox access token** (sent as Bearer token). Copy an access token from account.mapbox.com. A public token with geocoding and directions scopes is enough for most operations.

**Field notes.**

- **Coordinates** (`coordinates`): Start and end as longitude,latitude pairs separated by ;.

**Operations.** Forward geocode (GET /geocoding/v5/mapbox.places/{searchText}.json), Reverse geocode (GET /geocoding/v5/mapbox.places/{longitude},{latitude}.json), Get directions (GET /directions/v5/mapbox/{profile}/{coordinates}).

### OpenStreetMap Nominatim

`app.nominatim` · Base URL: `https://nominatim.openstreetmap.org`

**What it does.** Search and reverse geocode places with the free OpenStreetMap Nominatim API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **OSM IDs** (`osmIds`): Comma-separated IDs with type prefix: N for node, W for way, R for relation.

**Operations.** Search places (GET /search), Reverse geocode (GET /reverse), Look up OSM IDs (GET /lookup).

### IPinfo

`app.ipinfo` · Base URL: `https://ipinfo.io`

**What it does.** Look up location, network, and company details for IP addresses.

**Auth.** Auth: **IPinfo token** (sent as Bearer token). Copy your token from ipinfo.io/dashboard/token. The free plan includes a monthly lookup limit.

**Field notes.**

- **IP list (JSON array)** (`ips`): A JSON array of IP addresses. The legacy /batch endpoint accepts up to 1,000 entries per request.

**Operations.** Look up an IP (GET /{ip}/json), Token info (GET /json), Batch lookup (POST /batch).

### Geoapify

`app.geoapify` · Base URL: `https://api.geoapify.com`

**What it does.** Geocode addresses, find places by category, and route between points with Geoapify.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Geoapify API key** (`token`): Create a free API key at myprojects.geoapify.com. Add the Geocoding, Places, and Routing APIs to the project.
- **Categories** (`categories`): Comma-separated Geoapify categories, for example catering.restaurant, accommodation.hotel.
- **Spatial filter** (`filter`): For example circle:lon,lat,radius in meters, or rect:minLon,minLat,maxLon,maxLat.
- **Waypoints** (`waypoints`): Latitude,longitude pairs separated by |.

**Operations.** Geocode an address (GET /v1/geocode/search), Search places (GET /v2/places), Calculate a route (GET /v1/routing).

### REST Countries

`app.rest-countries` · Base URL: `https://restcountries.com/v3.1`

**What it does.** Read country facts such as capitals, regions, currencies, and populations. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Fields** (`fields`): Comma-separated field names. Leave blank for every field.
- **Country code** (`code`): Two or three letter country code, for example FR or FRA.

**Operations.** List all countries (GET /all), Find by name (GET /name/{name}), Find by country code (GET /alpha/{code}).

### OpenRouteService

`app.openrouteservice` · Base URL: `https://api.openrouteservice.org`

**What it does.** Plan routes, search addresses, and build travel-time areas with OpenRouteService.

**Auth.** Auth: **OpenRouteService API key** in the `Authorization` header. The key goes in the Authorization header as-is, with no "Bearer" prefix. Create a free key at openrouteservice.org.

**Field notes.**

- **Coordinates (JSON array)** (`coordinates`): List of [longitude, latitude] pairs, in travel order.
- **Locations (JSON array)** (`locations`): List of [longitude, latitude] points.
- **Range (seconds)** (`range`): Travel time in seconds for each area.

**Operations.** Get directions (POST /v2/directions/{profile}/json), Search addresses (GET /geocode/search), Travel-time area (POST /v2/isochrones/{profile}).

### Sunrise Sunset

`app.sunrise-sunset` · Base URL: `https://api.sunrise-sunset.org`

**What it does.** Get sunrise, sunset, and daylight times for any latitude and longitude. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Date** (`date`): Date in YYYY-MM-DD form. Leave blank for today (UTC).
- **Formatted response** (`formatted`): Use 1 for 12-hour text times (for example 6:30:00 AM). Use 0 for ISO 8601 times.

**Operations.** Get sun times (GET /json).

### WeatherAPI

`app.weatherapi` · Base URL: `https://api.weatherapi.com/v1`

**What it does.** Read current weather, forecasts, and city search results from WeatherAPI.com.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Create a free key in the WeatherAPI.com dashboard. The key is sent as the key query parameter.
- **Location** (`location`): City, coordinates, or ZIP code.
- **Days** (`days`): Use 1 to 10 days on most plans.

**Operations.** Current weather (GET /current.json), Forecast (GET /forecast.json), Search locations (GET /search.json).

### Visual Crossing Weather

`app.visual-crossing` · Base URL: `https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services`

**What it does.** Get daily and hourly weather records for a place or date range from Visual Crossing.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Create a free key in the Visual Crossing account page. The key is sent as the key query parameter.
- **Location** (`location`): City, address, or latitude,longitude.
- **Units** (`unitGroup`): metric, us, uk, or base.
- **Include** (`include`): Optional extra data, such as current or hours.
- **Start date** (`startDate`): Use YYYY-MM-DD.
- **End date** (`endDate`): Use YYYY-MM-DD.

**Operations.** Timeline for a location (GET /timeline/{location}), Timeline for a date range (GET /timeline/{location}/{startDate}/{endDate}).

### AirNow

`app.airnow` · Base URL: `https://www.airnowapi.org/aq`

**What it does.** Read current air quality observations and forecasts from the US AirNow API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Create a free AirNow API key at docs.airnowapi.org. It is sent as the API_KEY query parameter.

**Operations.** Forecast by ZIP code (GET /forecast/zipCode/), Current observations by ZIP code (GET /observation/current/zipCode/), Forecast by latitude and longitude (GET /forecast/latLong/).

### NASA Open APIs

`app.nasa` · Base URL: `https://api.nasa.gov`

**What it does.** Read NASA astronomy pictures, Mars rover photos, and near-Earth objects.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **NASA API key** (`token`): Use DEMO_KEY for quick tests, or get a free key at api.nasa.gov. The key is sent as api_key.
- **Date** (`date`): Optional YYYY-MM-DD. Leave blank for today.
- **Rover** (`rover`): curiosity, opportunity, spirit, or perseverance.
- **Sol (Mars day)** (`sol`): Use 1000 for the latest available photos on most rovers.
- **Camera** (`camera`): Optional camera code, such as FHAZ or MAST.
- **Start date** (`startDate`): Optional YYYY-MM-DD.
- **End date** (`endDate`): Optional YYYY-MM-DD. Use up to 7 days after the start date.

**Operations.** Astronomy picture of the day (GET /planetary/apod), Mars rover photos (GET /mars-photos/api/v1/rovers/{rover}/photos), Near-Earth objects feed (GET /neo/rest/v1/feed).

### USGS Earthquakes

`app.usgs-earthquake` · Base URL: `https://earthquake.usgs.gov`

**What it does.** Search earthquake events and read live summary feeds from the USGS Earthquake API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Start time** (`startTime`): Optional ISO date or date and time.
- **End time** (`endTime`): Optional ISO date or date and time.

**Operations.** Search earthquake events (GET /fdsnws/event/1/query), Significant earthquakes this week (GET /earthquakes/feed/v1.0/summary/significant_week.geojson), Magnitude 4.5+ earthquakes today (GET /earthquakes/feed/v1.0/summary/4.5_day.geojson).

### UK Carbon Intensity

`app.carbon-intensity` · Base URL: `https://api.carbonintensity.org.uk`

**What it does.** Read UK electricity carbon intensity, generation mix, and forecasts from the free API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **From time** (`from`): Use an ISO time ending in Z.

**Operations.** Current carbon intensity (GET /intensity), Current generation mix (GET /generation), 24 hour intensity forecast (GET /intensity/{from}/fw24h).

### IQAir

`app.iqair` · Base URL: `https://api.airvisual.com/v2`

**What it does.** Look up air quality by nearest sensor, city, and country with the IQAir AirVisual API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Create a free API key in the IQAir AirVisual dashboard. It is sent as the key query parameter.
- **City** (`city`): Optional city name. Leave blank to use the IP location.
- **State** (`state`): Optional state name.
- **Country** (`country`): Optional country name.

**Operations.** Nearest city air quality (GET /nearest_city), City air quality (GET /city), List countries (GET /countries).

### Tomorrow.io

`app.tomorrow-io` · Base URL: `https://api.tomorrow.io/v4`

**What it does.** Get realtime weather and weather forecasts from the Tomorrow.io v4 API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Create an API key in the Tomorrow.io developer console. It is sent as the apikey query parameter.
- **Location** (`location`): Use latitude,longitude or a place name.
- **Units** (`units`): metric or imperial.
- **Timesteps** (`timesteps`): hourly: 1h, 1d, or a comma-separated list.

**Operations.** Realtime weather (GET /weather/realtime), Weather forecast (GET /weather/forecast).

### Federal Register

`app.federal-register` · Base URL: `https://www.federalregister.gov/api/v1`

**What it does.** Search US Federal Register documents, agencies, and public inspection filings. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Search term** (`searchTerm`): Words to find in titles and abstracts. Leave blank to list the latest documents.
- **Results per page** (`perPage`): Use 1 to 100.
- **Page** (`page`): Page number, starting at 1.

**Operations.** Search documents (GET /documents.json), List agencies (GET /agencies.json), Current public inspection documents (GET /public-inspection-documents/current.json).

### Regulations.gov

`app.regulations-gov` · Base URL: `https://api.regulations.gov/v4`

**What it does.** Search federal rulemaking documents and public comments on Regulations.gov.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Get a free api.data.gov key at open.gsa.gov/api/regulationsgov. DEMO_KEY works for quick tests with low limits.
- **Search term** (`searchTerm`): Words to search for in documents.
- **Agency code** (`agencyId`): Optional agency acronym.
- **Results per page** (`pageSize`): Use 5 to 250.

**Operations.** Search documents (GET /documents), Get document (GET /documents/{documentId}), Search comments (GET /comments).

### World Bank

`app.world-bank` · Base URL: `https://api.worldbank.org/v2`

**What it does.** Read World Bank development indicators and country data. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Country code** (`country`): ISO 3166-1 alpha-3 code, for example USA or KEN.
- **Indicator code** (`indicator`): For example NY.GDP.MKTP.CD for GDP in current US dollars.
- **Date range** (`date`): Year or range, for example 2020 or 2015:2023.

**Operations.** Country indicator data (GET /country/{country}/indicator/{indicator}), List countries (GET /country), List indicators (GET /indicator).

### UK Police Data

`app.uk-police` · Base URL: `https://data.police.uk/api`

**What it does.** Read UK street-level crime data, police forces, and neighbourhood lists. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Latitude** (`lat`): Latitude of the point to search around.
- **Longitude** (`lng`): Longitude of the point to search around.
- **Month** (`date`): Optional year and month in YYYY-MM form. Leave blank for the latest data.
- **Force ID** (`forceId`): Use an id from List police forces.

**Operations.** Street crimes near a point (GET /crimes-street/all-crime), List police forces (GET /forces), List neighbourhoods in a force (GET /forces/{forceId}/neighbourhoods).

### US Census

`app.census` · Base URL: `https://api.census.gov/data`

**What it does.** Query US Census population and demographic data from the free Census Data API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Optional for small use. Get a free key at api.census.gov/data/key_signup.html for higher limits.
- **Variables** (`acsGet`): Comma-separated variable names, for example NAME,B01003_001E for total population.
- **For geography** (`acsFor`): Census geography filter, for example state:* or county:*.
- **Variables** (`decGet`): Comma-separated variable names, for example NAME,P1_001N for total population.
- **For geography** (`decFor`): Census geography filter, for example state:* or county:*.

**Operations.** ACS 5-year data (GET /2023/acs/acs5), List ACS variables (GET /2023/acs/acs5/variables.json), Decennial census data (GET /2020/dec/pl).

### Congress.gov

`app.congress-gov` · Base URL: `https://api.congress.gov/v3`

**What it does.** Search US Congress bills and members with the Congress.gov API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Get a free key at api.congress.gov. DEMO_KEY works for quick tests with low limits.
- **Results per page** (`limit`): Use 1 to 250.
- **Offset** (`offset`): Number of records to skip for pagination.
- **Congress** (`congress`): Congress number, for example 118.
- **Bill type** (`billType`): Type of bill or resolution.
- **Bill number** (`billNumber`): Bill number within the Congress and type.

**Operations.** List bills (GET /bill), List members (GET /member), Get bill details (GET /bill/{congress}/{billType}/{billNumber}).

### OpenFEC

`app.open-fec` · Base URL: `https://api.open.fec.gov/v1`

**What it does.** Search US campaign finance candidates, committees, and filings with the FEC API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): DEMO_KEY works for quick tests with low limits. Get a free key at api.data.gov for regular use.
- **Candidate name** (`name`): Optional name to search for.
- **Committee ID** (`committeeId`): Optional FEC committee id to filter filings.

**Operations.** Find candidates (GET /candidates/), Find committees (GET /committees/), List filings (GET /filings/).

### GDELT

`app.gdelt` · Base URL: `https://api.gdeltproject.org/api/v2`

**What it does.** Search global news coverage and geotagged events with the free GDELT 2.0 API. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Search query** (`query`): Keywords, quoted phrases, or GDELT operators such as theme: or domain:.
- **Max records** (`maxRecords`): Use 1 to 250.
- **Time span** (`timespan`): Relative window, for example 24h, 7d, or 3m.
- **Max locations** (`maxPoints`): Maximum number of map features to return.

**Operations.** Search news articles (GET /doc/doc), Search geotagged coverage (GET /geo/geo).

### Twelve Data

`app.twelvedata` · Base URL: `https://api.twelvedata.com`

**What it does.** Read stock, forex, and crypto prices and symbols from Twelve Data.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Twelve Data API key** (`token`): Create a free API key in the Twelve Data dashboard. The key is sent as the apikey query parameter.
- **Symbol** (`symbol`): Ticker symbol, for example AAPL or EUR/USD.
- **Interval** (`interval`): Use 1min, 5min, 1h, 1day, 1week, or 1month.
- **Bars to return** (`outputSize`): Use 1 to 5000.
- **Exchange** (`exchange`): Exchange code, for example NASDAQ or NYSE.

**Operations.** Time series (GET /time_series), Quote (GET /quote), List symbols (GET /symbols).

### Marketstack

`app.marketstack` · Base URL: `https://api.marketstack.com/v1`

**What it does.** Fetch end-of-day stock prices, tickers, and exchanges from Marketstack.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Marketstack access key** (`token`): Create an access key in the Marketstack dashboard. The key is sent as the access_key query parameter.
- **Symbols** (`symbols`): Comma-separated ticker symbols.
- **Max results** (`limit`): Use 1 to 1000.
- **Search** (`search`): Optional name or symbol filter.
- **Exchange MIC** (`exchange`): Optional exchange code, for example XNAS.

**Operations.** Latest end-of-day prices (GET /eod/latest), List tickers (GET /tickers), List exchanges (GET /exchanges).

### Polygon.io

`app.polygon` · Base URL: `https://api.polygon.io`

**What it does.** Read stock aggregates, ticker details, and market news from Polygon.io.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Polygon API key** (`token`): Create an API key in the Polygon.io dashboard. The key is sent as the apiKey query parameter.
- **Adjusted** (`adjusted`): Set to false for unadjusted prices.
- **Max articles** (`limit`): Use 1 to 1000.

**Operations.** Previous close (GET /v2/aggs/ticker/{ticker}/prev), Ticker details (GET /v3/reference/tickers/{ticker}), Market news (GET /v2/reference/news).

### ExchangeRate-API

`app.exchange-rate-api` · Base URL: `https://v6.exchangerate-api.com/v6`

**What it does.** Convert currency and read exchange rates from ExchangeRate-API v6.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **ExchangeRate-API key** (`token`): Create a free API key at exchangerate-api.com. The key is part of the request path.
- **Base currency** (`base`): Three-letter currency code.

**Operations.** Latest rates (GET /{key}/latest/{base}), Convert a pair (GET /{key}/pair/{from}/{to}), Historical rates (GET /{key}/history/{base}/{year}/{month}/{day}).

### CurrencyAPI

`app.currencyapi` · Base URL: `https://api.currencyapi.com/v3`

**What it does.** Read live and historical exchange rates and currency lists from CurrencyAPI.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **CurrencyAPI key** (`token`): Create a free API key in the CurrencyAPI dashboard. The key is sent as the apikey query parameter.
- **Base currency** (`baseCurrency`): Three-letter code. Leave blank to use USD.
- **Date** (`date`): Use YYYY-MM-DD.

**Operations.** Latest rates (GET /latest), List currencies (GET /currencies), Historical rates (GET /historical).

### Open Exchange Rates

`app.open-exchange-rates` · Base URL: `https://openexchangerates.org/api`

**What it does.** Read current and historical currency rates from Open Exchange Rates.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Open Exchange Rates app ID** (`token`): Create a free app ID at openexchangerates.org. The app ID is sent as the app_id query parameter.
- **Base currency** (`base`): Free plans only support USD as the base.
- **Symbols** (`symbols`): Optional comma-separated currency codes.
- **Date** (`date`): Use YYYY-MM-DD.

**Operations.** Latest rates (GET /latest.json), Historical rates (GET /historical/{date}.json), List currencies (GET /currencies.json).

### FRED

`app.fred` · Base URL: `https://api.stlouisfed.org/fred`

**What it does.** Fetch U.S. economic data series and observations from the St. Louis Fed FRED API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **FRED API key** (`token`): Create a free API key at fred.stlouisfed.org. The key is sent as the api_key query parameter.
- **Series ID** (`seriesId`): For example GDP, CPIAUCSL, or UNRATE.
- **Max observations** (`limit`): Use 1 to 100000.
- **Sort order** (`sortOrder`): Use asc or desc.

**Operations.** Series observations (GET /series/observations), Search series (GET /series/search), Series info (GET /series).

### Nager.Date

`app.nager-date` · Base URL: `https://date.nager.at/api/v3`

**What it does.** Look up public holidays and long weekends by country and year. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Country code** (`countryCode`): Two-letter ISO country code, for example US or DE.

**Operations.** Public holidays (GET /PublicHolidays/{year}/{countryCode}), Available countries (GET /AvailableCountries), Long weekends (GET /LongWeekend/{year}/{countryCode}).

### Greenhouse

`app.greenhouse` · Base URL: `https://boards-api.greenhouse.io/v1/boards`

**What it does.** Read published job posts from a public Greenhouse job board.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Board token** (`boardToken`): The board token is the last part of the Greenhouse job board URL, for example acme in boards.greenhouse.io/acme.
- **Include job descriptions** (`content`): Adds each job description, departments, and offices to the list.

**Operations.** List jobs (GET /{boardToken}/jobs), Get job (GET /{boardToken}/jobs/{jobId}).

### Lever

`app.lever` · Base URL: `https://api.lever.co/v0`

**What it does.** Read published job postings from a public Lever job board.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Company site name** (`company`): The site name is the first part of the Lever job board URL, for example acme in jobs.lever.co/acme. EU accounts use the same path on api.eu.lever.co.

**Operations.** List postings (GET /postings/{company}), Get posting (GET /postings/{company}/{postingId}).

### Workable

`app.workable` · Base URL: `https://{subdomain}.workable.com/spi/v3`

**What it does.** List jobs, read one job, and view candidates in a Workable account.

**Auth.** Auth: **Workable access token** (sent as Bearer token). Create an API access token in Workable under Settings → Integrations → API and paste it here. The token needs the jobs read scope.

**Field notes.**

- **Account subdomain** (`subdomain`): The part before .workable.com in your Workable address, for example acme for acme.workable.com.
- **Job state** (`state`): Filter by job state: draft, published, closed, or archived. Leave blank to return all states.
- **Limit** (`limit`): Use 1 to 100.

**Operations.** List jobs (GET /jobs), Get job (GET /jobs/{shortcode}), List job candidates (GET /jobs/{shortcode}/candidates).

### Recruitee

`app.recruitee` · Base URL: `https://api.recruitee.com`

**What it does.** List offers, read one offer, and list candidates in a Recruitee company.

**Auth.** Auth: **Recruitee API token** (sent as Bearer token). Create a personal API token in Recruitee under Company settings → API tokens and paste it here.

**Field notes.**

- **Company ID or subdomain** (`companyId`): Your Recruitee company ID or the company subdomain from your Recruitee address.

**Operations.** List offers (GET /c/{companyId}/offers), Get offer (GET /c/{companyId}/offers/{offerId}), List candidates (GET /c/{companyId}/candidates).

### BambooHR

`app.bamboohr` · Base URL: `https://your-company.bamboohr.com`

**What it does.** Read the employee directory, one employee, and time off requests in BambooHR.

**Auth.** Auth: **API key** and **Password**. BambooHR uses HTTP Basic auth with an API key as the username and any password, usually x. Create a key in BambooHR under Account → API Keys. Base URL setting: **Company URL**. Your BambooHR company URL, for example https://acme.bamboohr.com.

**Field notes.**

- **Start date** (`start`): Format YYYY-MM-DD. Requests whose end date falls on or after this day are returned.
- **End date** (`end`): Format YYYY-MM-DD. Requests whose start date falls on or before this day are returned.

**Operations.** Employee directory (GET /api/v1/employees/directory), Get employee (GET /api/v1/employees/{employeeId}), List time off requests (GET /api/v1/time_off/requests).

### Personio

`app.personio` · Base URL: `https://api.personio.de/v1`

**What it does.** List Personio employees, time off periods, and time off types.

**Auth.** Auth: **Personio access token** (sent as Bearer token). Request a token from POST https://api.personio.de/v1/auth with your client_id and client_secret, or from the v2 token endpoint. Tokens last 24 hours; paste a current token here or use a saved HTTP connection.

**Field notes.**

- **Limit** (`limit`): Use 1 to 200.
- **Start date** (`startDate`): Format YYYY-MM-DD.
- **End date** (`endDate`): Format YYYY-MM-DD.

**Operations.** List employees (GET /company/employees), List time offs (GET /company/time-offs), List time off types (GET /company/time-off-types).

### Factorial

`app.factorial` · Base URL: `https://api.factorialhr.com/api/2026-10-01`

**What it does.** List employees, read one employee, and list time off leaves in Factorial.

**Auth.** Auth: **Factorial API key** in the `x-api-key` header. Create an API key in Factorial under Settings → Integrations and paste it here. For OAuth2, pick a saved HTTP connection with Authorization: Bearer <token> instead. Base URL setting: **API base URL**. Includes the Factorial API version date in the path, for example https://api.factorialhr.com/api/2026-10-01. Update it when Factorial retires the version.

**Operations.** List employees (GET /resources/employees/employees), Get employee (GET /resources/employees/employees/{employeeId}), List leaves (GET /resources/timeoff/leaves).

### SmartRecruiters

`app.smartrecruiters` · Base URL: `https://api.smartrecruiters.com/v1`

**What it does.** Read published job postings from a public SmartRecruiters company board.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Company identifier** (`companyIdentifier`): The company identifier from the careers URL, for example acme in jobs.smartrecruiters.com/acme.
- **Limit** (`limit`): Use 1 to 100.

**Operations.** List postings (GET /companies/{companyIdentifier}/postings), Get posting (GET /companies/{companyIdentifier}/postings/{postingId}).

### DocuSign

`app.docusign` · Base URL: `https://demo.docusign.net/restapi`

**What it does.** List, read, and create DocuSign envelopes for e-signature workflows.

**Auth.** Auth: **DocuSign access token** (sent as Bearer token). Get an OAuth access token with the eSignature scopes (signature, envelope_read) from your DocuSign app and copy it here. Tokens expire after about 8 hours. Base URL setting: **DocuSign API base URL**. Use https://demo.docusign.net/restapi for the developer sandbox, or your production account base URL such as https://na4.docusign.net/restapi.

**Field notes.**

- **Account ID** (`accountId`): Find it in DocuSign Admin under Account → API and Keys.
- **From date** (`fromDate`): Optional ISO 8601 start date.
- **Template ID** (`templateId`): Optional server template ID to start from.
- **Template roles (JSON)** (`templateRoles`): Optional JSON array of role objects, for example [{"roleName":"Signer","email":"ada@example.com","name":"Ada"}] when using a template.

**Operations.** List envelopes (GET /v2.1/accounts/{accountId}/envelopes), Get envelope (GET /v2.1/accounts/{accountId}/envelopes/{envelopeId}), Create envelope (POST /v2.1/accounts/{accountId}/envelopes).

### Dropbox Sign

`app.dropbox-sign` · Base URL: `https://api.hellosign.com/v3`

**What it does.** List signature requests, read their status, and check your Dropbox Sign account details.

**Auth.** Auth: **Dropbox Sign access token** (sent as Bearer token). Create an API key in Dropbox Sign under Settings → API, or get an OAuth access token. This node sends the value as a Bearer token, so use an OAuth access token or add the API key through a saved HTTP connection (Basic API_KEY: format).

**Operations.** List signature requests (GET /signature_request/list), Get signature request (GET /signature_request/{signatureRequestId}), Get account (GET /account).

### PandaDoc

`app.pandadoc` · Base URL: `https://api.pandadoc.com`

**What it does.** List and read PandaDoc documents and templates for contract automation.

**Auth.** Auth: **PandaDoc API key** in the `Authorization` header. Create an API key in PandaDoc under Settings → API & Integrations. Enter "API-Key " (with the space) then your key. OAuth users can enter "Bearer <access_token>" instead.

**Operations.** List documents (GET /public/v1/documents), Get document (GET /public/v1/documents/{documentId}), List templates (GET /public/v1/templates).

### SignNow

`app.signnow` · Base URL: `https://api.signnow.com`

**What it does.** List SignNow documents, read one document, and invite people to sign it.

**Auth.** Auth: **SignNow access token or API key** (sent as Bearer token). Copy an API key or an OAuth access token from your SignNow API dashboard and paste it here. The node sends it as a Bearer token.

**Operations.** List documents (GET /user/documents), Get document (GET /document/{documentId}), Invite to sign (POST /document/{documentId}/invite).

### Box

`app.box` · Base URL: `https://api.box.com/2.0`

**What it does.** Browse Box folders, read file metadata, and search files and folders.

**Auth.** Auth: **Box access token** (sent as Bearer token). Create a Box app in the Box Developer Console and get an OAuth access token or a developer token. Paste the token here; the node sends it as a Bearer token.

**Field notes.**

- **Folder ID** (`folderId`): Use 0 for the root folder, or copy a folder ID from its Box URL.

**Operations.** List folder items (GET /folders/{folderId}/items), Get file (GET /files/{fileId}), Search files and folders (GET /search).

### Egnyte

`app.egnyte` · Base URL: `https://your-domain.egnyte.com`

**What it does.** Search Egnyte files, list users, and list groups on your Egnyte domain.

**Auth.** Auth: **Egnyte access token** (sent as Bearer token). Create an app in the Egnyte Developer Portal and get an OAuth access token with the file and user scopes you need. Token lifetime can be up to 30 days. Base URL setting: **Egnyte domain URL**. Your Egnyte domain URL, for example https://acme.egnyte.com.

**Operations.** Search files and folders (GET /pubapi/v2/search), List users (GET /pubapi/v2/users), List groups (GET /pubapi/v2/groups).

### PDFMonkey

`app.pdfmonkey` · Base URL: `https://api.pdfmonkey.io/api/v1`

**What it does.** List and read PDFMonkey generated documents and check your account.

**Auth.** Auth: **PDFMonkey API secret key** (sent as Bearer token). Copy the secret API key from the API Key page in your PDFMonkey dashboard. The node sends it as a Bearer token.

**Field notes.**

- **Document ID** (`documentId`): The document card UUID from List documents.

**Operations.** List documents (GET /document_cards), Get document (GET /document_cards/{documentId}), Get current user (GET /current_user).

### DocuSeal

`app.docuseal` · Base URL: `https://api.docuseal.com`

**What it does.** List DocuSeal templates and signature submissions, and create a new submission.

**Auth.** Auth: **DocuSeal API key** in the `X-Auth-Token` header. Copy the API key from the DocuSeal Console → API page. The node sends it in the X-Auth-Token header. Base URL setting: **DocuSeal API URL**. Use https://api.docuseal.com (global), https://api.docuseal.eu (EU), or your self-hosted DocuSeal URL.

**Field notes.**

- **Template ID** (`templateId`): The numeric template ID from List templates.
- **Submitters (JSON array)** (`submitters`): Each object needs the role name used in the template and the signer email. DocuSeal accepts a JSON array here.
- **Send email** (`sendEmail`): Send the signing email now.

**Operations.** List templates (GET /templates), List submissions (GET /submissions), Create submission (POST /submissions).

### Canvas LMS

`app.canvas-lms` · Base URL: `https://your-instance.instructure.com`

**What it does.** List courses, assignments, and modules from a Canvas LMS account.

**Auth.** Auth: **Canvas access token** (sent as Bearer token). Create an access token in Canvas under Account → Settings → New Access Token. Base URL setting: **Canvas URL**. Your Canvas address, for example https://school.instructure.com. Leave blank to use the placeholder (requests fail until it matches your school).

**Operations.** List courses (GET /api/v1/courses), List assignments (GET /api/v1/courses/{courseId}/assignments), List modules (GET /api/v1/courses/{courseId}/modules).

### Google Classroom

`app.google-classroom` · Base URL: `https://classroom.googleapis.com/v1`

**What it does.** List classes, students, and coursework from Google Classroom.

**Auth.** Auth: **Google access token** (sent as Bearer token). Get an OAuth access token with the Classroom scopes (classroom.courses.readonly, classroom.rosters.readonly, classroom.coursework.me.readonly).

**Operations.** List courses (GET /courses), List students (GET /courses/{courseId}/students), List coursework (GET /courses/{courseId}/courseWork).

### Moodle

`app.moodle` · Base URL: `https://your-domain.example.com`

**What it does.** Read courses, site info, and enrolled users from a Moodle web service.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings. Base URL setting: **Moodle URL**. Your Moodle site address, for example https://learn.example.com. Leave blank to use the placeholder.

**Field notes.**

- **Moodle web service token** (`token`): Create a token in Moodle under Site administration → Plugins → Web services → Manage tokens. Enable the REST protocol and the functions you use.

**Operations.** List courses (GET /webservice/rest/server.php), Get site info (GET /webservice/rest/server.php), List enrolled users (GET /webservice/rest/server.php).

### Open Trivia DB

`app.open-trivia-db` · Base URL: `https://opentdb.com`

**What it does.** Fetch trivia questions, categories, and session tokens. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Get questions (GET /api.php), List categories (GET /api_category.php), Request session token (GET /api_token.php).

### Free Dictionary

`app.dictionary-api` · Base URL: `https://api.dictionaryapi.dev/api/v2`

**What it does.** Look up word meanings, phonetics, and examples from the Free Dictionary API.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Look up a word (GET /entries/{language}/{word}).

### Quotable

`app.quotable` · Base URL: `https://api.quotable.io`

**What it does.** Get random quotes or search quotes by tag and author.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Random quote (GET /random), List quotes (GET /quotes), Quotes by tag (GET /quotes).

### ZenQuotes

`app.zenquotes` · Base URL: `https://zenquotes.io/api`

**What it does.** Get quote of the day, a random quote, or quotes from ZenQuotes.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Quote of the day (GET /today), Random quote (GET /random), List quotes (GET /quotes).

### PoetryDB

`app.poetrydb` · Base URL: `https://poetrydb.org`

**What it does.** Find poems by author or title, or get a random poem. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Random poem (GET /random), Poems by author (GET /author/{author}), Poems by title (GET /title/{title}).

### VirusTotal

`app.virustotal` · Base URL: `https://www.virustotal.com/api/v3`

**What it does.** Look up files, URLs, domains, and IP addresses in VirusTotal threat reports.

**Auth.** Auth: **VirusTotal API key** in the `x-apikey` header. Create a free API key in your VirusTotal profile under API key.

**Field notes.**

- **File hash** (`hash`): MD5, SHA-1, or SHA-256 hash of the file.
- **URL identifier** (`urlId`): The URL-safe base64 encoding of the URL, without padding.

**Operations.** Get file report (GET /files/{hash}), Get URL report (GET /urls/{urlId}), Get domain report (GET /domains/{domain}).

### AbuseIPDB

`app.abuseipdb` · Base URL: `https://api.abuseipdb.com/api/v2`

**What it does.** Check IP abuse scores, read the blacklist, and report abusive IP addresses.

**Auth.** Auth: **AbuseIPDB API key** in the `Key` header. Create an API key under Account → API on abuseipdb.com.

**Field notes.**

- **Lookback days** (`maxAgeInDays`): Use 1 to 365.
- **Minimum confidence** (`confidenceMinimum`): Subscriber feature. Free accounts receive the standard list.
- **Category codes** (`categories`): Comma-separated AbuseIPDB category IDs, for example 18 for brute force or 22 for web attacks.

**Operations.** Check IP address (GET /check), Download blacklist (GET /blacklist), Report IP address (POST /report).

### Shodan

`app.shodan` · Base URL: `https://api.shodan.io`

**What it does.** Search Shodan hosts and view open ports, services, and DNS results.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Shodan API key** (`token`): Find your API key in your Shodan account overview.
- **Search query** (`query`): Shodan search syntax, for example product:nginx or org:"Example Inc".
- **Hostnames** (`hostnames`): Comma-separated hostnames.

**Operations.** Get host information (GET /shodan/host/{ip}), Search hosts (GET /shodan/host/search), Resolve hostnames (GET /dns/resolve).

### Have I Been Pwned

`app.haveibeenpwned` · Base URL: `https://haveibeenpwned.com/api/v3`

**What it does.** Check breached accounts, list known breaches, and read breach data classes.

**Auth.** Auth: **HIBP API key** in the `hibp-api-key` header. Get an API key from haveibeenpwned.com/API/Key.

**Field notes.**

- **Filter by domain** (`domain`): Optional. Leave blank for every breach.

**Operations.** Check breached account (GET /breachedaccount/{account}), List all breaches (GET /breaches), List data classes (GET /dataclasses).

### urlscan.io

`app.urlscan` · Base URL: `https://urlscan.io/api/v1`

**What it does.** Search URL scans, read scan results, and submit new URLs for scanning.

**Auth.** Auth: **urlscan.io API key** in the `API-Key` header. Find your API key in your urlscan.io account settings.

**Field notes.**

- **Search query** (`query`): Use urlscan search syntax, for example domain:example.com or task.url:"login".

**Operations.** Search scans (GET /search/), Get scan result (GET /result/{scanId}/), Submit scan (POST /scan/).

### GreyNoise

`app.greynoise` · Base URL: `https://api.greynoise.io`

**What it does.** Check whether an IP is internet background noise or a known business service.

**Auth.** Auth: **GreyNoise API key** in the `key` header. Create an API key in your GreyNoise account. The Community endpoint also works without a key for a small daily limit.

**Field notes.**

- **Quick lookup** (`quick`): Return only the classification and trust fields.

**Operations.** IP lookup (GET /v3/ip/{ip}), Community IP lookup (GET /v3/community/{ip}).

### NVD CVE Database

`app.nvd` · Base URL: `https://services.nvd.nist.gov/rest/json`

**What it does.** Search National Vulnerability Database CVEs, change history, and CPE products. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **CVE ID** (`cveId`): Optional. Example: CVE-2024-3400.
- **Keyword** (`keyword`): Optional. Search words in CVE descriptions.
- **Change start** (`changeStartDate`): ISO timestamp. NVD requires a date range for this endpoint.
- **CPE match string** (`cpeMatchString`): A CPE name or prefix to match against the CPE dictionary.

**Operations.** Search CVEs (GET /cves/2.0), CVE change history (GET /cvehistory/2.0), Search CPE products (GET /cpes/2.0).

### AlienVault OTX

`app.alienvault-otx` · Base URL: `https://otx.alienvault.com/api/v1`

**What it does.** Read subscribed threat intelligence pulses and pulse indicators from Open Threat Exchange.

**Auth.** Auth: **OTX API key** in the `X-OTX-API-KEY` header. Find your OTX API key on your otx.alienvault.com account settings page.

**Operations.** List subscribed pulses (GET /pulses/subscribed), Get pulse (GET /pulses/{pulseId}), List pulse indicators (GET /pulses/{pulseId}/indicators).

### Koyeb

`app.koyeb` · Base URL: `https://app.koyeb.com/v1`

**What it does.** List Koyeb apps, services, and deployments for your cloud account.

**Auth.** Auth: **Koyeb API token** (sent as Bearer token). Create an API token in the Koyeb control panel under Account → API. The full token is shown once.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Offset** (`offset`): Number of items to skip.

**Operations.** List apps (GET /apps), List services (GET /services), List deployments (GET /deployments).

### Heroku

`app.heroku` · Base URL: `https://api.heroku.com`

**What it does.** List Heroku apps and read dynos and releases for an app.

**Auth.** Auth: **Heroku API key** (sent as Bearer token). Create an API key in the Heroku dashboard under Account Settings → API Key, or run heroku authorizations:create.

**Field notes.**

- **App name or ID** (`appId`): The Heroku app name or app ID.

**Operations.** List apps (GET /apps), List dynos (GET /apps/{appId}/dynos), List releases (GET /apps/{appId}/releases).

### Scaleway

`app.scaleway` · Base URL: `https://api.scaleway.com`

**What it does.** Read Scaleway Instances and volumes in one availability zone.

**Auth.** Auth: **Scaleway secret key** in the `X-Auth-Token` header. Create an API key in the Scaleway console under IAM → API keys, then copy the secret key. The access key is not needed for the X-Auth-Token header.

**Field notes.**

- **Availability zone** (`zone`): Zone such as fr-par-1, nl-ams-1, or pl-waw-1.
- **Page** (`page`): Use 1 or more.
- **Items per page** (`perPage`): Use 1 to 100.
- **Server ID** (`serverId`): Instance ID from List Instances.

**Operations.** List Instances (GET /instance/v1/zones/{zone}/servers), Get Instance (GET /instance/v1/zones/{zone}/servers/{serverId}), List volumes (GET /instance/v1/zones/{zone}/volumes).

### Linode

`app.linode` · Base URL: `https://api.linode.com/v4`

**What it does.** List Linode instances, domains, and images on your account.

**Auth.** Auth: **Linode personal access token** (sent as Bearer token). Create a Personal Access Token in the Linode Cloud Manager under Profile → API Tokens with read access to Linodes, Domains, and Images.

**Field notes.**

- **Page** (`page`): Use 1 or more.
- **Page size** (`pageSize`): Use 1 to 500.

**Operations.** List instances (GET /linode/instances), List domains (GET /domains), List images (GET /images).

### Vultr

`app.vultr` · Base URL: `https://api.vultr.com/v2`

**What it does.** List Vultr instances, regions, and plans for your account.

**Auth.** Auth: **Vultr API key** (sent as Bearer token). Create an API key in the Vultr customer portal under Account → API. Enable API access if the page asks.

**Field notes.**

- **Items per page** (`perPage`): Use 1 to 100.
- **Cursor** (`cursor`): Optional cursor from a previous response.

**Operations.** List instances (GET /instances), List regions (GET /regions), List plans (GET /plans).

### Hetzner Cloud

`app.hetzner` · Base URL: `https://api.hetzner.cloud/v1`

**What it does.** List Hetzner Cloud servers, networks, and floating IPs.

**Auth.** Auth: **Hetzner Cloud API token** (sent as Bearer token). Create an API token in the Hetzner Cloud console: open your project, then Security → API tokens. Read-only access is enough for list operations.

**Field notes.**

- **Page** (`page`): Use 1 or more.
- **Items per page** (`perPage`): Use 1 to 50.

**Operations.** List servers (GET /servers), List networks (GET /networks), List floating IPs (GET /floating_ips).

### UpCloud

`app.upcloud` · Base URL: `https://api.upcloud.com/1.3`

**What it does.** List UpCloud servers and zones and read one server by UUID.

**Auth.** Auth: **UpCloud API token** (sent as Bearer token). Create an API token in the UpCloud control panel. UpCloud now documents Bearer token auth; Basic auth with an API user also works in UpCloud, but this node sends a Bearer token.

**Field notes.**

- **Label filter** (`label`): Optional label key or key=value pair. Leave blank to list every server.
- **Server UUID** (`serverId`): UUID from List servers.

**Operations.** List servers (GET /server), Get server (GET /server/{serverId}), List zones (GET /zone).

### Northflank

`app.northflank` · Base URL: `https://api.northflank.com/v1`

**What it does.** List Northflank projects, services, and secret groups by project.

**Auth.** Auth: **Northflank API token** (sent as Bearer token). Create an API token in Northflank account settings. Team and organization tokens work; organization tokens need a team ID in the route if your account requires it.

**Field notes.**

- **Items per page** (`perPage`): Use 1 to 100.
- **Page** (`page`): Use 1 or more.
- **Project ID** (`projectId`): Project ID from List projects.

**Operations.** List projects (GET /projects), List services (GET /projects/{projectId}/services), List secrets (GET /projects/{projectId}/secrets).

### Better Stack

`app.betterstack` · Base URL: `https://uptime.betterstack.com`

**What it does.** Read Better Stack uptime monitors, incidents, and on-call schedules.

**Auth.** Auth: **Better Stack API token** (sent as Bearer token). Create an API token in Better Stack under Settings → API tokens. A team-scoped Uptime token reads that team; a global token reads every team. Monitors and on-call schedules use the v2 API and incidents use the v3 API.

**Field notes.**

- **Monitors per page** (`perPage`): Use 1 to 250.

**Operations.** List monitors (GET /api/v2/monitors), List incidents (GET /api/v3/incidents), List on-call schedules (GET /api/v2/on-calls).

### UptimeRobot

`app.uptimerobot` · Base URL: `https://api.uptimerobot.com/v2`

**What it does.** Read UptimeRobot monitors, alert contacts, and account limits.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **UptimeRobot API key** (`token`): Copy a read-only or main API key from UptimeRobot under Integrations & API → API. The key is sent in the request body as api_key.
- **Monitors per page** (`limit`): Use 1 to 50. Use offset in the API for more pages.

**Operations.** List monitors (POST /getMonitors), List alert contacts (POST /getAlertContacts), Get account details (POST /getAccountDetails).

### Statuspage

`app.statuspage` · Base URL: `https://api.statuspage.io/v1`

**What it does.** List Statuspage pages and incidents, and create new incidents.

**Auth.** Auth: **Statuspage Authorization header** in the `Authorization` header. Create an API key in Statuspage under Manage → API info. The API uses the legacy OAuth prefix, so enter 'OAuth <your-api-key>' here.

**Field notes.**

- **Page ID** (`pageId`): Find it in the page URL on manage.statuspage.io or from List pages.
- **Search text** (`q`): Optional. Matches incident names, status updates, and postmortems.
- **Update message** (`body`): Optional first update shown on the status page.

**Operations.** List pages (GET /pages), List incidents (GET /pages/{pageId}/incidents), Create incident (POST /pages/{pageId}/incidents).

### Healthchecks.io

`app.healthchecks-io` · Base URL: `https://healthchecks.io/api/v3`

**What it does.** Read Healthchecks.io cron checks, pings, and check status.

**Auth.** Auth: **Healthchecks.io API key** in the `X-Api-Key` header. Open a project in Healthchecks.io and copy its API key from Settings → API Access. Send the full read-write key; read-only keys are rejected by API v3.

**Field notes.**

- **Check UUID** (`checkId`): Use a check UUID or unique key from List checks.

**Operations.** List checks (GET /checks/), Get check (GET /checks/{checkId}), List logged pings (GET /checks/{checkId}/pings/).

### Cronitor

`app.cronitor` · Base URL: `https://cronitor.io/api`

**What it does.** Read Cronitor monitors, monitor details, and open issues.

**Auth.** Auth: **Cronitor Authorization header** in the `Authorization` header. Cronitor uses HTTP Basic auth with the API key as the username and an empty password. Enter 'Basic ' followed by base64 of '<API key>:' (for example from a base64 encoder). Create keys under Settings → API with monitor:read and issue:read scopes.

**Field notes.**

- **Page** (`page`): Starts at 1.
- **Items per page** (`pageSize`): Use 1 to 1000.
- **Monitor key** (`monitorKey`): The monitor key from List monitors.
- **Search text** (`search`): Optional. Matches issue and monitor names.

**Operations.** List monitors (GET /monitors), Get monitor (GET /monitors/{monitorKey}), List issues (GET /issues).

### Rollbar

`app.rollbar` · Base URL: `https://api.rollbar.com/api/1`

**What it does.** Read Rollbar error items, projects, and deploys.

**Auth.** Auth: **Rollbar access token** in the `X-Rollbar-Access-Token` header. Create a project or account access token with read scope in Rollbar under Settings → Project Access Tokens or Account Access Tokens. Account tokens can read every project; project tokens read one project.

**Field notes.**

- **Environment** (`environment`): Optional. Filter by environment name.
- **Page** (`page`): Starts at 1. Each page holds up to 100 items.

**Operations.** List items (GET /items/), List projects (GET /projects), List deploys (GET /deploys).

### Bugsnag

`app.bugsnag` · Base URL: `https://api.bugsnag.com`

**What it does.** Read Bugsnag organizations, projects, and project errors.

**Auth.** Auth: **Bugsnag Authorization header** in the `Authorization` header. Create a personal auth token in Bugsnag under My account → Personal auth tokens. Enter it here as 'token <your-auth-token>'. SmartBear-hosted accounts can use a saved HTTP connection for a different host.

**Field notes.**

- **Organizations per page** (`perPage`): Use 1 to 100.
- **Organization ID** (`organizationId`): From List organizations.
- **Project ID** (`projectId`): From List projects.
- **Status** (`status`): Leave blank to use the API default.

**Operations.** List organizations (GET /user/organizations), List projects (GET /organizations/{organizationId}/projects), List project errors (GET /projects/{projectId}/errors).

### updown.io

`app.updown` · Base URL: `https://updown.io/api`

**What it does.** Read updown.io uptime checks and check downtime history.

**Auth.** Auth: **updown.io API key** in the `X-API-Key` header. Copy your API key from updown.io under Settings. A read-only key works for the read operations here.

**Field notes.**

- **Check token** (`checkToken`): The short token from List checks, not your API key.
- **Include metrics** (`metrics`): Adds last-hour performance metrics.
- **Include results** (`results`): Adds detailed results for the last 5 requests.
- **Page** (`page`): Each page holds 100 downtimes.

**Operations.** List checks (GET /checks), Get check (GET /checks/{checkToken}), List downtimes (GET /checks/{checkToken}/downtimes).

### Imgur

`app.imgur` · Base URL: `https://api.imgur.com/3`

**What it does.** Browse Imgur images, search the gallery, and list images on your account.

**Auth.** Auth: **Imgur access token** (sent as Bearer token). Create an application at api.imgur.com/oauth2/addclient and use an OAuth access token.

**Operations.** List gallery images (GET /gallery), Search gallery (GET /gallery/search), Get image (GET /image/{imageId}), List account images (GET /account/me/images).

### Vimeo

`app.vimeo` · Base URL: `https://api.vimeo.com`

**What it does.** Look up your Vimeo account, search videos, and read video details.

**Auth.** Auth: **Vimeo access token** (sent as Bearer token). Create an app at developer.vimeo.com and generate an access token with the scopes you need.

**Operations.** Get my account (GET /me), Search videos (GET /videos), Get video (GET /videos/{videoId}).

### Dailymotion

`app.dailymotion` · Base URL: `https://api.dailymotion.com`

**What it does.** Search public Dailymotion videos and read video and channel details.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Search videos (GET /videos), Get video (GET /video/{videoId}), List channels (GET /channels).

### Giphy

`app.giphy` · Base URL: `https://api.giphy.com/v1`

**What it does.** Search Giphy GIFs, read trending GIFs, and pick a random GIF.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Giphy API key** (`token`): Create a free API key at developers.giphy.com. It is sent as the api_key query parameter.

**Operations.** Search GIFs (GET /gifs/search), Trending GIFs (GET /gifs/trending), Random GIF (GET /gifs/random).

### Unsplash

`app.unsplash` · Base URL: `https://api.unsplash.com`

**What it does.** Search Unsplash photos, get a random photo, and read photo details.

**Auth.** Auth: **Unsplash authorization value** in the `Authorization` header. Use 'Client-ID YOUR_ACCESS_KEY' for an API key, or 'Bearer YOUR_TOKEN' for an OAuth token. Create keys at unsplash.com/developers.

**Operations.** Search photos (GET /search/photos), Random photo (GET /photos/random), Get photo (GET /photos/{photoId}).

### Pexels

`app.pexels` · Base URL: `https://api.pexels.com/v1`

**What it does.** Search Pexels photos, list curated photos, and read photo details.

**Auth.** Auth: **Pexels API key** in the `Authorization` header. Create a free API key at pexels.com/api. Send the key by itself in the Authorization header.

**Operations.** Search photos (GET /search), Curated photos (GET /curated), Get photo (GET /photos/{photoId}).

### Pixabay

`app.pixabay` · Base URL: `https://pixabay.com/api`

**What it does.** Search free Pixabay images and videos by keyword.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Pixabay API key** (`token`): Create a free API key at pixabay.com/api/docs. It is sent as the key query parameter.

**Operations.** Search images (GET /), Search videos (GET /videos/).

### Lorem Picsum Photos

`app.picsum` · Base URL: `https://picsum.photos`

**What it does.** List placeholder photos from Lorem Picsum and read photo details. No API key needed.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** List photos (GET /v2/list), Get photo info (GET /id/{photoId}/info).

### Canva

`app.canva` · Base URL: `https://api.canva.com/rest/v1`

**What it does.** List designs, read one design, and browse folder items in Canva.

**Auth.** Auth: **Canva access token** (sent as Bearer token). Create an integration in the Canva Developer Portal and connect the account with OAuth. Access tokens expire; refresh them in your OAuth flow.

**Field notes.**

- **Continuation token** (`continuation`): Leave blank for the first page, or pass the token from a prior response.

**Operations.** List designs (GET /designs), Get design (GET /designs/{designId}), List folder items (GET /folders/{folderId}/items).

### Typeform

`app.typeform` · Base URL: `https://api.typeform.com`

**What it does.** Read Typeform forms and responses for surveys, quizzes, and intake flows.

**Auth.** Auth: **Typeform personal access token** (sent as Bearer token). Create a personal access token in Typeform account settings under Personal tokens.

**Field notes.**

- **Page size** (`pageSize`): Use 1 to 200.
- **Search text** (`search`): Optional filter on form title.
- **Workspace ID** (`workspaceId`): Optional workspace filter.
- **Since** (`since`): Optional ISO date.
- **Until** (`until`): Optional ISO date.

**Operations.** List forms (GET /forms), Get form (GET /forms/{formId}), List responses (GET /forms/{formId}/responses).

### Jotform

`app.jotform` · Base URL: `https://api.jotform.com`

**What it does.** List Jotform forms and submissions with your Jotform API key.

**Auth.** Auth: **Jotform API key** in the `APIKEY` header. Create an API key under Account settings → API in Jotform.

**Operations.** List forms (GET /user/forms), Get form (GET /form/{formId}), List submissions (GET /form/{formId}/submissions).

### Tally

`app.tally` · Base URL: `https://api.tally.so`

**What it does.** List Tally forms and read form submissions with the Tally API.

**Auth.** Auth: **Tally API key** (sent as Bearer token). Create an API key in Tally under Settings → API keys.

**Operations.** List forms (GET /forms), Get form (GET /forms/{formId}), List submissions (GET /forms/{formId}/submissions).

### Formspree

`app.formspree` · Base URL: `https://formspree.io/api/0`

**What it does.** List Formspree forms and submissions for static sites and landing pages.

**Auth.** Auth: **Formspree API key** (sent as Bearer token). Enable HTTP API in the form settings, then copy the form API key. Form submissions API needs a Professional or Business plan.

**Field notes.**

- **Form hash ID** (`formId`): The 8-character form hash ID from the form endpoint URL.
- **Limit** (`limit`): Up to 200.
- **Since** (`since`): Optional ISO date.

**Operations.** List forms (GET /forms), Get form (GET /forms/{hashid}), List submissions (GET /forms/{hashid}/submissions).

### Webflow

`app.webflow` · Base URL: `https://api.webflow.com/v2`

**What it does.** List Webflow sites, CMS collections, and collection items.

**Auth.** Auth: **Webflow API token** (sent as Bearer token). Create a site API token in Webflow under Site settings → Apps and integrations → API access.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.

**Operations.** List sites (GET /sites), List collections (GET /sites/{siteId}/collections), List collection items (GET /collections/{collectionId}/items).

### Postman

`app.postman` · Base URL: `https://api.getpostman.com`

**What it does.** List Postman collections, environments, and workspaces from your account.

**Auth.** Auth: **Postman API key** in the `X-Api-Key` header. Create an API key in Postman under Account settings → API keys.

**Operations.** List collections (GET /collections), List environments (GET /environments), List workspaces (GET /workspaces).

### Bubble

`app.bubble` · Base URL: `https://your-app.bubbleapps.io`

**What it does.** List, read, and create Bubble app database things through the Data API.

**Auth.** Auth: **Bubble API token** (sent as Bearer token). Generate an API token in Bubble under Settings → API. Enable the Data API and per-type API access, or requests return 404 or 401. Base URL setting: **App URL**. Your Bubble app URL, for example https://myapp.bubbleapps.io. Use the /version-test prefix for the test database when needed.

**Field notes.**

- **Data type name** (`typename`): The data type name in lowercase with spaces removed.
- **Limit** (`limit`): Bubble returns at most 100 things per call.
- **Cursor** (`cursor`): Start from this item number.
- **Fields (JSON)** (`fields`): Field names and values for the new thing. Expressions like {{ $json.name }} work.

**Operations.** List things (GET /api/1.1/obj/{typename}), Get thing (GET /api/1.1/obj/{typename}/{thingId}), Create thing (POST /api/1.1/obj/{typename}).
