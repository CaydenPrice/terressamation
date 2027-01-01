# Service setup guide

This guide shows how to connect each Terressamation integration node to its service: where to get an API key, token, or app-specific password, which scopes or permissions to grant, and what to enter in the node settings.

It covers all 31 app and integration nodes, the built-in Slack and Discord webhook nodes, and custom API nodes.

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
