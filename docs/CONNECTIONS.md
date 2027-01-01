# Service setup guide

This guide shows how to connect each Terressamation integration node to its service: where to get an API key, token, or app-specific password, which scopes or permissions to grant, and what to enter in the node settings.

It covers all 352 app and integration nodes, the built-in Slack and Discord webhook nodes, and custom API nodes.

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
- **Exports are scrubbed, not a guarantee.** Terressamation JSON, n8n JSON, and template exports remove secret-named and look-alike fields (such as `token`, `password`, `apiKey`, `authKey`, `clientKey`, `passphrase`, and similar names), sensitive header and query rows, Slack and Discord webhook URLs anywhere in text, URL usernames, passwords, and sensitive query values in free text, literal `key=value` secrets outside Code steps, and literal secrets found in custom API node header, query, and body templates. Code steps and other free-text fields can still contain secrets that no scrubber can detect, so the Builder scans each export before download and asks for confirmation when it finds likely secrets. Review every export before sharing it, and use saved Connections for secrets instead of typing them into nodes.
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

Webhook URLs are bearer secrets: anyone with the URL can post to that channel. Exports scrub Slack and Discord webhook URLs where they are recognized, and the Builder warns before download when free text still looks like a secret. Review exports before sharing them, and remove the webhook in the Slack app settings if it leaks.

### Discord

Node: `action.discord`. Auth: **Discord webhook URL**. No token field.

1. In Discord, open **Server Settings → Integrations → Webhooks** and click **New Webhook** (or **Create Webhook**).
2. Pick the channel, give the webhook a name, and click **Copy Webhook URL** (`https://discord.com/api/webhooks/...`).
3. Paste it into the node's **Discord webhook URL** field. Set **Message** (the default uses `{{ $json.summary }}`) and optionally a **Bot name**.
4. Save. Discord webhooks post directly to the chosen channel.

Keep the webhook URL private. Anyone with it can post to that channel. Exports scrub Slack and Discord webhook URLs where recognized, and the Builder warns before download when free text still looks like it holds a secret. Review exports before sharing them. Delete and recreate the webhook if it leaks.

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

These settings hold your secret values. You cannot use `token`, `username`, `password`, `__proto__`, `constructor`, or `prototype` as custom field keys. The node definition itself should contain no secret; secrets live in each node's settings in the workflow. Secret-named fields, sensitive header and query rows, sensitive URL values, and detectable literal secrets in `customDef` header, query, and body templates are scrubbed from Terressamation JSON, n8n JSON, and template exports. Other free-text template values and notes are exported as written, though recognizable secrets in them are scrubbed and the Builder warns before download when free text still looks secret. Keep literal secrets out of node definitions, URLs, and body templates.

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
- **Never put secrets in exports or screenshots.** Secret-named and look-alike fields, sensitive header and query rows, webhook URLs, URL credentials, and literal `key=value` secrets outside Code steps are scrubbed from exports. The Builder also warns before download when free-text fields such as Code, notes, or prompts still look like they hold a secret. Check a downloaded workflow before sharing it, and prefer Connections or node auth fields over pasting keys into notes or templates.
- **Prefer the server edition for real credentials.** The server edition encrypts saved Connections and keeps data off shared browser profiles. The browser edition keeps everything in this browser's local storage; avoid production keys on shared computers.
- **Revoke on a leak.** If a token or webhook URL leaks, revoke or regenerate it at the provider first, then update your workflows. Deleting a workflow does not revoke keys at the provider.
- **Watch your logs.** Run history can contain API responses. Avoid storing full secrets in variable values or notes, and clear old runs if they contain sensitive data.

## More app integration setup

### Tavily Web Search

`app.tavily` · Base URL: `https://api.tavily.com`

**What it does.** Search the web and get short results that AI steps can read.

**How to use.** 1. Add the Tavily Web Search node from the palette. 2. Pick an operation. 3. Get your tavily api key from your Tavily Web Search account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Slack Bot node from the palette. 2. Pick an operation. 3. Get your slack bot token from your Slack Bot account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Slack bot token** (sent as Bearer token). Install a Slack app in your workspace and copy its Bot User OAuth Token from OAuth & Permissions. Add the chat:write, channels:read, and users:read.email scopes.

**Field notes.**

- **Channel ID** (`channel`): Channel ID or name the bot can post to. Use List channels to find it.

**Operations.** Send message (POST /chat.postMessage), List channels (GET /conversations.list), Find user by email (GET /users.lookupByEmail).

### Discord Bot

`app.discord-bot` · Base URL: `https://discord.com/api/v10`

**What it does.** List Discord servers and channels, read the bot user, and send channel messages.

**How to use.** 1. Add the Discord Bot node from the palette. 2. Pick an operation. 3. Get your authorization header value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Authorization header value** in the `Authorization` header. Enter "Bot " (with the space) then your bot token from the Discord Developer Portal Bot page. Discord expects the word Bot before the token.

**Field notes.**

- **Server ID** (`guildId`): Right-click a server in Discord with Developer Mode on and choose Copy Server ID.
- **Channel ID** (`channelId`): Right-click a channel in Discord with Developer Mode on and choose Copy Channel ID.

**Operations.** Get bot user (GET /users/@me), List servers (GET /users/@me/guilds), List server channels (GET /guilds/{guildId}/channels), Send channel message (POST /channels/{channelId}/messages).

### Mattermost

`app.mattermost` · Base URL: `https://your-mattermost.example.com`

**What it does.** Post messages and list channels and users on your Mattermost team chat server.

**How to use.** 1. Add the Mattermost node from the palette. 2. Pick an operation. 3. Get your mattermost access token from your Mattermost account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Mattermost access token** (sent as Bearer token). Use a personal access token from Profile → Security → Personal access tokens, or a bot access token. Base URL setting: **Mattermost URL**. Your Mattermost site URL, for example https://chat.example.com. Requests fail until you set it.

**Field notes.**

- **Channel ID** (`channelId`): Use List channels to find a channel ID.
- **Team ID** (`teamId`): The team ID from the Mattermost URL or Team Settings.

**Operations.** Create post (POST /api/v4/posts), List public channels (GET /api/v4/teams/{teamId}/channels), List users (GET /api/v4/users).

### Zulip

`app.zulip` · Base URL: `https://your-domain.zulipchat.com`

**What it does.** Send Zulip channel messages and list users and channels with a bot email and API key.

**How to use.** 1. Add the Zulip node from the palette. 2. Pick an operation. 3. Enter your bot email and api key, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Bot email** and **API key**. Use a bot email address and its API key from Personal settings → Bots → Manage bot, or a user email and API key from Account & privacy. Base URL setting: **Zulip site URL**. Your Zulip organization URL, for example https://acme.zulipchat.com. Requests fail until you set it.

**Operations.** Send channel message (POST /api/v1/messages), List users (GET /api/v1/users), List channels (GET /api/v1/streams).

### Rocket.Chat

`app.rocketchat` · Base URL: `https://your-rocketchat.example.com`

**What it does.** Post messages and list channels and users in a Rocket.Chat workspace.

**How to use.** 1. Add the Rocket.Chat node from the palette. 2. Pick an operation. 3. Get your rocket.chat oauth2 access token from your Rocket.Chat account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Rocket.Chat OAuth2 access token** (sent as Bearer token). Use an OAuth2 access token from a Rocket.Chat OAuth app (sent as Authorization: Bearer). Personal access tokens that send X-Auth-Token and X-User-Id headers are not supported by the one-token auth field yet; use the HTTP Request node for those. Base URL setting: **Rocket.Chat URL**. Your workspace URL, for example https://chat.example.com. Requests fail until you set it.

**Operations.** Post message (POST /api/v1/chat.postMessage), List channels (GET /api/v1/channels.list), List users (GET /api/v1/users.list).

### Basecamp

`app.basecamp` · Base URL: `https://3.basecampapi.com/{accountId}`

**What it does.** List Basecamp projects and to-do lists, and create to-dos in a project.

**How to use.** 1. Add the Basecamp node from the palette. 2. Pick an operation. 3. Get your basecamp access token from your Basecamp account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Basecamp access token** (sent as Bearer token). Create a Launchpad OAuth app at launchpad.37signals.com/integrations, finish the OAuth flow, and paste the access token here.

**Field notes.**

- **Account ID** (`accountId`): The numeric account ID in your Basecamp URL, for example 1234567.
- **Project ID** (`projectId`): The project (bucket) ID from List projects or the project URL.
- **To-do list ID** (`todolistId`): Use List to-do lists to find the list ID.

**Operations.** List projects (GET /projects.json), List to-do lists (GET /buckets/{projectId}/todolists.json), Create to-do (POST /buckets/{projectId}/todolists/{todolistId}/todos.json).

### Wrike

`app.wrike` · Base URL: `https://www.wrike.com/api/v4`

**What it does.** List Wrike folders and tasks, and create a task inside a folder.

**How to use.** 1. Add the Wrike node from the palette. 2. Pick an operation. 3. Get your wrike permanent access token from your Wrike account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Wrike permanent access token** (sent as Bearer token). Create a permanent access token in Wrike → Apps & Integrations → API, or use an OAuth2 access token. Base URL setting: **API URL**. Use https://www.wrike.com/api/v4, https://app-eu.wrike.com/api/v4, or https://app-us2.wrike.com/api/v4 for your region.

**Field notes.**

- **Folder ID** (`folderId`): Use List folders, or the folder ID from the Wrike URL.

**Operations.** List folders (GET /folders), List tasks (GET /tasks), Create task (POST /folders/{folderId}/tasks).

### Smartsheet

`app.smartsheet` · Base URL: `https://api.smartsheet.com/2.0`

**What it does.** List Smartsheet sheets and rows, and add a row with cells to a sheet.

**How to use.** 1. Add the Smartsheet node from the palette. 2. Pick an operation. 3. Get your smartsheet api token from your Smartsheet account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Smartsheet API token** (sent as Bearer token). Generate an API access token in Smartsheet → Personal Settings → API Access, then paste it here.

**Field notes.**

- **Sheet ID** (`sheetId`): The numeric sheet ID from List sheets or the sheet URL.
- **Cells (JSON array)** (`cells`): A JSON array of cell objects with columnId and value. Find column IDs in the sheet response.

**Operations.** List sheets (GET /sheets), List rows in a sheet (GET /sheets/{sheetId}), Add row (POST /sheets/{sheetId}/rows).

### Coda

`app.coda` · Base URL: `https://coda.io/apis/v1`

**What it does.** List docs, tables, and rows in Coda and insert a new row into a table.

**How to use.** 1. Add the Coda node from the palette. 2. Pick an operation. 3. Get your coda api token from your Coda account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Coda API token** (sent as Bearer token). Create an API token in Coda under Account settings → API settings.

**Field notes.**

- **Cells (JSON array)** (`cells`): Each entry needs a column and a value, for example [{"column":"Name","value":"Ada"}].

**Operations.** List docs (GET /docs), List tables (GET /docs/{docId}/tables), List rows (GET /docs/{docId}/tables/{tableId}/rows), Insert row (POST /docs/{docId}/tables/{tableId}/rows).

### Todoist

`app.todoist` · Base URL: `https://api.todoist.com/api/v1`

**What it does.** List projects and tasks in Todoist, create a task, and close it when done.

**How to use.** 1. Add the Todoist node from the palette. 2. Pick an operation. 3. Get your todoist api token from your Todoist account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Todoist API token** (sent as Bearer token). Find your personal API token in Todoist under Settings → Integrations → Developer.

**Field notes.**

- **Project ID (optional)** (`projectId`): Leave blank to list tasks from every project.

**Operations.** List projects (GET /projects), List tasks (GET /tasks), Create task (POST /tasks), Close task (POST /tasks/{taskId}/close).

### Miro

`app.miro` · Base URL: `https://api.miro.com/v2`

**What it does.** List boards, read a board, create a board, and add a sticky note in Miro.

**How to use.** 1. Add the Miro node from the palette. 2. Pick an operation. 3. Get your miro access token from your Miro account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Miro access token** (sent as Bearer token). Create an access token in Miro under Settings → Integrations → API tokens, or use an OAuth token.

**Operations.** List boards (GET /boards), Get board (GET /boards/{boardId}), Create board (POST /boards), Create sticky note (POST /boards/{boardId}/sticky_notes).

### Figma

`app.figma` · Base URL: `https://api.figma.com/v1`

**What it does.** Read Figma files, list comments on a file, and post a new comment.

**How to use.** 1. Add the Figma node from the palette. 2. Pick an operation. 3. Get your figma personal access token and paste it as the X-Figma-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Figma personal access token** in the `X-Figma-Token` header. Create a personal access token in Figma under Settings → Security → Personal access tokens. Grant file content and comment scopes.

**Field notes.**

- **File key** (`fileKey`): The key in the file link: figma.com/file/<fileKey>/name.

**Operations.** Get file (GET /files/{fileKey}), List comments (GET /files/{fileKey}/comments), Post comment (POST /files/{fileKey}/comments).

### Cal.com

`app.cal-com` · Base URL: `https://api.cal.com/v2`

**What it does.** List event types and bookings, create a booking, and cancel a booking in Cal.com.

**How to use.** 1. Add the Cal.com node from the palette. 2. Pick an operation. 3. Get your cal.com api key from your Cal.com account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Cal.com API key** (sent as Bearer token). Create an API key in Cal.com under Settings → Developer → API keys. Keys usually start with cal_.

**Operations.** List event types (GET /event-types), List bookings (GET /bookings), Create booking (POST /bookings), Cancel booking (POST /bookings/{bookingId}/cancel).

### Eventbrite

`app.eventbrite` · Base URL: `https://eventbriteapi.com/v3`

**What it does.** List events and attendees, read one event, and create a new Eventbrite event.

**How to use.** 1. Add the Eventbrite node from the palette. 2. Pick an operation. 3. Get your eventbrite private token from your Eventbrite account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Eventbrite private token** (sent as Bearer token). Create a private token in Eventbrite under Account settings → Developer → API keys.

**Operations.** List organization events (GET /organizations/{organizationId}/events/), Get event (GET /events/{eventId}/), List attendees (GET /events/{eventId}/attendees/), Create event (POST /organizations/{organizationId}/events/).

### Habitica

`app.habitica` · Base URL: `https://habitica.com/api/v3`

**What it does.** Manage Habitica tasks and scores. Add a saved HTTP header connection with x-api-user, x-api-key, and x-client headers.

**How to use.** 1. Add the Habitica node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Get user (GET /user), List tasks (GET /tasks/user), Create task (POST /tasks/user), Score task (POST /tasks/{taskId}/score/{direction}).

### Toggl

`app.toggl` · Base URL: `https://api.track.toggl.com/api/v9`

**What it does.** List workspaces and time entries, start a time entry, and stop a running timer in Toggl.

**How to use.** 1. Add the Toggl node from the palette. 2. Pick an operation. 3. Enter your api token and password, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API token** and **Password**. Use your Toggl API token as the username and the literal text api_token as the password. Find your token at track.toggl.com under Profile → API token.

**Operations.** List workspaces (GET /me/workspaces), List time entries (GET /me/time_entries), Create time entry (POST /workspaces/{workspaceId}/time_entries), Stop time entry (PATCH /workspaces/{workspaceId}/time_entries/{timeEntryId}/stop).

### SendGrid

`app.sendgrid` · Base URL: `https://api.sendgrid.com`

**What it does.** Send transactional email, list templates, and list sender identities with SendGrid.

**How to use.** 1. Add the SendGrid node from the palette. 2. Pick an operation. 3. Get your sendgrid api key from your SendGrid account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **SendGrid API key** (sent as Bearer token). Create an API key in SendGrid Settings > API Keys with Mail Send and Template Read access.

**Operations.** Send email (POST /v3/mail/send), List templates (GET /v3/templates), List sender identities (GET /v3/senders).

### Mailgun

`app.mailgun` · Base URL: `https://api.mailgun.net/v3/your-domain`

**What it does.** Send email and read delivery events through the Mailgun REST API.

**How to use.** 1. Add the Mailgun node from the palette. 2. Pick an operation. 3. Enter your username and mailgun api key, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Username** and **Mailgun API key**. The username is "api" and the password is your private Mailgun API key. Base URL setting: **Domain URL**. Use your sending domain, for example https://api.mailgun.net/v3/mg.example.com for the US region, or https://api.eu.mailgun.net/v3/mg.example.com for the EU region.

**Operations.** Send email (POST /messages), List delivery events (GET /events).

### Postmark

`app.postmark` · Base URL: `https://api.postmarkapp.com`

**What it does.** Send transactional email and read templates and outbound messages with Postmark.

**How to use.** 1. Add the Postmark node from the palette. 2. Pick an operation. 3. Get your postmark server token and paste it as the X-Postmark-Server-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Postmark server token** in the `X-Postmark-Server-Token` header. Copy the Server API token from a server in your Postmark account.

**Operations.** Send email (POST /email), List templates (GET /templates), List outbound messages (GET /messages/outbound).

### Resend

`app.resend` · Base URL: `https://api.resend.com`

**What it does.** Send email and list domains and sent emails with Resend.

**How to use.** 1. Add the Resend node from the palette. 2. Pick an operation. 3. Get your resend api key from your Resend account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Resend API key** (sent as Bearer token). Create an API key in Resend Dashboard > API Keys. Sending needs a verified domain or the onboarding sender.

**Operations.** Send email (POST /emails), List domains (GET /domains), List sent emails (GET /emails).

### Brevo

`app.brevo` · Base URL: `https://api.brevo.com`

**What it does.** Send transactional email and manage contacts with Brevo (formerly Sendinblue).

**How to use.** 1. Add the Brevo node from the palette. 2. Pick an operation. 3. Get your brevo api key and paste it as the api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Brevo API key** in the `api-key` header. Create an API key in Brevo SMTP & API > API Keys.

**Field notes.**

- **Attributes (JSON)** (`attributes`): Optional contact attributes, for example {"FIRSTNAME":"Ada"}.

**Operations.** Send email (POST /v3/smtp/email), List contacts (GET /v3/contacts), Create contact (POST /v3/contacts).

### Mailchimp

`app.mailchimp` · Base URL: `https://us1.api.mailchimp.com/3.0`

**What it does.** List audiences and campaigns and add subscribers with Mailchimp.

**How to use.** 1. Add the Mailchimp node from the palette. 2. Pick an operation. 3. Enter your username and mailchimp api key, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Username** and **Mailchimp API key**. Mailchimp accepts any username, usually "anystring", with your API key as the password. Base URL setting: **API base URL**. Use your data center, for example https://us1.api.mailchimp.com/3.0. The data center is the part after the dash in your API key.

**Field notes.**

- **Audience ID** (`listId`): The list ID from List audiences or the audience URL in Mailchimp.

**Operations.** List audiences (GET /lists), Add audience member (POST /lists/{listId}/members), List campaigns (GET /campaigns).

### ConvertKit

`app.convertkit` · Base URL: `https://api.convertkit.com/v3`

**What it does.** List subscribers and forms and add subscribers with ConvertKit.

**How to use.** 1. Add the ConvertKit node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **ConvertKit API key** (`token`): Find your API key in ConvertKit Settings > Advanced. It is sent as the api_key query parameter.

**Operations.** List subscribers (GET /subscribers), Add subscriber (POST /subscribers), List forms (GET /forms).

### Klaviyo

`app.klaviyo` · Base URL: `https://a.klaviyo.com`

**What it does.** Read profiles and lists and create profiles with the Klaviyo API.

**How to use.** 1. Add the Klaviyo node from the palette. 2. Pick an operation. 3. Get your authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Authorization value** in the `Authorization` header. Type Klaviyo-API-Key, one space, then your private API key. Requests use API revision 2024-10-15.

**Operations.** List profiles (GET /api/profiles), Create or update profile (POST /api/profiles), List lists (GET /api/lists).

### Customer.io

`app.customerio` · Base URL: `https://track.customer.io`

**What it does.** Identify customers, track events, and read profiles in Customer.io.

**How to use.** 1. Add the Customer.io node from the palette. 2. Pick an operation. 3. Get your customer.io app api key from your Customer.io account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Customer.io App API key** (sent as Bearer token). Create an App API key in Customer.io under Settings → Account Settings → API Credentials. Use the Track API region for your account.

**Field notes.**

- **Event data (JSON)** (`data`): Optional JSON object with event properties.

**Operations.** Create or update customer (PUT /api/v1/customers/{customerId}), Track event (POST /api/v1/customers/{customerId}/events), Get customer (GET /api/v1/customers/{customerId}).

### ActiveCampaign

`app.activecampaign` · Base URL: `https://your-account.api-us1.com`

**What it does.** Manage contacts and read tags in ActiveCampaign.

**How to use.** 1. Add the ActiveCampaign node from the palette. 2. Pick an operation. 3. Get your activecampaign api token and paste it as the Api-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **ActiveCampaign API token** in the `Api-Token` header. Find the API token in ActiveCampaign under Settings → Developer. Base URL setting: **Account API URL**. Find your API URL in ActiveCampaign under Settings → Developer. It looks like https://youraccount.api-us1.com.

**Operations.** List contacts (GET /api/3/contacts), Create contact (POST /api/3/contacts), List tags (GET /api/3/tags).

### Buttondown

`app.buttondown` · Base URL: `https://api.buttondown.email/v1`

**What it does.** Read subscribers, add subscribers, and send newsletters with Buttondown.

**How to use.** 1. Add the Buttondown node from the palette. 2. Pick an operation. 3. Get your buttondown authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Buttondown authorization value** in the `Authorization` header. Find the key in Buttondown under Settings → Programming. Enter the whole header value, starting with 'Token ', for example Token abc123.

**Field notes.**

- **Status** (`status`): Subscriber status such as active, unsubscribed, or all. Leave blank for all.
- **Tags (JSON array)** (`tags`): Optional array of tag strings, for example ["newsletter"].

**Operations.** List subscribers (GET /subscribers), Add subscriber (POST /subscribers), Send email (POST /emails).

### MailerLite

`app.mailerlite` · Base URL: `https://connect.mailerlite.com/api`

**What it does.** List subscribers, add subscribers, and read groups in MailerLite.

**How to use.** 1. Add the MailerLite node from the palette. 2. Pick an operation. 3. Get your mailerlite api token from your MailerLite account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **MailerLite API token** (sent as Bearer token). Create an API token in MailerLite under Integrations → API.

**Field notes.**

- **Status** (`status`): Subscriber status, for example active, unsubscribed, bounced, or junk.

**Operations.** List subscribers (GET /subscribers), Add subscriber (POST /subscribers), List groups (GET /groups).

### Mailjet

`app.mailjet` · Base URL: `https://api.mailjet.com`

**What it does.** Send transactional email and list contacts with Mailjet.

**How to use.** 1. Add the Mailjet node from the palette. 2. Pick an operation. 3. Enter your api key and api secret, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API key** and **API secret**. Find the API key and secret in Mailjet under Account → API Key Management.

**Operations.** Send email (POST /v3.1/send), List contacts (GET /v3/REST/contact).

### SparkPost

`app.sparkpost` · Base URL: `https://api.sparkpost.com/api/v1`

**What it does.** Send email and list templates through the SparkPost API.

**How to use.** 1. Add the SparkPost node from the palette. 2. Pick an operation. 3. Get your sparkpost api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **SparkPost API key** in the `Authorization` header. Create an API key in SparkPost under Account → API Keys.

**Operations.** List templates (GET /templates), Send email (POST /transmissions).

### Elastic Email

`app.elasticemail` · Base URL: `https://api.elasticemail.com/v4`

**What it does.** Send email and list contacts with Elastic Email.

**How to use.** 1. Add the Elastic Email node from the palette. 2. Pick an operation. 3. Get your elastic email api key and paste it as the X-ElasticEmail-ApiKey value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Elastic Email API key** in the `X-ElasticEmail-ApiKey` header. Create an API key in Elastic Email under Settings → API Settings.

**Operations.** Send email (POST /emails), List contacts (GET /contacts).

### Loops

`app.loops` · Base URL: `https://app.loops.so/api/v1`

**What it does.** Create and find contacts and list mailing lists with Loops.

**How to use.** 1. Add the Loops node from the palette. 2. Pick an operation. 3. Get your loops api key from your Loops account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Loops API key** (sent as Bearer token). Create an API key in Loops under Settings → API.

**Operations.** Create contact (POST /contacts/create), Find contact (GET /contacts/find), List mailing lists (GET /lists).

### Pipedrive

`app.pipedrive` · Base URL: `https://{companyDomain}.pipedrive.com/api/v2`

**What it does.** List and create deals, and list people in your Pipedrive CRM.

**How to use.** 1. Add the Pipedrive node from the palette. 2. Pick an operation. 3. Get your pipedrive api token and paste it as the x-api-token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Pipedrive API token** in the `x-api-token` header. Find your API token in Pipedrive under Company settings → Personal preferences → API.

**Field notes.**

- **Company domain** (`companyDomain`): The part before .pipedrive.com in your Pipedrive address, for example acme.
- **Max results** (`limit`): Use 1 to 500.

**Operations.** List deals (GET /deals), Create deal (POST /deals), List people (GET /persons).

### Zoho CRM

`app.zoho-crm` · Base URL: `https://www.zohoapis.com/crm/v2`

**What it does.** List and create leads and contacts in Zoho CRM.

**How to use.** 1. Add the Zoho CRM node from the palette. 2. Pick an operation. 3. Get your zoho authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Zoho authorization value** in the `Authorization` header. Paste the full Authorization header value from your Zoho OAuth flow, for example Zoho-oauthtoken 1000.abc. Access tokens expire after about an hour. For accounts in the EU, India, or China, change the base URL in a saved HTTP connection or use an expression.

**Field notes.**

- **Max results** (`perPage`): Use 1 to 200.

**Operations.** List leads (GET /Leads), Create lead (POST /Leads), List contacts (GET /Contacts), Create contact (POST /Contacts).

### Salesflare

`app.salesflare` · Base URL: `https://api.salesflare.com`

**What it does.** List and create contacts, accounts, and opportunities in Salesflare.

**How to use.** 1. Add the Salesflare node from the palette. 2. Pick an operation. 3. Get your salesflare api key from your Salesflare account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Salesflare API key** (sent as Bearer token). Create an API key in Salesflare under Settings → API keys. Send it as a Bearer token.

**Operations.** List contacts (GET /contacts), Create contact (POST /contacts), List opportunities (GET /opportunities), List accounts (GET /accounts).

### Attio

`app.attio` · Base URL: `https://api.attio.com/v2`

**What it does.** Query and create records for people, companies, or custom objects in Attio.

**How to use.** 1. Add the Attio node from the palette. 2. Pick an operation. 3. Get your attio api key from your Attio account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Attio API key** (sent as Bearer token). Generate a workspace access token in Attio under Developers → New access token.

**Field notes.**

- **Object slug** (`object`): people, companies, deals, or a custom object slug.
- **Values (JSON)** (`values`): Attribute values for the new record, as a JSON object.

**Operations.** Query records (POST /objects/{object}/records/query), Create record (POST /objects/{object}/records), List people (POST /objects/people/records/query), List companies (POST /objects/companies/records/query).

### Copper

`app.copper` · Base URL: `https://api.copper.com/developer_api/v1`

**What it does.** Search and create people and companies in Copper CRM.

**How to use.** 1. Add the Copper node from the palette. 2. Pick an operation. 3. Get your copper api key and paste it as the X-PW-AccessToken value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Copper API key** in the `X-PW-AccessToken` header. Generate an API key in Copper under System settings → API Keys. Copper also requires X-PW-UserEmail (the token owner email). To send it, add a saved HTTP connection with an X-PW-UserEmail header, or test the token with email optional.

**Operations.** Search people (POST /people/search), Create person (POST /people), Search companies (POST /companies/search), Create company (POST /companies).

### Freshsales

`app.freshsales` · Base URL: `https://your-domain.myfreshworks.com/crm/sales/api`

**What it does.** Read and create contacts in Freshsales (Freshworks CRM).

**How to use.** 1. Add the Freshsales node from the palette. 2. Pick an operation. 3. Get your freshsales authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Freshsales authorization value** in the `Authorization` header. Paste the full Authorization header value: Token token=<your API key>. Find the key under Profile Settings → API Settings. Older accounts may use the classic freshsales.io base URL. Base URL setting: **Bundle URL**. Your Freshsales API base URL, for example https://acme.myfreshworks.com/crm/sales/api (classic: https://acme.freshsales.io/api).

**Field notes.**

- **View ID** (`viewId`): Freshsales lists contacts by saved view. Find view IDs with List contact views or in the CRM URL.

**Operations.** List contacts in view (GET /contacts/view/{viewId}), List contact views (GET /contacts/filters), Get contact (GET /contacts/{contactId}), Create contact (POST /contacts).

### Teamleader

`app.teamleader` · Base URL: `https://api.focus.teamleader.eu`

**What it does.** List contacts, companies, and deals in Teamleader Focus.

**How to use.** 1. Add the Teamleader node from the palette. 2. Pick an operation. 3. Get your teamleader access token from your Teamleader account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Teamleader access token** (sent as Bearer token). Create an OAuth 2.0 token in the Teamleader Focus developer portal with contacts, companies, and deals scopes. Tokens expire after about an hour.

**Operations.** List contacts (POST /contacts.list), List companies (POST /companies.list), List deals (POST /deals.list).

### Capsule CRM

`app.capsule` · Base URL: `https://api.capsulecrm.com/api/v2`

**What it does.** List, search, and create parties and opportunities in Capsule CRM.

**How to use.** 1. Add the Capsule CRM node from the palette. 2. Pick an operation. 3. Get your capsule api token from your Capsule CRM account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Intercom node from the palette. 2. Pick an operation. 3. Get your intercom access token from your Intercom account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Intercom access token** (sent as Bearer token). Create a private app or OAuth access token in the Intercom Developer Hub with contacts and conversations scopes.

**Field notes.**

- **Admin ID** (`adminId`): Teammate ID that authors the reply.

**Operations.** List contacts (GET /contacts), Create contact (POST /contacts), List conversations (GET /conversations), Reply to conversation (POST /conversations/{conversationId}/reply).

### Help Scout

`app.help-scout` · Base URL: `https://api.helpscout.net`

**What it does.** Read and create conversations and list customers in Help Scout inboxes.

**How to use.** 1. Add the Help Scout node from the palette. 2. Pick an operation. 3. Get your help scout oauth token from your Help Scout account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Help Scout OAuth token** (sent as Bearer token). Create an OAuth 2 app under Your Profile → My apps in Help Scout and exchange its client ID and secret for a bearer token valid for two days.

**Field notes.**

- **Mailbox ID** (`mailboxId`): Numeric ID of the Help Scout inbox.

**Operations.** List conversations (GET /v3/conversations), Create conversation (POST /v2/conversations), List customers (GET /v2/customers).

### Freshdesk

`app.freshdesk` · Base URL: `https://your-domain.freshdesk.com`

**What it does.** List and create support tickets and list contacts in Freshdesk.

**How to use.** 1. Add the Freshdesk node from the palette. 2. Pick an operation. 3. Enter your api key and dummy password, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API key** and **Dummy password**. Use your personal Freshdesk API key as the username and any non-empty value such as X as the password. Base URL setting: **Freshdesk URL**. Your Freshdesk portal URL, for example https://acme.freshdesk.com. Use the address shown in your browser when you are signed in.

**Field notes.**

- **Priority** (`priority`): 1 Low, 2 Medium, 3 High, 4 Urgent.
- **Status** (`status`): 2 Open, 3 Pending, 4 Resolved, 5 Closed.

**Operations.** List tickets (GET /api/v2/tickets), Create ticket (POST /api/v2/tickets), List contacts (GET /api/v2/contacts).

### Gorgias

`app.gorgias` · Base URL: `https://yourdomain.gorgias.com`

**What it does.** List and create support tickets and list customers in Gorgias.

**How to use.** 1. Add the Gorgias node from the palette. 2. Pick an operation. 3. Enter your account email and api key, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Account email** and **API key**. Use the email address on your Gorgias account and an API key from Settings → REST API. Base URL setting: **Gorgias URL**. Your Gorgias helpdesk URL, for example https://acme.gorgias.com. You can copy the base API URL from Settings → REST API.

**Operations.** List tickets (GET /api/tickets), Create ticket (POST /api/tickets), List customers (GET /api/customers).

### Crisp

`app.crisp` · Base URL: `https://api.crisp.chat/v1`

**What it does.** List Crisp website conversations and send messages in a conversation.

**How to use.** 1. Add the Crisp node from the palette. 2. Pick an operation. 3. Enter your token identifier and token key, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Token identifier** and **Token key**. Use a Website Token identifier and key from Crisp Settings → Workspace → Advanced configuration → REST API tokens.

**Field notes.**

- **Website ID** (`websiteId`): Find the website ID in the Crisp workspace settings for the website you want to reach.
- **Per page** (`perPage`): Use a value from 20 to 50.
- **Session ID** (`sessionId`): The conversation session identifier from List conversations.

**Operations.** List conversations (GET /website/{websiteId}/conversations/{page}), Send message (POST /website/{websiteId}/conversation/{sessionId}/message).

### Zoho Desk

`app.zoho-desk` · Base URL: `https://desk.zoho.com/api/v1`

**What it does.** List and create support tickets and list contacts in Zoho Desk.

**How to use.** 1. Add the Zoho Desk node from the palette. 2. Pick an operation. 3. Get your zoho desk oauth token from your Zoho Desk account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Zoho Desk OAuth token** (sent as Bearer token). Create an OAuth app or Self Client in the Zoho API Console with Desk.tickets.READ, Desk.tickets.CREATE, Desk.contacts.READ, and Desk.basic.READ scopes. Base URL setting: **API base URL**. Use your Zoho Desk data-centre URL when your account is outside the US, for example https://desk.zoho.eu/api/v1.

**Field notes.**

- **Organization ID** (`orgId`): Find your orgId in Zoho Desk Setup → Developer Space → API. The node sends it as the orgId query parameter; if your account requires the orgId header, add it in a saved connection.

**Operations.** List tickets (GET /tickets), Create ticket (POST /tickets), List contacts (GET /contacts).

### Front

`app.front` · Base URL: `https://api2.frontapp.com`

**What it does.** List Front conversations and contacts and send messages from a Front channel.

**How to use.** 1. Add the Front node from the palette. 2. Pick an operation. 3. Get your front api token from your Front account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Front API token** (sent as Bearer token). Create an API token in Front under Settings → Developers → API tokens, or use an OAuth access token.

**Field notes.**

- **Channel ID** (`channelId`): Sending channel ID or channel address alias.
- **Author ID** (`authorId`): Optional teammate ID to send on behalf of.

**Operations.** List conversations (GET /conversations), List contacts (GET /contacts), Send message (POST /channels/{channelId}/messages).

### Chatwoot

`app.chatwoot` · Base URL: `https://app.chatwoot.com`

**What it does.** List conversations and contacts, and send messages in Chatwoot inboxes.

**How to use.** 1. Add the Chatwoot node from the palette. 2. Pick an operation. 3. Get your api access token and paste it as the api_access_token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API access token** in the `api_access_token` header. Find your API access token in Chatwoot under Profile Settings. Base URL setting: **Chatwoot URL**. Use https://app.chatwoot.com for the cloud service, or your own Chatwoot server URL for a self-hosted install.

**Field notes.**

- **Account ID** (`accountId`): Numeric account ID from your Chatwoot URL or account settings.
- **Private note** (`private`): Turn on to save an internal note instead of replying to the customer.

**Operations.** List conversations (GET /api/v1/accounts/{accountId}/conversations), Send message (POST /api/v1/accounts/{accountId}/conversations/{conversationId}/messages), List contacts (GET /api/v1/accounts/{accountId}/contacts).

### PayPal

`app.paypal` · Base URL: `https://api-m.paypal.com`

**What it does.** List transactions, create orders, and capture approved payments with PayPal.

**How to use.** 1. Add the PayPal node from the palette. 2. Pick an operation. 3. Get your paypal access token from your PayPal account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **PayPal access token** (sent as Bearer token). Get an OAuth 2.0 access token from your PayPal app (client credentials grant) and paste it here. Use a sandbox token with the sandbox base URL while testing.

**Field notes.**

- **Start date (ISO 8601)** (`startDate`): Must include seconds and a timezone. The range can be at most 31 days.
- **Amount** (`amount`): Decimal string, for example 10.00.

**Operations.** List transactions (GET /v1/reporting/transactions), Create order (POST /v2/checkout/orders), Capture order (POST /v2/checkout/orders/{orderId}/capture).

### Square

`app.square` · Base URL: `https://connect.squareup.com`

**What it does.** List and create payments and list customers through the Square API.

**How to use.** 1. Add the Square node from the palette. 2. Pick an operation. 3. Get your square access token from your Square account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the WooCommerce node from the palette. 2. Pick an operation. 3. Enter your consumer key and consumer secret, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Consumer key** and **Consumer secret**. Create a read/write API key in WooCommerce: Settings → Advanced → REST API. The store must use HTTPS. Base URL setting: **Store URL**. Your WordPress site address, for example https://shop.example.com (no trailing slash). Leave blank to use the placeholder; requests fail until it is set.

**Operations.** List orders (GET /wp-json/wc/v3/orders), Get order (GET /wp-json/wc/v3/orders/{orderId}), Create product (POST /wp-json/wc/v3/products).

### BigCommerce

`app.bigcommerce` · Base URL: `https://api.bigcommerce.com/stores/{storeHash}/v3`

**What it does.** List orders and products, and create products in a BigCommerce store.

**How to use.** 1. Add the BigCommerce node from the palette. 2. Pick an operation. 3. Get your bigcommerce api token and paste it as the X-Auth-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **BigCommerce API token** in the `X-Auth-Token` header. Create an API account in BigCommerce: Settings → Advanced settings → API accounts, then copy the OAuth access token.

**Field notes.**

- **Store hash** (`storeHash`): The short code in your store API path, for example abc123 in https://api.bigcommerce.com/stores/abc123/v3.

**Operations.** List orders (GET /orders), List products (GET /catalog/products), Create product (POST /catalog/products).

### Paddle

`app.paddle` · Base URL: `https://api.paddle.com`

**What it does.** List transactions, customers, and subscriptions with the Paddle billing API.

**How to use.** 1. Add the Paddle node from the palette. 2. Pick an operation. 3. Get your paddle api key from your Paddle account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Paddle API key** (sent as Bearer token). Create an API key in Paddle: Developer tools → Authentication → API keys. Use a sandbox key with https://sandbox-api.paddle.com to test.

**Operations.** List transactions (GET /transactions), List customers (GET /customers), List subscriptions (GET /subscriptions).

### Lemon Squeezy

`app.lemon-squeezy` · Base URL: `https://api.lemonsqueezy.com/v1`

**What it does.** List orders and subscriptions, and read one subscription, in Lemon Squeezy.

**How to use.** 1. Add the Lemon Squeezy node from the palette. 2. Pick an operation. 3. Get your lemon squeezy api key from your Lemon Squeezy account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Lemon Squeezy API key** (sent as Bearer token). Create an API key in Lemon Squeezy: Settings → API, then paste it here.

**Operations.** List orders (GET /orders), List subscriptions (GET /subscriptions), Get subscription (GET /subscriptions/{subscriptionId}).

### Gumroad

`app.gumroad` · Base URL: `https://api.gumroad.com/v2`

**What it does.** List sales and products, and read one sale, through the Gumroad API.

**How to use.** 1. Add the Gumroad node from the palette. 2. Pick an operation. 3. Get your gumroad access token from your Gumroad account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Gumroad access token** (sent as Bearer token). Create a token in Gumroad: Settings → Advanced → Applications → Create application, then use the access token.

**Field notes.**

- **After date (YYYY-MM-DD)** (`after`): Only return sales after this date. Leave blank for no limit.
- **Before date (YYYY-MM-DD)** (`before`): Only return sales before this date. Leave blank for no limit.

**Operations.** List sales (GET /sales), Get sale (GET /sales/{saleId}), List products (GET /products).

### Razorpay

`app.razorpay` · Base URL: `https://api.razorpay.com/v1`

**What it does.** List payments and orders, and create payment links, through the Razorpay API.

**How to use.** 1. Add the Razorpay node from the palette. 2. Pick an operation. 3. Enter your key id and key secret, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Key ID** and **Key secret**. Create API keys in the Razorpay dashboard: Account & Settings → API keys. Use test keys while you build.

**Field notes.**

- **Amount (paise)** (`amount`): For example 50000 = ₹500.00.

**Operations.** List payments (GET /payments), List orders (GET /orders), Create payment link (POST /payment_links).

### Mollie

`app.mollie` · Base URL: `https://api.mollie.com/v2`

**What it does.** Create and list payments and customers with the Mollie payments API.

**How to use.** 1. Add the Mollie node from the palette. 2. Pick an operation. 3. Get your mollie api key from your Mollie account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the CoinGecko node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Coin IDs** (`ids`): Comma-separated CoinGecko coin IDs.
- **Currencies** (`vsCurrencies`): Comma-separated currency codes, for example usd,eur.
- **Coins per page** (`perPage`): Use 1 to 250.

**Operations.** Simple price (GET /simple/price), List coin markets (GET /coins/markets), Get coin by ID (GET /coins/{id}).

### CoinMarketCap

`app.coinmarketcap` · Base URL: `https://pro-api.coinmarketcap.com/v1`

**What it does.** Get crypto quotes and market listings from the CoinMarketCap API.

**How to use.** 1. Add the CoinMarketCap node from the palette. 2. Pick an operation. 3. Get your coinmarketcap api key and paste it as the X-CMC_PRO_API_KEY value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **CoinMarketCap API key** in the `X-CMC_PRO_API_KEY` header. Create an API key in your CoinMarketCap developer portal.

**Field notes.**

- **Symbol** (`symbol`): One or more comma-separated symbols, for example BTC,ETH.
- **Max coins** (`limit`): Use 1 to 5000.

**Operations.** Latest quotes (GET /cryptocurrency/quotes/latest), Latest listings (GET /cryptocurrency/listings/latest).

### Binance Market Data

`app.binance` · Base URL: `https://api.binance.com`

**What it does.** Read public Binance prices, tickers, and candles. No API key needed.

**How to use.** 1. Add the Binance Market Data node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Symbol** (`symbol`): Trading pair, for example BTCUSDT or ETHUSDT.
- **Candles** (`limit`): Use 1 to 1000.

**Operations.** Ticker price (GET /api/v3/ticker/price), 24 hour ticker (GET /api/v3/ticker/24hr), Candles (klines) (GET /api/v3/klines).

### Alpha Vantage

`app.alpha-vantage` · Base URL: `https://www.alphavantage.co`

**What it does.** Read stock quotes, daily series, and company facts from Alpha Vantage.

**How to use.** 1. Add the Alpha Vantage node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Alpha Vantage API key** (`token`): Get a free API key at alphavantage.co. Use demo to test with IBM data.
- **Output size** (`outputSize`): compact returns the latest 100 points; full returns up to 20 years.

**Operations.** Global quote (GET /query), Daily time series (GET /query), Company overview (GET /query).

### Finnhub

`app.finnhub` · Base URL: `https://finnhub.io/api/v1`

**What it does.** Get stock quotes, company profiles, and symbol search from Finnhub.

**How to use.** 1. Add the Finnhub node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Finnhub API key** (`token`): Create a free API key in the Finnhub dashboard.

**Operations.** Stock quote (GET /quote), Company profile (GET /stock/profile2), Search symbols (GET /search).

### Frankfurter Rates

`app.frankfurter` · Base URL: `https://api.frankfurter.app`

**What it does.** Convert currencies and read exchange rates from Frankfurter. No API key needed.

**How to use.** 1. Add the Frankfurter Rates node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **From currency** (`from`): Three-letter currency code. Leave blank for EUR.
- **To currencies** (`to`): Comma-separated codes, for example GBP,JPY.

**Operations.** Latest rates (GET /latest), Convert amount (GET /latest), List currencies (GET /currencies).

### Coinbase Rates

`app.coinbase` · Base URL: `https://api.coinbase.com/v2`

**What it does.** Read Coinbase exchange rates, currencies, and spot prices. No API key needed.

**How to use.** 1. Add the Coinbase Rates node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Pair** (`pair`): For example BTC-USD or ETH-USD.

**Operations.** Exchange rates (GET /exchange-rates), List currencies (GET /currencies), Spot price (GET /prices/{pair}/spot).

### Sentry

`app.sentry` · Base URL: `https://sentry.io`

**What it does.** Read Sentry issues, projects, and error events for your apps.

**How to use.** 1. Add the Sentry node from the palette. 2. Pick an operation. 3. Get your sentry auth token from your Sentry account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the PagerDuty node from the palette. 2. Pick an operation. 3. Get your pagerduty api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **PagerDuty API key** in the `Authorization` header. Create an API key in PagerDuty under Integrations → API Access Keys. Enter it here as 'Token token=<key>' so the Authorization header is valid.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Service ID** (`serviceId`): Service ID from List services.

**Operations.** List incidents (GET /incidents), Create incident (POST /incidents), List services (GET /services).

### Opsgenie

`app.opsgenie` · Base URL: `https://api.opsgenie.com/v2`

**What it does.** List and create Opsgenie alerts and read one alert by ID.

**How to use.** 1. Add the Opsgenie node from the palette. 2. Pick an operation. 3. Get your opsgenie api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Vercel node from the palette. 2. Pick an operation. 3. Get your vercel access token from your Vercel account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Vercel access token** (sent as Bearer token). Create an access token in Vercel under Account Settings → Tokens.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Deployment ID** (`deploymentId`): The id or url from List deployments.

**Operations.** List deployments (GET /v6/deployments), List projects (GET /v9/projects), Get deployment (GET /v13/deployments/{deploymentId}).

### Netlify

`app.netlify` · Base URL: `https://api.netlify.com/api/v1`

**What it does.** List Netlify sites and deploys and start a new site build.

**How to use.** 1. Add the Netlify node from the palette. 2. Pick an operation. 3. Get your netlify personal access token from your Netlify account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Netlify personal access token** (sent as Bearer token). Create a personal access token in Netlify under User settings → Applications → Personal access tokens.

**Field notes.**

- **Site ID** (`siteId`): Site ID or API ID from List sites.

**Operations.** List sites (GET /sites), List site deploys (GET /sites/{siteId}/deploys), Start a build (POST /sites/{siteId}/builds).

### Cloudflare

`app.cloudflare` · Base URL: `https://api.cloudflare.com/client/v4`

**What it does.** List Cloudflare zones and DNS records and purge cached files.

**How to use.** 1. Add the Cloudflare node from the palette. 2. Pick an operation. 3. Get your cloudflare api token from your Cloudflare account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Render node from the palette. 2. Pick an operation. 3. Get your render api key from your Render account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Render API key** (sent as Bearer token). Create an API key in the Render Dashboard under Account Settings → API Keys.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Service ID** (`serviceId`): The service ID from List services, for example srv-….

**Operations.** List services (GET /services), List service deploys (GET /services/{serviceId}/deploys), Trigger deploy (POST /services/{serviceId}/deploys).

### DigitalOcean

`app.digitalocean` · Base URL: `https://api.digitalocean.com/v2`

**What it does.** List DigitalOcean droplets, App Platform apps, and domains.

**How to use.** 1. Add the DigitalOcean node from the palette. 2. Pick an operation. 3. Get your digitalocean api token from your DigitalOcean account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **DigitalOcean API token** (sent as Bearer token). Create a personal access token in DigitalOcean under API → Tokens.

**Field notes.**

- **Results per page** (`perPage`): Use 1 to 200.
- **Tag name** (`tag`): Optional tag filter.

**Operations.** List droplets (GET /droplets), List apps (GET /apps), List domains (GET /domains).

### Bitbucket

`app.bitbucket` · Base URL: `https://api.bitbucket.org/2.0`

**What it does.** List repositories, pull requests, and issues in a Bitbucket workspace.

**How to use.** 1. Add the Bitbucket node from the palette. 2. Pick an operation. 3. Enter your bitbucket username and app password, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Bitbucket username** and **App password**. Create an app password in Bitbucket personal settings with repository and issue read access.

**Field notes.**

- **Workspace** (`workspace`): Workspace slug or ID, for example acme.
- **Filter query** (`query`): Bitbucket query language, for example state="new".

**Operations.** List repositories (GET /repositories/{workspace}), List pull requests (GET /repositories/{workspace}/{repoSlug}/pullrequests), List issues (GET /repositories/{workspace}/{repoSlug}/issues).

### Docker Hub

`app.dockerhub` · Base URL: `https://hub.docker.com/v2`

**What it does.** List repositories and tags, and read repository details from Docker Hub.

**How to use.** 1. Add the Docker Hub node from the palette. 2. Pick an operation. 3. Get your docker hub access token from your Docker Hub account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Docker Hub access token** (sent as Bearer token). Create a personal access token in Docker Hub account settings. Public repositories work with a token or a saved connection.

**Field notes.**

- **Namespace** (`namespace`): Docker Hub username or organization name.

**Operations.** List repositories (GET /namespaces/{namespace}/repositories), Get repository (GET /namespaces/{namespace}/repositories/{repository}), List tags (GET /namespaces/{namespace}/repositories/{repository}/tags).

### npm Registry

`app.npm` · Base URL: `https://registry.npmjs.org`

**What it does.** Search public npm packages and read package metadata and version details.

**How to use.** 1. Add the npm Registry node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Package name** (`packageName`): Use the full name, for example react or @types/node. Slashes are URL-encoded automatically.
- **Version or tag** (`version`): A version number such as 19.0.0 or a dist-tag such as latest.

**Operations.** Search packages (GET /-/v1/search), Get package (GET /{packageName}), Get package version (GET /{packageName}/{version}).

### CircleCI

`app.circleci` · Base URL: `https://circleci.com/api/v2`

**What it does.** List project pipelines, read pipeline workflows, and trigger new CircleCI builds.

**How to use.** 1. Add the CircleCI node from the palette. 2. Pick an operation. 3. Get your circleci api token and paste it as the Circle-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **CircleCI API token** in the `Circle-Token` header. Create a personal API token in CircleCI user settings. Project tokens are not supported by API v2.

**Field notes.**

- **Project slug** (`projectSlug`): VCS, organization, and repository, for example gh/acme/web. GitHub App projects use circleci as the VCS and project IDs.

**Operations.** List project pipelines (GET /project/{projectSlug}/pipeline), List pipeline workflows (GET /pipeline/{pipelineId}/workflow), Get workflow (GET /workflow/{workflowId}), Trigger pipeline (POST /project/{projectSlug}/pipeline).

### Buildkite

`app.buildkite` · Base URL: `https://api.buildkite.com/v2`

**What it does.** List Buildkite pipelines and builds, and create a new build for a pipeline.

**How to use.** 1. Add the Buildkite node from the palette. 2. Pick an operation. 3. Get your buildkite api token from your Buildkite account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Buildkite API token** (sent as Bearer token). Create an API access token in Buildkite personal settings with read and build permissions.

**Field notes.**

- **Commit** (`commit`): Commit SHA or ref to build.

**Operations.** List pipelines (GET /organizations/{orgSlug}/pipelines), List builds (GET /organizations/{orgSlug}/pipelines/{pipelineSlug}/builds), Create build (POST /organizations/{orgSlug}/pipelines/{pipelineSlug}/builds).

### Grafana

`app.grafana` · Base URL: `https://your-domain.grafana.net`

**What it does.** Search dashboards, read dashboard details, and list data sources in Grafana.

**How to use.** 1. Add the Grafana node from the palette. 2. Pick an operation. 3. Get your grafana service account token from your Grafana account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Grafana service account token** (sent as Bearer token). Create a service account token in Grafana administration with dashboard and data source read access. Base URL setting: **Grafana URL**. Your Grafana base URL, for example https://acme.grafana.net or https://grafana.example.com.

**Operations.** List dashboards (GET /api/search), Get dashboard (GET /api/dashboards/uid/{dashboardUid}), List data sources (GET /api/datasources).

### Datadog

`app.datadog` · Base URL: `https://api.datadoghq.com`

**What it does.** List Datadog monitors, query events, and list hosts with the Datadog API.

**How to use.** 1. Add the Datadog node from the palette. 2. Pick an operation. 3. Get your datadog api key and paste it as the DD-API-KEY value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Datadog API key** in the `DD-API-KEY` header. Datadog also needs an application key. Add DD-APPLICATION-KEY as a header in a saved HTTP connection and pick that connection here. Base URL setting: **Datadog API URL**. Use https://api.datadoghq.eu for the EU region.

**Field notes.**

- **Group states** (`groupStates`): Comma-separated states.
- **Start time** (`start`): Unix seconds or ISO time. Datadog requires start and end.
- **Filter** (`filter`): Optional text to filter host names.

**Operations.** List monitors (GET /api/v1/monitor), List events (GET /api/v1/events), List hosts (GET /api/v1/hosts).

### SonarCloud

`app.sonarcloud` · Base URL: `https://sonarcloud.io/api`

**What it does.** Search SonarCloud projects, read code measures and issues, and check the quality gate.

**How to use.** 1. Add the SonarCloud node from the palette. 2. Pick an operation. 3. Get your sonarcloud token from your SonarCloud account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **SonarCloud token** (sent as Bearer token). Generate a personal access token in SonarCloud account security settings.

**Field notes.**

- **Metric keys** (`metricKeys`): Comma-separated metric keys.

**Operations.** Search projects and components (GET /components/search), Get component measures (GET /measures/component), Search issues (GET /issues/search), Get quality gate status (GET /qualitygates/project_status).

### Supabase

`app.supabase` · Base URL: `https://your-project.supabase.co`

**What it does.** Read, add, and delete rows in Supabase tables through the REST API.

**How to use.** 1. Add the Supabase node from the palette. 2. Pick an operation. 3. Get your supabase anon or service role key and paste it as the apikey value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Firebase Firestore node from the palette. 2. Pick an operation. 3. Get your google oauth access token from your Firebase Firestore account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Upstash Redis node from the palette. 2. Pick an operation. 3. Get your upstash rest token from your Upstash Redis account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Upstash REST token** (sent as Bearer token). Copy the REST token from the database details page in the Upstash console. Base URL setting: **Database REST URL**. The REST URL from the Upstash console, for example https://us1-merry-cat-12345.upstash.io. Do not include a trailing slash.

**Field notes.**

- **Value** (`value`): A plain text value. Values are URL-encoded.
- **Commands (JSON)** (`commands`): A JSON array of Redis commands. Each command is an array with the command name first.

**Operations.** Get value (GET /get/{key}), Set value (POST /set/{key}/{value}), Delete key (POST /del/{key}), Run commands (pipeline) (POST /pipeline).

### Pinecone

`app.pinecone` · Base URL: `https://your-index.svc.region.pinecone.io`

**What it does.** Query, upsert, and fetch vectors in a Pinecone vector index.

**How to use.** 1. Add the Pinecone node from the palette. 2. Pick an operation. 3. Get your pinecone api key and paste it as the Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Qdrant node from the palette. 2. Pick an operation. 3. Get your qdrant api key and paste it as the api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Qdrant API key** in the `api-key` header. Create an API key in the Qdrant Cloud console. Local instances without auth can add a dummy key. Base URL setting: **Qdrant URL**. Your Qdrant cluster URL, for example https://xyz.cloud.qdrant.io:6333 or http://localhost:6333. Leave blank to use http://localhost:6333.

**Field notes.**

- **Points (JSON)** (`points`): A JSON array of points. Each point needs an id and a vector array.
- **Query vector (JSON)** (`vector`): A JSON array of numbers for the query embedding.
- **Matches to return** (`limit`): How many nearest points to return.

**Operations.** List collections (GET /collections), Upsert points (PUT /collections/{collectionName}/points), Search points (POST /collections/{collectionName}/points/query).

### Weaviate

`app.weaviate` · Base URL: `http://localhost:8080/v1`

**What it does.** Inspect collections and create, read, or delete objects in Weaviate.

**How to use.** 1. Add the Weaviate node from the palette. 2. Pick an operation. 3. Get your weaviate api key from your Weaviate account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Weaviate API key** (sent as Bearer token). Use the API key from Weaviate Cloud, or any saved HTTP connection with an Authorization header for secured clusters. Base URL setting: **Weaviate URL (with /v1)**. Your Weaviate instance URL including /v1, for example https://xyz.weaviate.cloud/v1. For a local instance with no auth, leave this default and add any placeholder token.

**Field notes.**

- **Properties (JSON)** (`properties`): A JSON object with the property values for the new object.

**Operations.** List collections (GET /schema), Create object (POST /objects), Get object (GET /objects/{className}/{id}), Delete object (DELETE /objects/{className}/{id}).

### Convex

`app.convex` · Base URL: `https://your-deployment.convex.cloud`

**What it does.** Call Convex queries, mutations, and actions on your backend deployment.

**How to use.** 1. Add the Convex node from the palette. 2. Pick an operation. 3. Get your convex authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Convex Authorization value** in the `Authorization` header. Paste "Convex <deploy-key>" with a deploy key from Settings → URL & Deploy Key, or "Bearer <token>" with a user token from your auth provider. Base URL setting: **Deployment URL**. Your development or production deployment URL from the Convex dashboard, for example https://acoustic-panther-728.convex.cloud. Do not include /api.

**Field notes.**

- **Function path** (`path`): The Convex function path, for example messages:list.
- **Arguments (JSON)** (`args`): A JSON object with the function arguments.

**Operations.** Run query (POST /api/query), Run mutation (POST /api/mutation), Run action (POST /api/action).

### Typesense

`app.typesense` · Base URL: `http://localhost:8108`

**What it does.** Search, list, index, and delete documents in a Typesense collection.

**How to use.** 1. Add the Typesense node from the palette. 2. Pick an operation. 3. Get your typesense api key and paste it as the X-TYPESENSE-API-KEY value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Meilisearch node from the palette. 2. Pick an operation. 3. Get your meilisearch api key from your Meilisearch account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Meilisearch API key** (sent as Bearer token). Use the master key or a search or write API key from Meilisearch. Base URL setting: **Server URL**. Your Meilisearch URL, for example https://search.example.com. Leave blank for http://localhost:7700.

**Field notes.**

- **Limit** (`limit`): Use 1 to 1000.

**Operations.** List indexes (GET /indexes), Search an index (GET /indexes/{indexUid}/search), Add documents (POST /indexes/{indexUid}/documents), Delete document (DELETE /indexes/{indexUid}/documents/{documentId}).

### ClickHouse

`app.clickhouse` · Base URL: `http://localhost:8123`

**What it does.** Run SQL queries and commands on a ClickHouse HTTP endpoint.

**How to use.** 1. Add the ClickHouse node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings. Base URL setting: **Server URL**. Your ClickHouse HTTP URL, for example https://abc.clickhouse.cloud:8443. Leave blank for http://localhost:8123.

**Field notes.**

- **Password** (`password`): Optional. The password is sent as a query parameter for the HTTP API. Prefer connections with a saved header on shared servers.

**Operations.** Run SELECT query (GET /), List tables (GET /), Run SQL command (POST /).

### Directus

`app.directus` · Base URL: `http://localhost:8055`

**What it does.** Read and write items in Directus collections through the REST API.

**How to use.** 1. Add the Directus node from the palette. 2. Pick an operation. 3. Get your directus static token from your Directus account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Directus static token** (sent as Bearer token). Create a static token for a Directus user or role with access to the collection. Base URL setting: **Directus URL**. Your Directus server URL, for example https://cms.example.com. Leave blank for http://localhost:8055.

**Operations.** List items (GET /items/{collection}), Get item (GET /items/{collection}/{itemId}), Create item (POST /items/{collection}), Update item (PATCH /items/{collection}/{itemId}), Delete item (DELETE /items/{collection}/{itemId}).

### Elasticsearch

`app.elasticsearch` · Base URL: `http://localhost:9200`

**What it does.** Search, index, and fetch documents on an Elasticsearch cluster.

**How to use.** 1. Add the Elasticsearch node from the palette. 2. Pick an operation. 3. Enter your username and password, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Username** and **Password**. Use your Elasticsearch username and password, or the API key as the password. Base URL setting: **Elasticsearch URL**. Your Elasticsearch or Elastic Cloud URL, for example https://abc.es.us-east-1.aws.found.io:9243. Leave blank for http://localhost:9200.

**Operations.** Search an index (POST /{index}/_search), Get document (GET /{index}/_doc/{docId}), Index document (POST /{index}/_doc), Cluster health (GET /_cluster/health).

### Baserow

`app.baserow` · Base URL: `https://api.baserow.io`

**What it does.** List, create, and delete rows in a Baserow database table.

**How to use.** 1. Add the Baserow node from the palette. 2. Pick an operation. 3. Get your baserow token header and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Baserow token header** in the `Authorization` header. Baserow database tokens use the header value "Token YOUR_TOKEN". Paste the whole value, including Token. Base URL setting: **Baserow URL**. Use https://api.baserow.io for Baserow Cloud, or your own server URL. Leave blank for https://api.baserow.io.

**Operations.** List rows (GET /api/database/rows/table/{tableId}/), Create row (POST /api/database/rows/table/{tableId}/), List fields (GET /api/database/fields/table/{tableId}/), Delete row (DELETE /api/database/rows/table/{tableId}/{rowId}/).

### NocoDB

`app.nocodb` · Base URL: `https://app.nocodb.com`

**What it does.** List, create, update, and delete records in NocoDB tables.

**How to use.** 1. Add the NocoDB node from the palette. 2. Pick an operation. 3. Get your nocodb api token and paste it as the xc-token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **NocoDB API token** in the `xc-token` header. Create an API token in NocoDB account settings. The v2 REST API is used here. Base URL setting: **NocoDB URL**. Use https://app.nocodb.com for NocoDB Cloud, or your self-hosted URL. Leave blank for https://app.nocodb.com.

**Operations.** List records (GET /api/v2/tables/{tableId}/records), Create record (POST /api/v2/tables/{tableId}/records), Update record (PATCH /api/v2/tables/{tableId}/records), Delete record (DELETE /api/v2/tables/{tableId}/records).

### CouchDB

`app.couchdb` · Base URL: `http://localhost:5984`

**What it does.** List databases, read documents, and save documents in CouchDB.

**How to use.** 1. Add the CouchDB node from the palette. 2. Pick an operation. 3. Enter your username and password, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Username** and **Password**. Use a CouchDB admin or database user and password. Base URL setting: **CouchDB URL**. Your CouchDB URL, for example https://db.example.com. Leave blank for http://localhost:5984.

**Field notes.**

- **Document (JSON)** (`document`): To update an existing document, include its _rev value.

**Operations.** List databases (GET /_all_dbs), List documents (GET /{db}/_all_docs), Get document (GET /{db}/{docId}), Save document (PUT /{db}/{docId}).

### Google BigQuery

`app.bigquery` · Base URL: `https://bigquery.googleapis.com/bigquery/v2`

**What it does.** Run SQL queries and list datasets or tables in Google BigQuery.

**How to use.** 1. Add the Google BigQuery node from the palette. 2. Pick an operation. 3. Get your google oauth access token from your Google BigQuery account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Google OAuth access token** (sent as Bearer token). Use a Google OAuth 2.0 access token with the BigQuery scope.

**Field notes.**

- **Project ID** (`projectId`): Your Google Cloud project ID.

**Operations.** Run SQL query (POST /projects/{projectId}/queries), List datasets (GET /projects/{projectId}/datasets), List tables (GET /projects/{projectId}/datasets/{datasetId}/tables), Get table (GET /projects/{projectId}/datasets/{datasetId}/tables/{tableId}), Insert rows (POST /projects/{projectId}/datasets/{datasetId}/tables/{tableId}/insertAll).

### Bluesky

`app.bluesky` · Base URL: `https://bsky.social`

**What it does.** Read profiles and timelines, and publish posts on Bluesky.

**How to use.** 1. Add the Bluesky node from the palette. 2. Pick an operation. 3. Get your bluesky access token from your Bluesky account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Bluesky access token** (sent as Bearer token). Create an app password in Bluesky settings and exchange it for an access token with com.atproto.server.createSession, or paste a session access JWT here.

**Field notes.**

- **Posts to return** (`limit`): Use 1 to 100.
- **Post text** (`text`): Keep it within the Bluesky character limit.

**Operations.** Get profile (GET /xrpc/app.bsky.actor.getProfile), Get home timeline (GET /xrpc/app.bsky.feed.getTimeline), Create post (POST /xrpc/com.atproto.repo.createRecord).

### Mastodon

`app.mastodon` · Base URL: `https://mastodon.social`

**What it does.** Post statuses, read your home timeline, and search Mastodon.

**How to use.** 1. Add the Mastodon node from the palette. 2. Pick an operation. 3. Get your mastodon access token from your Mastodon account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Mastodon access token** (sent as Bearer token). Create an application in Preferences → Development on your Mastodon instance and use its access token. Base URL setting: **Instance URL**. Your Mastodon server URL, for example https://mastodon.social. Leave blank to use mastodon.social.

**Field notes.**

- **Posts to return** (`limit`): Use 1 to 40.

**Operations.** Create status (POST /api/v1/statuses), Get home timeline (GET /api/v1/timelines/home), Search (GET /api/v2/search).

### Reddit

`app.reddit` · Base URL: `https://oauth.reddit.com`

**What it does.** Read posts from subreddits and search Reddit with an OAuth token.

**How to use.** 1. Add the Reddit node from the palette. 2. Pick an operation. 3. Get your reddit oauth access token from your Reddit account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Reddit OAuth access token** (sent as Bearer token). Create a Reddit app at reddit.com/prefs/apps and get an OAuth access token with the read scope through the authorization code flow.

**Field notes.**

- **Subreddit** (`subreddit`): Name without r/.
- **Posts to return** (`limit`): Use 1 to 100.

**Operations.** List hot posts (GET /r/{subreddit}/hot), List new posts (GET /r/{subreddit}/new), Search subreddit (GET /r/{subreddit}/search).

### X (Twitter)

`app.x-twitter` · Base URL: `https://api.twitter.com/2`

**What it does.** Look up users, search recent posts, and publish posts on X.

**How to use.** 1. Add the X (Twitter) node from the palette. 2. Pick an operation. 3. Get your x api token from your X (Twitter) account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **X API token** (sent as Bearer token). Create an app in the X developer portal. Read operations accept an app-only bearer token; posting needs a user-context OAuth 2.0 token.

**Field notes.**

- **Username** (`username`): Handle without the @ sign.
- **Max results** (`maxResults`): Use 10 to 100.

**Operations.** Look up user by username (GET /users/by/username/{username}), Search recent posts (GET /tweets/search/recent), Post tweet (POST /tweets).

### YouTube

`app.youtube` · Base URL: `https://www.googleapis.com/youtube/v3`

**What it does.** Search videos, read video details, and look up channels on YouTube.

**How to use.** 1. Add the YouTube node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Twitch node from the palette. 2. Pick an operation. 3. Get your client id and paste it as the Client-Id value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Client ID** in the `Client-Id` header. Twitch also needs an Authorization: Bearer <app access token> header. Save both headers in a Connections HTTP header connection and pick it here, or put the Authorization header in that connection.

**Field notes.**

- **Streamer login** (`userLogin`): Channel login, for example twitch. Leave blank for top streams.
- **Streams to return** (`first`): Use 1 to 100.
- **User logins** (`logins`): One or more comma-separated logins.

**Operations.** List live streams (GET /streams), Get users (GET /users), List top games (GET /games/top).

### Spotify

`app.spotify` · Base URL: `https://api.spotify.com/v1`

**What it does.** Search Spotify, read playlists, and list recently played tracks.

**How to use.** 1. Add the Spotify node from the palette. 2. Pick an operation. 3. Get your spotify access token from your Spotify account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Spotify access token** (sent as Bearer token). Create an app in the Spotify Developer Dashboard and get a user access token with the needed scopes through the authorization code flow.

**Field notes.**

- **Results per type** (`limit`): Use 1 to 50.

**Operations.** Search Spotify (GET /search), Get playlist (GET /playlists/{playlistId}), List recently played (GET /me/player/recently-played).

### DEV Community

`app.devto` · Base URL: `https://dev.to/api`

**What it does.** Read and publish DEV Community articles with your API key.

**How to use.** 1. Add the DEV Community node from the palette. 2. Pick an operation. 3. Get your dev api key and paste it as the api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **DEV API key** in the `api-key` header. Create an API key in dev.to Settings → Extensions → DEV Community API Keys.

**Field notes.**

- **Tag** (`tag`): For example webdev or automation.
- **Author username** (`username`): Leave blank for all authors.
- **Articles to return** (`perPage`): Use 1 to 1000.

**Operations.** List articles (GET /articles), List my articles (GET /articles/me), Create article (POST /articles).

### TMDB

`app.tmdb` · Base URL: `https://api.themoviedb.org/3`

**What it does.** Search movies, read film details, and list weekly trends from The Movie Database.

**How to use.** 1. Add the TMDB node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **TMDB API key** (`token`): Create a free key at themoviedb.org under Settings → API. It is sent as the api_key query parameter on v3 requests.
- **Page** (`page`): Page of results to return.

**Operations.** Search movies (GET /search/movie), Get movie (GET /movie/{movieId}), Trending this week (GET /trending/all/week).

### OMDb

`app.omdb` · Base URL: `https://www.omdbapi.com`

**What it does.** Look up movie and series details by title or IMDb ID from the OMDb API.

**How to use.** 1. Add the OMDb node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **OMDb API key** (`token`): Get a free key at omdbapi.com/apikey.aspx. It is sent as the apikey query parameter.
- **Type** (`type`): Leave blank to search every title type.
- **Page** (`page`): Page of results to return.

**Operations.** Search titles (GET /), Get by IMDb ID (GET /).

### Open Library

`app.open-library` · Base URL: `https://openlibrary.org`

**What it does.** Search books and read work and author details from the free Open Library API.

**How to use.** 1. Add the Open Library node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Results to return** (`limit`): Use 1 to 100.

**Operations.** Search books (GET /search.json), Get work (GET /works/{workId}.json), Get author (GET /authors/{authorId}.json).

### Wikipedia

`app.wikipedia` · Base URL: `https://{language}.wikipedia.org`

**What it does.** Read page summaries, search articles, and pull plain-text extracts from Wikipedia.

**How to use.** 1. Add the Wikipedia node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Language code** (`language`): Two-letter Wikipedia language code, for example en, es, fr, or de.
- **Results to return** (`limit`): Use 1 to 50.

**Operations.** Page summary (GET /api/rest_v1/page/summary/{title}), Search articles (GET /w/api.php), Get page extract (GET /w/api.php).

### Stack Exchange

`app.stackexchange` · Base URL: `https://api.stackexchange.com/2.3`

**What it does.** Search Stack Overflow and other Stack Exchange sites for questions and answers.

**How to use.** 1. Add the Stack Exchange node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Google Books node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Google Books API key** (`token`): Optional API key from Google Cloud Console. It is sent as the key query parameter to raise rate limits.
- **Max results** (`maxResults`): Use 1 to 40.

**Operations.** Search books (GET /volumes), Get volume (GET /volumes/{volumeId}).

### NewsAPI

`app.newsapi` · Base URL: `https://newsapi.org/v2`

**What it does.** Search news articles and pull top headlines by category and country from NewsAPI.

**How to use.** 1. Add the NewsAPI node from the palette. 2. Pick an operation. 3. Get your newsapi key and paste it as the X-Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **NewsAPI key** in the `X-Api-Key` header. Create a free key at newsapi.org. It is sent in the X-Api-Key header.

**Field notes.**

- **Category** (`category`): Pick one category, or leave blank when you use a search query or country.
- **Country code** (`country`): Two-letter country code such as us, gb, or de.
- **Page size** (`pageSize`): Use 1 to 100.

**Operations.** Top headlines (GET /top-headlines), Search all articles (GET /everything), List sources (GET /top-headlines/sources).

### OpenWeatherMap

`app.openweathermap` · Base URL: `https://api.openweathermap.org/data/2.5`

**What it does.** Get current weather and multi-hour forecasts for any city or coordinate pair.

**How to use.** 1. Add the OpenWeatherMap node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the OpenAI API node from the palette. 2. Pick an operation. 3. Get your openai api key from your OpenAI API account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **OpenAI API key** (sent as Bearer token). Create a key at platform.openai.com/api-keys. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Messages (JSON)** (`messages`): A JSON array of chat messages with role and content.
- **Input text** (`input`): Text to turn into an embedding vector.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Create embedding (POST /embeddings).

### Anthropic Claude

`app.anthropic` · Base URL: `https://api.anthropic.com/v1`

**What it does.** Send messages to Claude models with your Anthropic API key and list available models.

**How to use.** 1. Add the Anthropic Claude node from the palette. 2. Pick an operation. 3. Get your anthropic api key and paste it as the x-api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Anthropic API key** in the `x-api-key` header. Create a key in the Claude Console. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **System prompt** (`system`): Optional role and rules sent before the messages.
- **Messages (JSON)** (`messages`): A JSON array of user and assistant messages.

**Operations.** Create message (POST /messages), List models (GET /models).

### Google Gemini

`app.gemini` · Base URL: `https://generativelanguage.googleapis.com/v1beta`

**What it does.** Generate text and embeddings with Gemini models using a Google AI Studio API key.

**How to use.** 1. Add the Google Gemini node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Gemini API key** (`token`): Create a key in Google AI Studio. Sent as the key query parameter and kept in the workflow config; exports strip secrets.

**Operations.** Generate content (POST /models/{model}:generateContent), List models (GET /models), Embed content (POST /models/{model}:embedContent).

### Mistral AI

`app.mistral` · Base URL: `https://api.mistral.ai/v1`

**What it does.** Run chat completions, text embeddings, and model listings with Mistral AI.

**How to use.** 1. Add the Mistral AI node from the palette. 2. Pick an operation. 3. Get your mistral api key from your Mistral AI account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Mistral API key** (sent as Bearer token). Create a key in the Mistral console. Stored in the workflow config; exports strip secrets.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Create embedding (POST /embeddings).

### Cohere

`app.cohere` · Base URL: `https://api.cohere.com`

**What it does.** Generate chat replies and text embeddings with Cohere models using your own API key.

**How to use.** 1. Add the Cohere node from the palette. 2. Pick an operation. 3. Get your cohere api key from your Cohere account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Cohere API key** (sent as Bearer token). Create a key in the Cohere dashboard. Stored in the workflow config; exports strip secrets.

**Operations.** Chat (POST /v2/chat), Embed text (POST /v2/embed), List models (GET /v1/models).

### Groq

`app.groq` · Base URL: `https://api.groq.com/openai/v1`

**What it does.** Run fast chat completions and list models on Groq with an OpenAI-compatible API.

**How to use.** 1. Add the Groq node from the palette. 2. Pick an operation. 3. Get your groq api key from your Groq account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Groq API key** (sent as Bearer token). Create a key in the Groq console. Stored in the workflow config; exports strip secrets.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models).

### Perplexity

`app.perplexity` · Base URL: `https://api.perplexity.ai`

**What it does.** Ask Perplexity models questions and get answers with web-grounded sources.

**How to use.** 1. Add the Perplexity node from the palette. 2. Pick an operation. 3. Get your perplexity api key from your Perplexity account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Perplexity API key** (sent as Bearer token). Create a key in the Perplexity API portal. Stored in the workflow config; exports strip secrets.

**Operations.** Chat completion (POST /chat/completions), List models (GET /orchestrator/v1/models).

### OpenRouter

`app.openrouter` · Base URL: `https://openrouter.ai/api/v1`

**What it does.** Call many AI models through one OpenRouter API key and check key usage.

**How to use.** 1. Add the OpenRouter node from the palette. 2. Pick an operation. 3. Get your openrouter api key from your OpenRouter account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **OpenRouter API key** (sent as Bearer token). Create a key at openrouter.ai/keys. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Model** (`model`): Use a model id from openrouter.ai/models, such as openrouter/free.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Check API key (GET /key).

### Replicate

`app.replicate` · Base URL: `https://api.replicate.com/v1`

**What it does.** Run image, video, audio, and text models hosted on Replicate.

**How to use.** 1. Add the Replicate node from the palette. 2. Pick an operation. 3. Get your replicate api token from your Replicate account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Replicate API token** (sent as Bearer token). Create a token at replicate.com/account/api-tokens.

**Field notes.**

- **Model version** (`version`): Version ID from the model page, or owner/name if the model accepts it.
- **Input (JSON)** (`input`): Model inputs as a JSON object. Each model has its own input fields.

**Operations.** Create prediction (POST /predictions), Get prediction (GET /predictions/{predictionId}), List models (GET /models).

### Hugging Face Hub

`app.huggingface` · Base URL: `https://huggingface.co`

**What it does.** Search models, datasets, and demos on the Hugging Face Hub. No key needed.

**How to use.** 1. Add the Hugging Face Hub node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Search models (GET /api/models), Search datasets (GET /api/datasets), Search Spaces demos (GET /api/spaces).

### ElevenLabs

`app.elevenlabs` · Base URL: `https://api.elevenlabs.io/v1`

**What it does.** List voices and turn text into speech with ElevenLabs.

**How to use.** 1. Add the ElevenLabs node from the palette. 2. Pick an operation. 3. Get your elevenlabs api key and paste it as the xi-api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **ElevenLabs API key** in the `xi-api-key` header. Create an API key in your ElevenLabs profile settings.

**Field notes.**

- **Voice ID** (`voiceId`): Pick a voice ID from List voices. The default is the Rachel voice.
- **Text to speak** (`text`): Use {{ $json.field }} to speak values from earlier steps.
- **Model ID** (`modelId`): Model used for speech generation, for example eleven_multilingual_v2 or eleven_turbo_v2_5.

**Operations.** List voices (GET /voices), List models (GET /models), Text to speech (audio) (POST /text-to-speech/{voiceId}).

### Deepgram

`app.deepgram` · Base URL: `https://api.deepgram.com/v1`

**What it does.** Transcribe audio and read Deepgram projects and balances.

**How to use.** 1. Add the Deepgram node from the palette. 2. Pick an operation. 3. Get your deepgram api key from your Deepgram account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Deepgram API key** (sent as Bearer token). Create an API key in the Deepgram console under API Keys.

**Field notes.**

- **Audio URL** (`url`): A public link to an audio file Deepgram can download.
- **Model** (`model`): Deepgram speech model name, for example nova-2 or nova-3.

**Operations.** List projects (GET /projects), List balances (GET /projects/{projectId}/balances), Transcribe audio URL (POST /listen).

### DeepL

`app.deepl` · Base URL: `https://api-free.deepl.com/v2`

**What it does.** Translate text and check DeepL usage and supported languages.

**How to use.** 1. Add the DeepL node from the palette. 2. Pick an operation. 3. Get your deepl api key and paste it as the DeepL-Auth-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **DeepL API key** in the `DeepL-Auth-Key` header. Find your authentication key in your DeepL account. Free keys end with :fx. Base URL setting: **API URL**. Free keys use https://api-free.deepl.com/v2. DeepL API Pro keys use https://api.deepl.com/v2.

**Field notes.**

- **Target language** (`targetLang`): Language code such as EN, ES, DE, FR, or JA. See List languages for codes.
- **Source language (optional)** (`sourceLang`): Leave blank to let DeepL detect the source language.

**Operations.** Translate text (POST /translate), List languages (GET /languages), Get usage (GET /usage).

### Together AI

`app.together` · Base URL: `https://api.together.xyz/v1`

**What it does.** Run chat and embedding models with the Together AI API.

**How to use.** 1. Add the Together AI node from the palette. 2. Pick an operation. 3. Get your together ai api key from your Together AI account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Together AI API key** (sent as Bearer token). Create an API key in your Together AI account settings.

**Field notes.**

- **Model** (`model`): Use a chat model from the Together AI model list.
- **Embedding model** (`embeddingModel`): Use an embedding model from the Together AI model list.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models), Create embeddings (POST /embeddings).

### Fireworks AI

`app.fireworks` · Base URL: `https://api.fireworks.ai/inference/v1`

**What it does.** Run fast chat models and list models on Fireworks AI.

**How to use.** 1. Add the Fireworks AI node from the palette. 2. Pick an operation. 3. Get your fireworks api key from your Fireworks AI account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Fireworks API key** (sent as Bearer token). Create an API key at fireworks.ai/account/settings/api-keys.

**Field notes.**

- **Model** (`model`): Model path from the Fireworks model library, for example accounts/fireworks/models/…

**Operations.** Chat completion (POST /chat/completions), List models (GET /models).

### DeepInfra

`app.deepinfra` · Base URL: `https://api.deepinfra.com/v1/openai`

**What it does.** Run chat models and list models with the DeepInfra API.

**How to use.** 1. Add the DeepInfra node from the palette. 2. Pick an operation. 3. Get your deepinfra api token from your DeepInfra account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **DeepInfra API token** (sent as Bearer token). Create an API token in the DeepInfra dashboard.

**Field notes.**

- **Model** (`model`): Model name from the DeepInfra model catalog.

**Operations.** Chat completion (POST /chat/completions), List models (GET /models).

### Google Maps

`app.google-maps` · Base URL: `https://maps.googleapis.com/maps/api`

**What it does.** Geocode addresses, find directions, and read elevation from Google Maps.

**How to use.** 1. Add the Google Maps node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Mapbox node from the palette. 2. Pick an operation. 3. Get your mapbox access token from your Mapbox account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Mapbox access token** (sent as Bearer token). Copy an access token from account.mapbox.com. A public token with geocoding and directions scopes is enough for most operations.

**Field notes.**

- **Coordinates** (`coordinates`): Start and end as longitude,latitude pairs separated by ;.

**Operations.** Forward geocode (GET /geocoding/v5/mapbox.places/{searchText}.json), Reverse geocode (GET /geocoding/v5/mapbox.places/{longitude},{latitude}.json), Get directions (GET /directions/v5/mapbox/{profile}/{coordinates}).

### OpenStreetMap Nominatim

`app.nominatim` · Base URL: `https://nominatim.openstreetmap.org`

**What it does.** Search and reverse geocode places with the free OpenStreetMap Nominatim API.

**How to use.** 1. Add the OpenStreetMap Nominatim node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **OSM IDs** (`osmIds`): Comma-separated IDs with type prefix: N for node, W for way, R for relation.

**Operations.** Search places (GET /search), Reverse geocode (GET /reverse), Look up OSM IDs (GET /lookup).

### IPinfo

`app.ipinfo` · Base URL: `https://ipinfo.io`

**What it does.** Look up location, network, and company details for IP addresses.

**How to use.** 1. Add the IPinfo node from the palette. 2. Pick an operation. 3. Get your ipinfo token from your IPinfo account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **IPinfo token** (sent as Bearer token). Copy your token from ipinfo.io/dashboard/token. The free plan includes a monthly lookup limit.

**Field notes.**

- **IP list (JSON array)** (`ips`): A JSON array of IP addresses. The legacy /batch endpoint accepts up to 1,000 entries per request.

**Operations.** Look up an IP (GET /{ip}/json), Token info (GET /json), Batch lookup (POST /batch).

### Geoapify

`app.geoapify` · Base URL: `https://api.geoapify.com`

**What it does.** Geocode addresses, find places by category, and route between points with Geoapify.

**How to use.** 1. Add the Geoapify node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the REST Countries node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Fields** (`fields`): Comma-separated field names. Leave blank for every field.
- **Country code** (`code`): Two or three letter country code, for example FR or FRA.

**Operations.** List all countries (GET /all), Find by name (GET /name/{name}), Find by country code (GET /alpha/{code}).

### OpenRouteService

`app.openrouteservice` · Base URL: `https://api.openrouteservice.org`

**What it does.** Plan routes, search addresses, and build travel-time areas with OpenRouteService.

**How to use.** 1. Add the OpenRouteService node from the palette. 2. Pick an operation. 3. Get your openrouteservice api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **OpenRouteService API key** in the `Authorization` header. The key goes in the Authorization header as-is, with no "Bearer" prefix. Create a free key at openrouteservice.org.

**Field notes.**

- **Coordinates (JSON array)** (`coordinates`): List of [longitude, latitude] pairs, in travel order.
- **Locations (JSON array)** (`locations`): List of [longitude, latitude] points.
- **Range (seconds)** (`range`): Travel time in seconds for each area.

**Operations.** Get directions (POST /v2/directions/{profile}/json), Search addresses (GET /geocode/search), Travel-time area (POST /v2/isochrones/{profile}).

### Sunrise Sunset

`app.sunrise-sunset` · Base URL: `https://api.sunrise-sunset.org`

**What it does.** Get sunrise, sunset, and daylight times for any latitude and longitude. No API key needed.

**How to use.** 1. Add the Sunrise Sunset node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Date** (`date`): Date in YYYY-MM-DD form. Leave blank for today (UTC).
- **Formatted response** (`formatted`): Use 1 for 12-hour text times (for example 6:30:00 AM). Use 0 for ISO 8601 times.

**Operations.** Get sun times (GET /json).

### WeatherAPI

`app.weatherapi` · Base URL: `https://api.weatherapi.com/v1`

**What it does.** Read current weather, forecasts, and city search results from WeatherAPI.com.

**How to use.** 1. Add the WeatherAPI node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Create a free key in the WeatherAPI.com dashboard. The key is sent as the key query parameter.
- **Location** (`location`): City, coordinates, or ZIP code.
- **Days** (`days`): Use 1 to 10 days on most plans.

**Operations.** Current weather (GET /current.json), Forecast (GET /forecast.json), Search locations (GET /search.json).

### Visual Crossing Weather

`app.visual-crossing` · Base URL: `https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services`

**What it does.** Get daily and hourly weather records for a place or date range from Visual Crossing.

**How to use.** 1. Add the Visual Crossing Weather node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the AirNow node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): Create a free AirNow API key at docs.airnowapi.org. It is sent as the API_KEY query parameter.

**Operations.** Forecast by ZIP code (GET /forecast/zipCode/), Current observations by ZIP code (GET /observation/current/zipCode/), Forecast by latitude and longitude (GET /forecast/latLong/).

### NASA Open APIs

`app.nasa` · Base URL: `https://api.nasa.gov`

**What it does.** Read NASA astronomy pictures, Mars rover photos, and near-Earth objects.

**How to use.** 1. Add the NASA Open APIs node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the USGS Earthquakes node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Start time** (`startTime`): Optional ISO date or date and time.
- **End time** (`endTime`): Optional ISO date or date and time.

**Operations.** Search earthquake events (GET /fdsnws/event/1/query), Significant earthquakes this week (GET /earthquakes/feed/v1.0/summary/significant_week.geojson), Magnitude 4.5+ earthquakes today (GET /earthquakes/feed/v1.0/summary/4.5_day.geojson).

### UK Carbon Intensity

`app.carbon-intensity` · Base URL: `https://api.carbonintensity.org.uk`

**What it does.** Read UK electricity carbon intensity, generation mix, and forecasts from the free API.

**How to use.** 1. Add the UK Carbon Intensity node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **From time** (`from`): Use an ISO time ending in Z.

**Operations.** Current carbon intensity (GET /intensity), Current generation mix (GET /generation), 24 hour intensity forecast (GET /intensity/{from}/fw24h).

### IQAir

`app.iqair` · Base URL: `https://api.airvisual.com/v2`

**What it does.** Look up air quality by nearest sensor, city, and country with the IQAir AirVisual API.

**How to use.** 1. Add the IQAir node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Tomorrow.io node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Federal Register node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Search term** (`searchTerm`): Words to find in titles and abstracts. Leave blank to list the latest documents.
- **Results per page** (`perPage`): Use 1 to 100.
- **Page** (`page`): Page number, starting at 1.

**Operations.** Search documents (GET /documents.json), List agencies (GET /agencies.json), Current public inspection documents (GET /public-inspection-documents/current.json).

### Regulations.gov

`app.regulations-gov` · Base URL: `https://api.regulations.gov/v4`

**What it does.** Search federal rulemaking documents and public comments on Regulations.gov.

**How to use.** 1. Add the Regulations.gov node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the World Bank node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Country code** (`country`): ISO 3166-1 alpha-3 code, for example USA or KEN.
- **Indicator code** (`indicator`): For example NY.GDP.MKTP.CD for GDP in current US dollars.
- **Date range** (`date`): Year or range, for example 2020 or 2015:2023.

**Operations.** Country indicator data (GET /country/{country}/indicator/{indicator}), List countries (GET /country), List indicators (GET /indicator).

### UK Police Data

`app.uk-police` · Base URL: `https://data.police.uk/api`

**What it does.** Read UK street-level crime data, police forces, and neighbourhood lists. No API key needed.

**How to use.** 1. Add the UK Police Data node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the US Census node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Congress.gov node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the OpenFEC node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API key** (`token`): DEMO_KEY works for quick tests with low limits. Get a free key at api.data.gov for regular use.
- **Candidate name** (`name`): Optional name to search for.
- **Committee ID** (`committeeId`): Optional FEC committee id to filter filings.

**Operations.** Find candidates (GET /candidates/), Find committees (GET /committees/), List filings (GET /filings/).

### GDELT

`app.gdelt` · Base URL: `https://api.gdeltproject.org/api/v2`

**What it does.** Search global news coverage and geotagged events with the free GDELT 2.0 API. No API key needed.

**How to use.** 1. Add the GDELT node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Twelve Data node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Marketstack node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Polygon.io node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Polygon API key** (`token`): Create an API key in the Polygon.io dashboard. The key is sent as the apiKey query parameter.
- **Adjusted** (`adjusted`): Set to false for unadjusted prices.
- **Max articles** (`limit`): Use 1 to 1000.

**Operations.** Previous close (GET /v2/aggs/ticker/{ticker}/prev), Ticker details (GET /v3/reference/tickers/{ticker}), Market news (GET /v2/reference/news).

### ExchangeRate-API

`app.exchange-rate-api` · Base URL: `https://v6.exchangerate-api.com/v6`

**What it does.** Convert currency and read exchange rates from ExchangeRate-API v6.

**How to use.** 1. Add the ExchangeRate-API node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **ExchangeRate-API key** (`token`): Create a free API key at exchangerate-api.com. The key is part of the request path.
- **Base currency** (`base`): Three-letter currency code.

**Operations.** Latest rates (GET /{key}/latest/{base}), Convert a pair (GET /{key}/pair/{from}/{to}), Historical rates (GET /{key}/history/{base}/{year}/{month}/{day}).

### CurrencyAPI

`app.currencyapi` · Base URL: `https://api.currencyapi.com/v3`

**What it does.** Read live and historical exchange rates and currency lists from CurrencyAPI.

**How to use.** 1. Add the CurrencyAPI node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **CurrencyAPI key** (`token`): Create a free API key in the CurrencyAPI dashboard. The key is sent as the apikey query parameter.
- **Base currency** (`baseCurrency`): Three-letter code. Leave blank to use USD.
- **Date** (`date`): Use YYYY-MM-DD.

**Operations.** Latest rates (GET /latest), List currencies (GET /currencies), Historical rates (GET /historical).

### Open Exchange Rates

`app.open-exchange-rates` · Base URL: `https://openexchangerates.org/api`

**What it does.** Read current and historical currency rates from Open Exchange Rates.

**How to use.** 1. Add the Open Exchange Rates node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the FRED node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Nager.Date node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Country code** (`countryCode`): Two-letter ISO country code, for example US or DE.

**Operations.** Public holidays (GET /PublicHolidays/{year}/{countryCode}), Available countries (GET /AvailableCountries), Long weekends (GET /LongWeekend/{year}/{countryCode}).

### Greenhouse

`app.greenhouse` · Base URL: `https://boards-api.greenhouse.io/v1/boards`

**What it does.** Read published job posts from a public Greenhouse job board.

**How to use.** 1. Add the Greenhouse node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Board token** (`boardToken`): The board token is the last part of the Greenhouse job board URL, for example acme in boards.greenhouse.io/acme.
- **Include job descriptions** (`content`): Adds each job description, departments, and offices to the list.

**Operations.** List jobs (GET /{boardToken}/jobs), Get job (GET /{boardToken}/jobs/{jobId}).

### Lever

`app.lever` · Base URL: `https://api.lever.co/v0`

**What it does.** Read published job postings from a public Lever job board.

**How to use.** 1. Add the Lever node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Company site name** (`company`): The site name is the first part of the Lever job board URL, for example acme in jobs.lever.co/acme. EU accounts use the same path on api.eu.lever.co.

**Operations.** List postings (GET /postings/{company}), Get posting (GET /postings/{company}/{postingId}).

### Workable

`app.workable` · Base URL: `https://{subdomain}.workable.com/spi/v3`

**What it does.** List jobs, read one job, and view candidates in a Workable account.

**How to use.** 1. Add the Workable node from the palette. 2. Pick an operation. 3. Get your workable access token from your Workable account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Workable access token** (sent as Bearer token). Create an API access token in Workable under Settings → Integrations → API and paste it here. The token needs the jobs read scope.

**Field notes.**

- **Account subdomain** (`subdomain`): The part before .workable.com in your Workable address, for example acme for acme.workable.com.
- **Job state** (`state`): Filter by job state: draft, published, closed, or archived. Leave blank to return all states.
- **Limit** (`limit`): Use 1 to 100.

**Operations.** List jobs (GET /jobs), Get job (GET /jobs/{shortcode}), List job candidates (GET /jobs/{shortcode}/candidates).

### Recruitee

`app.recruitee` · Base URL: `https://api.recruitee.com`

**What it does.** List offers, read one offer, and list candidates in a Recruitee company.

**How to use.** 1. Add the Recruitee node from the palette. 2. Pick an operation. 3. Get your recruitee api token from your Recruitee account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Recruitee API token** (sent as Bearer token). Create a personal API token in Recruitee under Company settings → API tokens and paste it here.

**Field notes.**

- **Company ID or subdomain** (`companyId`): Your Recruitee company ID or the company subdomain from your Recruitee address.

**Operations.** List offers (GET /c/{companyId}/offers), Get offer (GET /c/{companyId}/offers/{offerId}), List candidates (GET /c/{companyId}/candidates).

### BambooHR

`app.bamboohr` · Base URL: `https://your-company.bamboohr.com`

**What it does.** Read the employee directory, one employee, and time off requests in BambooHR.

**How to use.** 1. Add the BambooHR node from the palette. 2. Pick an operation. 3. Enter your api key and password, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API key** and **Password**. BambooHR uses HTTP Basic auth with an API key as the username and any password, usually x. Create a key in BambooHR under Account → API Keys. Base URL setting: **Company URL**. Your BambooHR company URL, for example https://acme.bamboohr.com.

**Field notes.**

- **Start date** (`start`): Format YYYY-MM-DD. Requests whose end date falls on or after this day are returned.
- **End date** (`end`): Format YYYY-MM-DD. Requests whose start date falls on or before this day are returned.

**Operations.** Employee directory (GET /api/v1/employees/directory), Get employee (GET /api/v1/employees/{employeeId}), List time off requests (GET /api/v1/time_off/requests).

### Personio

`app.personio` · Base URL: `https://api.personio.de/v1`

**What it does.** List Personio employees, time off periods, and time off types.

**How to use.** 1. Add the Personio node from the palette. 2. Pick an operation. 3. Get your personio access token from your Personio account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Personio access token** (sent as Bearer token). Request a token from POST https://api.personio.de/v1/auth with your client_id and client_secret, or from the v2 token endpoint. Tokens last 24 hours; paste a current token here or use a saved HTTP connection.

**Field notes.**

- **Limit** (`limit`): Use 1 to 200.
- **Start date** (`startDate`): Format YYYY-MM-DD.
- **End date** (`endDate`): Format YYYY-MM-DD.

**Operations.** List employees (GET /company/employees), List time offs (GET /company/time-offs), List time off types (GET /company/time-off-types).

### Factorial

`app.factorial` · Base URL: `https://api.factorialhr.com/api/2026-10-01`

**What it does.** List employees, read one employee, and list time off leaves in Factorial.

**How to use.** 1. Add the Factorial node from the palette. 2. Pick an operation. 3. Get your factorial api key and paste it as the x-api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Factorial API key** in the `x-api-key` header. Create an API key in Factorial under Settings → Integrations and paste it here. For OAuth2, pick a saved HTTP connection with Authorization: Bearer <token> instead. Base URL setting: **API base URL**. Includes the Factorial API version date in the path, for example https://api.factorialhr.com/api/2026-10-01. Update it when Factorial retires the version.

**Operations.** List employees (GET /resources/employees/employees), Get employee (GET /resources/employees/employees/{employeeId}), List leaves (GET /resources/timeoff/leaves).

### SmartRecruiters

`app.smartrecruiters` · Base URL: `https://api.smartrecruiters.com/v1`

**What it does.** Read published job postings from a public SmartRecruiters company board.

**How to use.** 1. Add the SmartRecruiters node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Company identifier** (`companyIdentifier`): The company identifier from the careers URL, for example acme in jobs.smartrecruiters.com/acme.
- **Limit** (`limit`): Use 1 to 100.

**Operations.** List postings (GET /companies/{companyIdentifier}/postings), Get posting (GET /companies/{companyIdentifier}/postings/{postingId}).

### DocuSign

`app.docusign` · Base URL: `https://demo.docusign.net/restapi`

**What it does.** List, read, and create DocuSign envelopes for e-signature workflows.

**How to use.** 1. Add the DocuSign node from the palette. 2. Pick an operation. 3. Get your docusign access token from your DocuSign account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Dropbox Sign node from the palette. 2. Pick an operation. 3. Get your dropbox sign access token from your Dropbox Sign account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Dropbox Sign access token** (sent as Bearer token). Create an API key in Dropbox Sign under Settings → API, or get an OAuth access token. This node sends the value as a Bearer token, so use an OAuth access token or add the API key through a saved HTTP connection (Basic API_KEY: format).

**Operations.** List signature requests (GET /signature_request/list), Get signature request (GET /signature_request/{signatureRequestId}), Get account (GET /account).

### PandaDoc

`app.pandadoc` · Base URL: `https://api.pandadoc.com`

**What it does.** List and read PandaDoc documents and templates for contract automation.

**How to use.** 1. Add the PandaDoc node from the palette. 2. Pick an operation. 3. Get your pandadoc api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **PandaDoc API key** in the `Authorization` header. Create an API key in PandaDoc under Settings → API & Integrations. Enter "API-Key " (with the space) then your key. OAuth users can enter "Bearer <access_token>" instead.

**Operations.** List documents (GET /public/v1/documents), Get document (GET /public/v1/documents/{documentId}), List templates (GET /public/v1/templates).

### SignNow

`app.signnow` · Base URL: `https://api.signnow.com`

**What it does.** List SignNow documents, read one document, and invite people to sign it.

**How to use.** 1. Add the SignNow node from the palette. 2. Pick an operation. 3. Get your signnow access token or api key from your SignNow account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **SignNow access token or API key** (sent as Bearer token). Copy an API key or an OAuth access token from your SignNow API dashboard and paste it here. The node sends it as a Bearer token.

**Operations.** List documents (GET /user/documents), Get document (GET /document/{documentId}), Invite to sign (POST /document/{documentId}/invite).

### Box

`app.box` · Base URL: `https://api.box.com/2.0`

**What it does.** Browse Box folders, read file metadata, and search files and folders.

**How to use.** 1. Add the Box node from the palette. 2. Pick an operation. 3. Get your box access token from your Box account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Box access token** (sent as Bearer token). Create a Box app in the Box Developer Console and get an OAuth access token or a developer token. Paste the token here; the node sends it as a Bearer token.

**Field notes.**

- **Folder ID** (`folderId`): Use 0 for the root folder, or copy a folder ID from its Box URL.

**Operations.** List folder items (GET /folders/{folderId}/items), Get file (GET /files/{fileId}), Search files and folders (GET /search).

### Egnyte

`app.egnyte` · Base URL: `https://your-domain.egnyte.com`

**What it does.** Search Egnyte files, list users, and list groups on your Egnyte domain.

**How to use.** 1. Add the Egnyte node from the palette. 2. Pick an operation. 3. Get your egnyte access token from your Egnyte account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Egnyte access token** (sent as Bearer token). Create an app in the Egnyte Developer Portal and get an OAuth access token with the file and user scopes you need. Token lifetime can be up to 30 days. Base URL setting: **Egnyte domain URL**. Your Egnyte domain URL, for example https://acme.egnyte.com.

**Operations.** Search files and folders (GET /pubapi/v2/search), List users (GET /pubapi/v2/users), List groups (GET /pubapi/v2/groups).

### PDFMonkey

`app.pdfmonkey` · Base URL: `https://api.pdfmonkey.io/api/v1`

**What it does.** List and read PDFMonkey generated documents and check your account.

**How to use.** 1. Add the PDFMonkey node from the palette. 2. Pick an operation. 3. Get your pdfmonkey api secret key from your PDFMonkey account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **PDFMonkey API secret key** (sent as Bearer token). Copy the secret API key from the API Key page in your PDFMonkey dashboard. The node sends it as a Bearer token.

**Field notes.**

- **Document ID** (`documentId`): The document card UUID from List documents.

**Operations.** List documents (GET /document_cards), Get document (GET /document_cards/{documentId}), Get current user (GET /current_user).

### DocuSeal

`app.docuseal` · Base URL: `https://api.docuseal.com`

**What it does.** List DocuSeal templates and signature submissions, and create a new submission.

**How to use.** 1. Add the DocuSeal node from the palette. 2. Pick an operation. 3. Get your docuseal api key and paste it as the X-Auth-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **DocuSeal API key** in the `X-Auth-Token` header. Copy the API key from the DocuSeal Console → API page. The node sends it in the X-Auth-Token header. Base URL setting: **DocuSeal API URL**. Use https://api.docuseal.com (global), https://api.docuseal.eu (EU), or your self-hosted DocuSeal URL.

**Field notes.**

- **Template ID** (`templateId`): The numeric template ID from List templates.
- **Submitters (JSON array)** (`submitters`): Each object needs the role name used in the template and the signer email. DocuSeal accepts a JSON array here.
- **Send email** (`sendEmail`): Send the signing email now.

**Operations.** List templates (GET /templates), List submissions (GET /submissions), Create submission (POST /submissions).

### Canvas LMS

`app.canvas-lms` · Base URL: `https://your-instance.instructure.com`

**What it does.** List courses, assignments, and modules from a Canvas LMS account.

**How to use.** 1. Add the Canvas LMS node from the palette. 2. Pick an operation. 3. Get your canvas access token from your Canvas LMS account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Canvas access token** (sent as Bearer token). Create an access token in Canvas under Account → Settings → New Access Token. Base URL setting: **Canvas URL**. Your Canvas address, for example https://school.instructure.com. Leave blank to use the placeholder (requests fail until it matches your school).

**Operations.** List courses (GET /api/v1/courses), List assignments (GET /api/v1/courses/{courseId}/assignments), List modules (GET /api/v1/courses/{courseId}/modules).

### Google Classroom

`app.google-classroom` · Base URL: `https://classroom.googleapis.com/v1`

**What it does.** List classes, students, and coursework from Google Classroom.

**How to use.** 1. Add the Google Classroom node from the palette. 2. Pick an operation. 3. Get your google access token from your Google Classroom account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Google access token** (sent as Bearer token). Get an OAuth access token with the Classroom scopes (classroom.courses.readonly, classroom.rosters.readonly, classroom.coursework.me.readonly).

**Operations.** List courses (GET /courses), List students (GET /courses/{courseId}/students), List coursework (GET /courses/{courseId}/courseWork).

### Moodle

`app.moodle` · Base URL: `https://your-domain.example.com`

**What it does.** Read courses, site info, and enrolled users from a Moodle web service.

**How to use.** 1. Add the Moodle node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings. Base URL setting: **Moodle URL**. Your Moodle site address, for example https://learn.example.com. Leave blank to use the placeholder.

**Field notes.**

- **Moodle web service token** (`token`): Create a token in Moodle under Site administration → Plugins → Web services → Manage tokens. Enable the REST protocol and the functions you use.

**Operations.** List courses (GET /webservice/rest/server.php), Get site info (GET /webservice/rest/server.php), List enrolled users (GET /webservice/rest/server.php).

### Open Trivia DB

`app.open-trivia-db` · Base URL: `https://opentdb.com`

**What it does.** Fetch trivia questions, categories, and session tokens. No API key needed.

**How to use.** 1. Add the Open Trivia DB node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Get questions (GET /api.php), List categories (GET /api_category.php), Request session token (GET /api_token.php).

### Free Dictionary

`app.dictionary-api` · Base URL: `https://api.dictionaryapi.dev/api/v2`

**What it does.** Look up word meanings, phonetics, and examples from the Free Dictionary API.

**How to use.** 1. Add the Free Dictionary node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Look up a word (GET /entries/{language}/{word}).

### Quotable

`app.quotable` · Base URL: `https://api.quotable.io`

**What it does.** Get random quotes or search quotes by tag and author.

**How to use.** 1. Add the Quotable node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Random quote (GET /random), List quotes (GET /quotes), Quotes by tag (GET /quotes).

### ZenQuotes

`app.zenquotes` · Base URL: `https://zenquotes.io/api`

**What it does.** Get quote of the day, a random quote, or quotes from ZenQuotes.

**How to use.** 1. Add the ZenQuotes node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Quote of the day (GET /today), Random quote (GET /random), List quotes (GET /quotes).

### PoetryDB

`app.poetrydb` · Base URL: `https://poetrydb.org`

**What it does.** Find poems by author or title, or get a random poem. No API key needed.

**How to use.** 1. Add the PoetryDB node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Random poem (GET /random), Poems by author (GET /author/{author}), Poems by title (GET /title/{title}).

### VirusTotal

`app.virustotal` · Base URL: `https://www.virustotal.com/api/v3`

**What it does.** Look up files, URLs, domains, and IP addresses in VirusTotal threat reports.

**How to use.** 1. Add the VirusTotal node from the palette. 2. Pick an operation. 3. Get your virustotal api key and paste it as the x-apikey value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **VirusTotal API key** in the `x-apikey` header. Create a free API key in your VirusTotal profile under API key.

**Field notes.**

- **File hash** (`hash`): MD5, SHA-1, or SHA-256 hash of the file.
- **URL identifier** (`urlId`): The URL-safe base64 encoding of the URL, without padding.

**Operations.** Get file report (GET /files/{hash}), Get URL report (GET /urls/{urlId}), Get domain report (GET /domains/{domain}).

### AbuseIPDB

`app.abuseipdb` · Base URL: `https://api.abuseipdb.com/api/v2`

**What it does.** Check IP abuse scores, read the blacklist, and report abusive IP addresses.

**How to use.** 1. Add the AbuseIPDB node from the palette. 2. Pick an operation. 3. Get your abuseipdb api key and paste it as the Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **AbuseIPDB API key** in the `Key` header. Create an API key under Account → API on abuseipdb.com.

**Field notes.**

- **Lookback days** (`maxAgeInDays`): Use 1 to 365.
- **Minimum confidence** (`confidenceMinimum`): Subscriber feature. Free accounts receive the standard list.
- **Category codes** (`categories`): Comma-separated AbuseIPDB category IDs, for example 18 for brute force or 22 for web attacks.

**Operations.** Check IP address (GET /check), Download blacklist (GET /blacklist), Report IP address (POST /report).

### Shodan

`app.shodan` · Base URL: `https://api.shodan.io`

**What it does.** Search Shodan hosts and view open ports, services, and DNS results.

**How to use.** 1. Add the Shodan node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Shodan API key** (`token`): Find your API key in your Shodan account overview.
- **Search query** (`query`): Shodan search syntax, for example product:nginx or org:"Example Inc".
- **Hostnames** (`hostnames`): Comma-separated hostnames.

**Operations.** Get host information (GET /shodan/host/{ip}), Search hosts (GET /shodan/host/search), Resolve hostnames (GET /dns/resolve).

### Have I Been Pwned

`app.haveibeenpwned` · Base URL: `https://haveibeenpwned.com/api/v3`

**What it does.** Check breached accounts, list known breaches, and read breach data classes.

**How to use.** 1. Add the Have I Been Pwned node from the palette. 2. Pick an operation. 3. Get your hibp api key and paste it as the hibp-api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **HIBP API key** in the `hibp-api-key` header. Get an API key from haveibeenpwned.com/API/Key.

**Field notes.**

- **Filter by domain** (`domain`): Optional. Leave blank for every breach.

**Operations.** Check breached account (GET /breachedaccount/{account}), List all breaches (GET /breaches), List data classes (GET /dataclasses).

### urlscan.io

`app.urlscan` · Base URL: `https://urlscan.io/api/v1`

**What it does.** Search URL scans, read scan results, and submit new URLs for scanning.

**How to use.** 1. Add the urlscan.io node from the palette. 2. Pick an operation. 3. Get your urlscan.io api key and paste it as the API-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **urlscan.io API key** in the `API-Key` header. Find your API key in your urlscan.io account settings.

**Field notes.**

- **Search query** (`query`): Use urlscan search syntax, for example domain:example.com or task.url:"login".

**Operations.** Search scans (GET /search/), Get scan result (GET /result/{scanId}/), Submit scan (POST /scan/).

### GreyNoise

`app.greynoise` · Base URL: `https://api.greynoise.io`

**What it does.** Check whether an IP is internet background noise or a known business service.

**How to use.** 1. Add the GreyNoise node from the palette. 2. Pick an operation. 3. Get your greynoise api key and paste it as the key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **GreyNoise API key** in the `key` header. Create an API key in your GreyNoise account. The Community endpoint also works without a key for a small daily limit.

**Field notes.**

- **Quick lookup** (`quick`): Return only the classification and trust fields.

**Operations.** IP lookup (GET /v3/ip/{ip}), Community IP lookup (GET /v3/community/{ip}).

### NVD CVE Database

`app.nvd` · Base URL: `https://services.nvd.nist.gov/rest/json`

**What it does.** Search National Vulnerability Database CVEs, change history, and CPE products. No API key needed.

**How to use.** 1. Add the NVD CVE Database node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the AlienVault OTX node from the palette. 2. Pick an operation. 3. Get your otx api key and paste it as the X-OTX-API-KEY value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **OTX API key** in the `X-OTX-API-KEY` header. Find your OTX API key on your otx.alienvault.com account settings page.

**Operations.** List subscribed pulses (GET /pulses/subscribed), Get pulse (GET /pulses/{pulseId}), List pulse indicators (GET /pulses/{pulseId}/indicators).

### Koyeb

`app.koyeb` · Base URL: `https://app.koyeb.com/v1`

**What it does.** List Koyeb apps, services, and deployments for your cloud account.

**How to use.** 1. Add the Koyeb node from the palette. 2. Pick an operation. 3. Get your koyeb api token from your Koyeb account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Koyeb API token** (sent as Bearer token). Create an API token in the Koyeb control panel under Account → API. The full token is shown once.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.
- **Offset** (`offset`): Number of items to skip.

**Operations.** List apps (GET /apps), List services (GET /services), List deployments (GET /deployments).

### Heroku

`app.heroku` · Base URL: `https://api.heroku.com`

**What it does.** List Heroku apps and read dynos and releases for an app.

**How to use.** 1. Add the Heroku node from the palette. 2. Pick an operation. 3. Get your heroku api key from your Heroku account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Heroku API key** (sent as Bearer token). Create an API key in the Heroku dashboard under Account Settings → API Key, or run heroku authorizations:create.

**Field notes.**

- **App name or ID** (`appId`): The Heroku app name or app ID.

**Operations.** List apps (GET /apps), List dynos (GET /apps/{appId}/dynos), List releases (GET /apps/{appId}/releases).

### Scaleway

`app.scaleway` · Base URL: `https://api.scaleway.com`

**What it does.** Read Scaleway Instances and volumes in one availability zone.

**How to use.** 1. Add the Scaleway node from the palette. 2. Pick an operation. 3. Get your scaleway secret key and paste it as the X-Auth-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Linode node from the palette. 2. Pick an operation. 3. Get your linode personal access token from your Linode account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Linode personal access token** (sent as Bearer token). Create a Personal Access Token in the Linode Cloud Manager under Profile → API Tokens with read access to Linodes, Domains, and Images.

**Field notes.**

- **Page** (`page`): Use 1 or more.
- **Page size** (`pageSize`): Use 1 to 500.

**Operations.** List instances (GET /linode/instances), List domains (GET /domains), List images (GET /images).

### Vultr

`app.vultr` · Base URL: `https://api.vultr.com/v2`

**What it does.** List Vultr instances, regions, and plans for your account.

**How to use.** 1. Add the Vultr node from the palette. 2. Pick an operation. 3. Get your vultr api key from your Vultr account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Vultr API key** (sent as Bearer token). Create an API key in the Vultr customer portal under Account → API. Enable API access if the page asks.

**Field notes.**

- **Items per page** (`perPage`): Use 1 to 100.
- **Cursor** (`cursor`): Optional cursor from a previous response.

**Operations.** List instances (GET /instances), List regions (GET /regions), List plans (GET /plans).

### Hetzner Cloud

`app.hetzner` · Base URL: `https://api.hetzner.cloud/v1`

**What it does.** List Hetzner Cloud servers, networks, and floating IPs.

**How to use.** 1. Add the Hetzner Cloud node from the palette. 2. Pick an operation. 3. Get your hetzner cloud api token from your Hetzner Cloud account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Hetzner Cloud API token** (sent as Bearer token). Create an API token in the Hetzner Cloud console: open your project, then Security → API tokens. Read-only access is enough for list operations.

**Field notes.**

- **Page** (`page`): Use 1 or more.
- **Items per page** (`perPage`): Use 1 to 50.

**Operations.** List servers (GET /servers), List networks (GET /networks), List floating IPs (GET /floating_ips).

### UpCloud

`app.upcloud` · Base URL: `https://api.upcloud.com/1.3`

**What it does.** List UpCloud servers and zones and read one server by UUID.

**How to use.** 1. Add the UpCloud node from the palette. 2. Pick an operation. 3. Get your upcloud api token from your UpCloud account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **UpCloud API token** (sent as Bearer token). Create an API token in the UpCloud control panel. UpCloud now documents Bearer token auth; Basic auth with an API user also works in UpCloud, but this node sends a Bearer token.

**Field notes.**

- **Label filter** (`label`): Optional label key or key=value pair. Leave blank to list every server.
- **Server UUID** (`serverId`): UUID from List servers.

**Operations.** List servers (GET /server), Get server (GET /server/{serverId}), List zones (GET /zone).

### Northflank

`app.northflank` · Base URL: `https://api.northflank.com/v1`

**What it does.** List Northflank projects, services, and secret groups by project.

**How to use.** 1. Add the Northflank node from the palette. 2. Pick an operation. 3. Get your northflank api token from your Northflank account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Northflank API token** (sent as Bearer token). Create an API token in Northflank account settings. Team and organization tokens work; organization tokens need a team ID in the route if your account requires it.

**Field notes.**

- **Items per page** (`perPage`): Use 1 to 100.
- **Page** (`page`): Use 1 or more.
- **Project ID** (`projectId`): Project ID from List projects.

**Operations.** List projects (GET /projects), List services (GET /projects/{projectId}/services), List secrets (GET /projects/{projectId}/secrets).

### Better Stack

`app.betterstack` · Base URL: `https://uptime.betterstack.com`

**What it does.** Read Better Stack uptime monitors, incidents, and on-call schedules.

**How to use.** 1. Add the Better Stack node from the palette. 2. Pick an operation. 3. Get your better stack api token from your Better Stack account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Better Stack API token** (sent as Bearer token). Create an API token in Better Stack under Settings → API tokens. A team-scoped Uptime token reads that team; a global token reads every team. Monitors and on-call schedules use the v2 API and incidents use the v3 API.

**Field notes.**

- **Monitors per page** (`perPage`): Use 1 to 250.

**Operations.** List monitors (GET /api/v2/monitors), List incidents (GET /api/v3/incidents), List on-call schedules (GET /api/v2/on-calls).

### UptimeRobot

`app.uptimerobot` · Base URL: `https://api.uptimerobot.com/v2`

**What it does.** Read UptimeRobot monitors, alert contacts, and account limits.

**How to use.** 1. Add the UptimeRobot node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **UptimeRobot API key** (`token`): Copy a read-only or main API key from UptimeRobot under Integrations & API → API. The key is sent in the request body as api_key.
- **Monitors per page** (`limit`): Use 1 to 50. Use offset in the API for more pages.

**Operations.** List monitors (POST /getMonitors), List alert contacts (POST /getAlertContacts), Get account details (POST /getAccountDetails).

### Statuspage

`app.statuspage` · Base URL: `https://api.statuspage.io/v1`

**What it does.** List Statuspage pages and incidents, and create new incidents.

**How to use.** 1. Add the Statuspage node from the palette. 2. Pick an operation. 3. Get your statuspage authorization header and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Statuspage Authorization header** in the `Authorization` header. Create an API key in Statuspage under Manage → API info. The API uses the legacy OAuth prefix, so enter 'OAuth <your-api-key>' here.

**Field notes.**

- **Page ID** (`pageId`): Find it in the page URL on manage.statuspage.io or from List pages.
- **Search text** (`q`): Optional. Matches incident names, status updates, and postmortems.
- **Update message** (`body`): Optional first update shown on the status page.

**Operations.** List pages (GET /pages), List incidents (GET /pages/{pageId}/incidents), Create incident (POST /pages/{pageId}/incidents).

### Healthchecks.io

`app.healthchecks-io` · Base URL: `https://healthchecks.io/api/v3`

**What it does.** Read Healthchecks.io cron checks, pings, and check status.

**How to use.** 1. Add the Healthchecks.io node from the palette. 2. Pick an operation. 3. Get your healthchecks.io api key and paste it as the X-Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Healthchecks.io API key** in the `X-Api-Key` header. Open a project in Healthchecks.io and copy its API key from Settings → API Access. Send the full read-write key; read-only keys are rejected by API v3.

**Field notes.**

- **Check UUID** (`checkId`): Use a check UUID or unique key from List checks.

**Operations.** List checks (GET /checks/), Get check (GET /checks/{checkId}), List logged pings (GET /checks/{checkId}/pings/).

### Cronitor

`app.cronitor` · Base URL: `https://cronitor.io/api`

**What it does.** Read Cronitor monitors, monitor details, and open issues.

**How to use.** 1. Add the Cronitor node from the palette. 2. Pick an operation. 3. Get your cronitor authorization header and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Rollbar node from the palette. 2. Pick an operation. 3. Get your rollbar access token and paste it as the X-Rollbar-Access-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Rollbar access token** in the `X-Rollbar-Access-Token` header. Create a project or account access token with read scope in Rollbar under Settings → Project Access Tokens or Account Access Tokens. Account tokens can read every project; project tokens read one project.

**Field notes.**

- **Environment** (`environment`): Optional. Filter by environment name.
- **Page** (`page`): Starts at 1. Each page holds up to 100 items.

**Operations.** List items (GET /items/), List projects (GET /projects), List deploys (GET /deploys).

### Bugsnag

`app.bugsnag` · Base URL: `https://api.bugsnag.com`

**What it does.** Read Bugsnag organizations, projects, and project errors.

**How to use.** 1. Add the Bugsnag node from the palette. 2. Pick an operation. 3. Get your bugsnag authorization header and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the updown.io node from the palette. 2. Pick an operation. 3. Get your updown.io api key and paste it as the X-API-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Imgur node from the palette. 2. Pick an operation. 3. Get your imgur access token from your Imgur account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Imgur access token** (sent as Bearer token). Create an application at api.imgur.com/oauth2/addclient and use an OAuth access token.

**Operations.** List gallery images (GET /gallery), Search gallery (GET /gallery/search), Get image (GET /image/{imageId}), List account images (GET /account/me/images).

### Vimeo

`app.vimeo` · Base URL: `https://api.vimeo.com`

**What it does.** Look up your Vimeo account, search videos, and read video details.

**How to use.** 1. Add the Vimeo node from the palette. 2. Pick an operation. 3. Get your vimeo access token from your Vimeo account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Vimeo access token** (sent as Bearer token). Create an app at developer.vimeo.com and generate an access token with the scopes you need.

**Operations.** Get my account (GET /me), Search videos (GET /videos), Get video (GET /videos/{videoId}).

### Dailymotion

`app.dailymotion` · Base URL: `https://api.dailymotion.com`

**What it does.** Search public Dailymotion videos and read video and channel details.

**How to use.** 1. Add the Dailymotion node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** Search videos (GET /videos), Get video (GET /video/{videoId}), List channels (GET /channels).

### Giphy

`app.giphy` · Base URL: `https://api.giphy.com/v1`

**What it does.** Search Giphy GIFs, read trending GIFs, and pick a random GIF.

**How to use.** 1. Add the Giphy node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Giphy API key** (`token`): Create a free API key at developers.giphy.com. It is sent as the api_key query parameter.

**Operations.** Search GIFs (GET /gifs/search), Trending GIFs (GET /gifs/trending), Random GIF (GET /gifs/random).

### Unsplash

`app.unsplash` · Base URL: `https://api.unsplash.com`

**What it does.** Search Unsplash photos, get a random photo, and read photo details.

**How to use.** 1. Add the Unsplash node from the palette. 2. Pick an operation. 3. Get your unsplash authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Unsplash authorization value** in the `Authorization` header. Use 'Client-ID YOUR_ACCESS_KEY' for an API key, or 'Bearer YOUR_TOKEN' for an OAuth token. Create keys at unsplash.com/developers.

**Operations.** Search photos (GET /search/photos), Random photo (GET /photos/random), Get photo (GET /photos/{photoId}).

### Pexels

`app.pexels` · Base URL: `https://api.pexels.com/v1`

**What it does.** Search Pexels photos, list curated photos, and read photo details.

**How to use.** 1. Add the Pexels node from the palette. 2. Pick an operation. 3. Get your pexels api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Pexels API key** in the `Authorization` header. Create a free API key at pexels.com/api. Send the key by itself in the Authorization header.

**Operations.** Search photos (GET /search), Curated photos (GET /curated), Get photo (GET /photos/{photoId}).

### Pixabay

`app.pixabay` · Base URL: `https://pixabay.com/api`

**What it does.** Search free Pixabay images and videos by keyword.

**How to use.** 1. Add the Pixabay node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Pixabay API key** (`token`): Create a free API key at pixabay.com/api/docs. It is sent as the key query parameter.

**Operations.** Search images (GET /), Search videos (GET /videos/).

### Lorem Picsum Photos

`app.picsum` · Base URL: `https://picsum.photos`

**What it does.** List placeholder photos from Lorem Picsum and read photo details. No API key needed.

**How to use.** 1. Add the Lorem Picsum Photos node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Operations.** List photos (GET /v2/list), Get photo info (GET /id/{photoId}/info).

### Canva

`app.canva` · Base URL: `https://api.canva.com/rest/v1`

**What it does.** List designs, read one design, and browse folder items in Canva.

**How to use.** 1. Add the Canva node from the palette. 2. Pick an operation. 3. Get your canva access token from your Canva account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Canva access token** (sent as Bearer token). Create an integration in the Canva Developer Portal and connect the account with OAuth. Access tokens expire; refresh them in your OAuth flow.

**Field notes.**

- **Continuation token** (`continuation`): Leave blank for the first page, or pass the token from a prior response.

**Operations.** List designs (GET /designs), Get design (GET /designs/{designId}), List folder items (GET /folders/{folderId}/items).

### Typeform

`app.typeform` · Base URL: `https://api.typeform.com`

**What it does.** Read Typeform forms and responses for surveys, quizzes, and intake flows.

**How to use.** 1. Add the Typeform node from the palette. 2. Pick an operation. 3. Get your typeform personal access token from your Typeform account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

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

**How to use.** 1. Add the Jotform node from the palette. 2. Pick an operation. 3. Get your jotform api key and paste it as the APIKEY value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Jotform API key** in the `APIKEY` header. Create an API key under Account settings → API in Jotform.

**Operations.** List forms (GET /user/forms), Get form (GET /form/{formId}), List submissions (GET /form/{formId}/submissions).

### Tally

`app.tally` · Base URL: `https://api.tally.so`

**What it does.** List Tally forms and read form submissions with the Tally API.

**How to use.** 1. Add the Tally node from the palette. 2. Pick an operation. 3. Get your tally api key from your Tally account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Tally API key** (sent as Bearer token). Create an API key in Tally under Settings → API keys.

**Operations.** List forms (GET /forms), Get form (GET /forms/{formId}), List submissions (GET /forms/{formId}/submissions).

### Formspree

`app.formspree` · Base URL: `https://formspree.io/api/0`

**What it does.** List Formspree forms and submissions for static sites and landing pages.

**How to use.** 1. Add the Formspree node from the palette. 2. Pick an operation. 3. Get your formspree api key from your Formspree account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Formspree API key** (sent as Bearer token). Enable HTTP API in the form settings, then copy the form API key. Form submissions API needs a Professional or Business plan.

**Field notes.**

- **Form hash ID** (`formId`): The 8-character form hash ID from the form endpoint URL.
- **Limit** (`limit`): Up to 200.
- **Since** (`since`): Optional ISO date.

**Operations.** List forms (GET /forms), Get form (GET /forms/{hashid}), List submissions (GET /forms/{hashid}/submissions).

### Webflow

`app.webflow` · Base URL: `https://api.webflow.com/v2`

**What it does.** List Webflow sites, CMS collections, and collection items.

**How to use.** 1. Add the Webflow node from the palette. 2. Pick an operation. 3. Get your webflow api token from your Webflow account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Webflow API token** (sent as Bearer token). Create a site API token in Webflow under Site settings → Apps and integrations → API access.

**Field notes.**

- **Limit** (`limit`): Use 1 to 100.

**Operations.** List sites (GET /sites), List collections (GET /sites/{siteId}/collections), List collection items (GET /collections/{collectionId}/items).

### Postman

`app.postman` · Base URL: `https://api.getpostman.com`

**What it does.** List Postman collections, environments, and workspaces from your account.

**How to use.** 1. Add the Postman node from the palette. 2. Pick an operation. 3. Get your postman api key and paste it as the X-Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Postman API key** in the `X-Api-Key` header. Create an API key in Postman under Account settings → API keys.

**Operations.** List collections (GET /collections), List environments (GET /environments), List workspaces (GET /workspaces).

### Bubble

`app.bubble` · Base URL: `https://your-app.bubbleapps.io`

**What it does.** List, read, and create Bubble app database things through the Data API.

**How to use.** 1. Add the Bubble node from the palette. 2. Pick an operation. 3. Get your bubble api token from your Bubble account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Bubble API token** (sent as Bearer token). Generate an API token in Bubble under Settings → API. Enable the Data API and per-type API access, or requests return 404 or 401. Base URL setting: **App URL**. Your Bubble app URL, for example https://myapp.bubbleapps.io. Use the /version-test prefix for the test database when needed.

**Field notes.**

- **Data type name** (`typename`): The data type name in lowercase with spaces removed.
- **Limit** (`limit`): Bubble returns at most 100 things per call.
- **Cursor** (`cursor`): Start from this item number.
- **Fields (JSON)** (`fields`): Field names and values for the new thing. Expressions like {{ $json.name }} work.

**Operations.** List things (GET /api/1.1/obj/{typename}), Get thing (GET /api/1.1/obj/{typename}/{thingId}), Create thing (POST /api/1.1/obj/{typename}).

### Plivo

`app.plivo` · Base URL: `https://api.plivo.com/v1`

**What it does.** Send SMS messages and read message history and account details with Plivo.

**How to use.** 1. Add the Plivo node from the palette. 2. Pick an operation. 3. Enter your auth id and auth token, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Auth ID** and **Auth token**. Find your Auth ID and Auth token on the Plivo console dashboard under Overview.

**Field notes.**

- **From number** (`src`): A Plivo phone number you own or an approved sender ID.
- **To number** (`dst`): Recipient phone number in international format. Separate several numbers with < to send a bulk message.
- **Message** (`text`): The SMS text to send.
- **Messages per page** (`limit`): Use 1 to 20. The API maximum is 20.
- **Offset** (`offset`): Number of message records to skip.
- **Direction** (`direction`): Optional. Filter by inbound or outbound messages.

**Operations.** Send SMS (POST /Account/{username}/Message/), List messages (GET /Account/{username}/Message/), Get account details (GET /Account/{username}/).

### MessageBird

`app.messagebird` · Base URL: `https://rest.messagebird.com`

**What it does.** Send SMS messages and read message history and account balance with MessageBird (Bird).

**How to use.** 1. Add the MessageBird node from the palette. 2. Pick an operation. 3. Get your messagebird access key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **MessageBird access key** in the `Authorization` header. Create an access key in the MessageBird or Bird dashboard under Developers → Access keys. Enter it here as 'AccessKey <your-key>' including the AccessKey prefix.

**Field notes.**

- **From number or sender ID** (`originator`): A phone number or an approved alphanumeric sender ID.
- **To numbers** (`recipients`): One or more phone numbers in international format, separated by commas.
- **Message** (`body`): The SMS text to send.
- **Messages per page** (`limit`): Use 1 to 100.
- **Offset** (`offset`): Number of messages to skip.
- **Status** (`status`): Optional. Filter by delivery status.
- **Direction** (`direction`): Optional. mt is sent, mo is received.

**Operations.** Send SMS (POST /messages), List messages (GET /messages), Get balance (GET /balance).

### Sinch

`app.sinch` · Base URL: `https://us.sms.api.sinch.com/xms/v1`

**What it does.** Send SMS batches and check batch status with the Sinch SMS API.

**How to use.** 1. Add the Sinch node from the palette. 2. Pick an operation. 3. Get your sinch api token from your Sinch account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Sinch API token** (sent as Bearer token). Find the API token and Service Plan ID in the Sinch dashboard under SMS → APIs → REST configuration. The standalone SMS API is end-of-sale for new accounts; new projects should use the Sinch Conversation API. Base URL setting: **Sinch API base URL**. Use https://us.sms.api.sinch.com/xms/v1, or replace us with eu, au, br, or ca for your region.

**Field notes.**

- **Service Plan ID** (`servicePlanId`): The service plan ID shown with your API token in the Sinch dashboard.
- **From number** (`from`): A Sinch virtual number on your account.
- **To numbers (JSON array)** (`to`): JSON array of recipient phone numbers in international format.
- **Message** (`text`): The SMS text to send.
- **Batch ID** (`batchId`): The batch ID returned when you send a message.
- **Page** (`page`): Starts at 0.
- **Batches per page** (`pageSize`): Use 1 to 100.

**Operations.** Send SMS batch (POST /{servicePlanId}/batches), Get batch (GET /{servicePlanId}/batches/{batchId}), List batches (GET /{servicePlanId}/batches).

### Clickatell

`app.clickatell` · Base URL: `https://platform.clickatell.com`

**What it does.** Send single or bulk SMS messages with Clickatell.

**How to use.** 1. Add the Clickatell node from the palette. 2. Pick an operation. 3. Get your clickatell api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Clickatell API key** in the `Authorization` header. Create an SMS integration in the Clickatell portal and copy its API key. Send the key as-is; the REST API does not use a Bearer prefix.

**Field notes.**

- **To numbers (JSON array)** (`to`): JSON array of recipient phone numbers in international format, without a + sign.
- **Message** (`content`): The SMS text to send.
- **From number** (`from`): Optional sender number or short code for two-way integrations.
- **Messages (JSON array)** (`messageList`): JSON array of messages. Each item needs content and a to array of phone numbers.

**Operations.** Send SMS (POST /messages), Send bulk SMS (POST /messages/rest/bulk), Send SMS with GET (GET /messages/http/send).

### Telnyx

`app.telnyx` · Base URL: `https://api.telnyx.com/v2`

**What it does.** Send SMS messages and read message, phone number, and messaging profile details with Telnyx.

**How to use.** 1. Add the Telnyx node from the palette. 2. Pick an operation. 3. Get your telnyx api key from your Telnyx account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Telnyx API key** (sent as Bearer token). Create an API key in the Telnyx Mission Control portal under Auth → API Keys.

**Field notes.**

- **From number** (`from`): A Telnyx phone number assigned to a messaging profile.
- **To number** (`to`): Recipient phone number in international format.
- **Message** (`text`): The SMS text to send.
- **Messaging profile ID** (`messagingProfileId`): Optional. Overrides the default messaging profile for this send.
- **Message ID** (`messageId`): The message ID returned when you send a message.
- **Numbers per page** (`pageSize`): Use 1 to 250.

**Operations.** Send SMS (POST /messages), Get message (GET /messages/{messageId}), List phone numbers (GET /phone_numbers), List messaging profiles (GET /messaging_profiles).

### Pushover

`app.pushover` · Base URL: `https://api.pushover.net/1`

**What it does.** Send push notifications to your phone or desktop and check emergency receipts with Pushover.

**How to use.** 1. Add the Pushover node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Pushover application token** (`token`): Register an application in Pushover under Apps & API Keys to get an application API token.
- **Pushover user key** (`user`): Find your user key or a group key on the Pushover dashboard after you sign in.
- **Message** (`message`): Notification text, up to 1024 characters.
- **Title** (`title`): Optional title shown in bold on the notification.
- **Priority** (`priority`): Use -2 silent, -1 quiet, 0 normal, 1 high, or 2 emergency. Emergency messages return a receipt to check later.
- **Receipt ID** (`receipt`): The receipt returned when you send an emergency-priority message.

**Operations.** Send notification (POST /messages.json), Validate user or group key (POST /users/validate.json), Get emergency receipt (GET /receipts/{receipt}.json).

### Pushbullet

`app.pushbullet` · Base URL: `https://api.pushbullet.com/v2`

**What it does.** Send notes and pushes and read your pushes and devices with Pushbullet.

**How to use.** 1. Add the Pushbullet node from the palette. 2. Pick an operation. 3. Get your pushbullet access token and paste it as the Access-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Pushbullet access token** in the `Access-Token` header. Create an access token in Pushbullet under Settings → Account → Access Tokens.

**Field notes.**

- **Title** (`title`): The note title shown on your devices.
- **Message** (`body`): The note text to send.
- **Pushes to return** (`limit`): Use 1 to 500.

**Operations.** Send note (POST /pushes), List pushes (GET /pushes), List devices (GET /devices), Get current user (GET /users/me).

### OneSignal

`app.onesignal` · Base URL: `https://api.onesignal.com`

**What it does.** Send push notifications and read notification history with OneSignal.

**How to use.** 1. Add the OneSignal node from the palette. 2. Pick an operation. 3. Get your onesignal app api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **OneSignal app API key** in the `Authorization` header. Create an App API key in the OneSignal dashboard under Settings → Keys & IDs. Enter it here with the Key prefix, for example 'Key os_v2_app_…'.

**Field notes.**

- **OneSignal App ID** (`appId`): Find the App ID in the OneSignal dashboard under Settings → Keys & IDs.
- **Message** (`message`): The notification text sent to subscribers.
- **Segment** (`segment`): Target segment name, for example Subscribed Users or a custom segment from your OneSignal dashboard.
- **Notification ID** (`notificationId`): The id returned when you send a notification.
- **Notifications to return** (`limit`): Use 1 to 50.
- **Offset** (`offset`): Start at 0 for the newest notifications.

**Operations.** Send push notification (POST /notifications), Get notification (GET /notifications/{notificationId}), List notifications (GET /notifications).

### Bitly

`app.bitly` · Base URL: `https://api-ssl.bitly.com/v4`

**What it does.** Shorten long links with Bitly and read the click count for a bitlink.

**How to use.** 1. Add the Bitly node from the palette. 2. Pick an operation. 3. Get your bitly access token from your Bitly account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Bitly access token** (sent as Bearer token). Create a Generic Access Token in Bitly under Settings → Developer settings → API. Paste the token here. The node sends it as a Bearer token.

**Field notes.**

- **Long URL** (`longUrl`): The full web address to shorten. Use {{ $json.field }} to shorten a link from an earlier step.
- **Bitlink** (`bitlink`): The short link without https://, for example bit.ly/example. Get it from the Shorten a link output.
- **Time unit** (`unit`): Count clicks per day, week, or month.
- **Reference time** (`unitReference`): Optional ISO date or time to count back from. Leave blank for now.

**Operations.** Shorten a link (POST /shorten), Get bitlink details (GET /bitlinks/{bitlink}), Get click summary (GET /bitlinks/{bitlink}/clicks/summary).

### Rebrandly

`app.rebrandly` · Base URL: `https://api.rebrandly.com/v1`

**What it does.** Create branded short links with Rebrandly and list your existing links.

**How to use.** 1. Add the Rebrandly node from the palette. 2. Pick an operation. 3. Get your rebrandly api key and paste it as the apikey value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Rebrandly API key** in the `apikey` header. Create an API key in Rebrandly under Account settings → API keys. Paste the key here. The node sends it in the apikey header.

**Field notes.**

- **Limit** (`limit`): How many links to return, from 1 to 100.
- **Order by** (`orderBy`): Which field to sort the links by.
- **Destination URL** (`destination`): The full web address the short link should open.
- **Title** (`title`): Optional label to help you find the link later.
- **Custom ending** (`slashtag`): Optional custom ending for the short link, for example summer-sale. Leave blank to let Rebrandly pick one.

**Operations.** List links (GET /links), Create link (POST /links).

### Short.io

`app.short-io` · Base URL: `https://api.short.io`

**What it does.** Create and list branded short links and domains with the Short.io API.

**How to use.** 1. Add the Short.io node from the palette. 2. Pick an operation. 3. Get your short.io api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Short.io API key** in the `Authorization` header. Create a secret API key in Short.io under Integrations & API → API. Paste the raw key here. The node sends it as the Authorization header with no Bearer prefix.

**Field notes.**

- **Long URL** (`originalUrl`): The full web address to shorten.
- **Short domain** (`domain`): One of your verified Short.io domains, for example example.short.gy. Copy it from the Domains page.
- **Custom path** (`path`): Optional ending for the short link, for example spring-sale. Leave blank to generate one.
- **Title** (`title`): Optional name for the link.
- **Limit** (`limit`): How many links to return.

**Operations.** Create link (POST /links), List links (GET /links), List domains (GET /domains).

### ipapi.co

`app.ipapi-co` · Base URL: `https://ipapi.co`

**What it does.** Look up the city, country, timezone, and network of an IP address without a key.

**How to use.** 1. Add the ipapi.co node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **IP address** (`ip`): The IPv4 or IPv6 address to locate, for example 8.8.8.8. Use {{ $json.ip }} to read it from a form or log.

**Operations.** Look up an IP address (GET /{ip}/json/), Look up this computer (GET /json/).

### TimeAPI.io

`app.timeapi-io` · Base URL: `https://timeapi.io/api`

**What it does.** Read the current time in any timezone and convert times between zones.

**How to use.** 1. Add the TimeAPI.io node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Time zone** (`timeZone`): Use an IANA time zone name, for example America/New_York or Europe/London.
- **IP address** (`ipAddress`): The IPv4 address used to find the timezone.
- **From time zone** (`fromTimeZone`): IANA name of the starting timezone, for example Europe/London.
- **Date and time** (`dateTime`): Time in the starting zone, written as YYYY-MM-DD HH:mm:ss.
- **To time zone** (`toTimeZone`): IANA name of the target timezone, for example America/New_York.

**Operations.** Get current time in a timezone (GET /Time/current/zone), Get current time by IP address (GET /Time/current/ip), Convert time between timezones (POST /Conversion/ConvertTimeZone), List time zones (GET /TimeZone/AvailableTimeZones).

### Zippopotam.us

`app.zippopotam` · Base URL: `https://api.zippopotam.us`

**What it does.** Turn a postal code into a place name, region, and coordinates, or find postal codes for a city.

**How to use.** 1. Add the Zippopotam.us node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Country code** (`country`): Two-letter ISO country code, for example us, gb, ca, or de.
- **Postal code** (`postalCode`): The ZIP or postal code to look up, for example 90210.
- **State or province** (`state`): Two-letter state or province abbreviation, for example ma.
- **City or place** (`place`): Name of the city or place, for example belmont.

**Operations.** Look up a postal code (GET /{country}/{postalCode}), Look up postal codes for a city (GET /{country}/{state}/{place}), Find places near a postal code (GET /nearby/{country}/{postalCode}).

### CloudConvert

`app.cloudconvert` · Base URL: `https://api.cloudconvert.com/v2`

**What it does.** Convert files between formats with CloudConvert jobs and read job status.

**How to use.** 1. Add the CloudConvert node from the palette. 2. Pick an operation. 3. Get your cloudconvert api key from your CloudConvert account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **CloudConvert API key** (sent as Bearer token). Create an API key in CloudConvert under Dashboard → API keys. Give it the task.read and task.write scopes. The node sends it as a Bearer token.

**Field notes.**

- **Limit** (`limit`): How many jobs to return.
- **Job ID** (`jobId`): The job ID returned by Create job or shown on the CloudConvert Jobs page.
- **Tasks (JSON)** (`tasks`): The CloudConvert tasks object. Use import/url with your file URL, convert with the output format, and export/url to get a download link. Build and test payloads with the CloudConvert Job Builder.

**Operations.** List jobs (GET /jobs), Get job (GET /jobs/{jobId}), Create conversion job (POST /jobs).

### Cloudinary

`app.cloudinary` · Base URL: `https://api.cloudinary.com/v1_1/{cloudName}`

**What it does.** List images, videos, and tagged assets in your Cloudinary media library.

**How to use.** 1. Add the Cloudinary node from the palette. 2. Pick an operation. 3. Enter your api key and api secret, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API key** and **API secret**. Open the Cloudinary Console → Dashboard → API keys. Use the API key as the username and the API secret as the password. The cloud name goes in the Cloud name setting.

**Field notes.**

- **Cloud name** (`cloudName`): Your Cloudinary cloud name from the Console Dashboard, for example demo. It is part of the API address.
- **Resource type** (`resourceType`): Pick image, video, or raw for other file types.
- **Delivery type** (`type`): Usually upload. Pick another type only if you stored assets that way.
- **Max results** (`maxResults`): How many assets to return, from 1 to 500.
- **Public ID prefix** (`prefix`): Optional start of the public ID to filter assets, for example folder/summer.
- **Tag** (`tag`): The exact tag on the assets to list. Tags are set in the Cloudinary Media Library.

**Operations.** List resources (GET /resources/{resourceType}/{type}), List resources by tag (GET /resources/{resourceType}/tags/{tag}), Get account usage (GET /usage).

### Trustpilot

`app.trustpilot` · Base URL: `https://api.trustpilot.com/v1`

**What it does.** Find a business on Trustpilot, read its reviews, and list review categories.

**How to use.** 1. Add the Trustpilot node from the palette. 2. Pick an operation. 3. Get your trustpilot api key and paste it as the apikey value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Trustpilot API key** in the `apikey` header. Find it in Trustpilot Business under Integrations → API → Applications. The public API sends it in the apikey header.

**Field notes.**

- **Domain name** (`name`): The base domain of the business, without https:// or a page path.
- **Business unit ID** (`businessUnitId`): Copy the id from the Find business unit step.
- **Page** (`page`): Page of reviews to return. Start at 1.
- **Reviews per page** (`perPage`): Use 1 to 100.
- **Country** (`country`): Optional two-letter country code for translated category names.

**Operations.** Find business unit (GET /business-units/find), List reviews (GET /business-units/{businessUnitId}/reviews), List categories (GET /categories).

### Yelp

`app.yelp` · Base URL: `https://api.yelp.com/v3`

**What it does.** Search local businesses and read business details and reviews from Yelp.

**How to use.** 1. Add the Yelp node from the palette. 2. Pick an operation. 3. Get your yelp api key from your Yelp account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Yelp API key** (sent as Bearer token). Create an app at yelp.com/developers and copy the API Key. Yelp sends it as a Bearer token.

**Field notes.**

- **Search term** (`term`): What to search for, such as coffee or plumber.
- **Location** (`location`): City, address, or postal code to search near.
- **Results to return** (`limit`): Use 1 to 50.
- **Business ID** (`businessId`): Copy the id from a Search businesses result.

**Operations.** Search businesses (GET /businesses/search), Get business (GET /businesses/{businessId}), List reviews (GET /businesses/{businessId}/reviews).

### Foursquare Places

`app.foursquare` · Base URL: `https://places-api.foursquare.com`

**What it does.** Search places, read place details, and list photos with the Foursquare Places API.

**How to use.** 1. Add the Foursquare Places node from the palette. 2. Pick an operation. 3. Get your foursquare service key from your Foursquare Places account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Foursquare service key** (sent as Bearer token). Create a service key in the Foursquare Developer Console. The current Places API sends it as a Bearer token.

**Field notes.**

- **Search text** (`query`): What kind of place to look for.
- **Near** (`near`): City, address, or postal code to search near.
- **Results to return** (`limit`): Use 1 to 50.
- **Place ID** (`fsqPlaceId`): Copy the fsq_place_id from a Search places result.

**Operations.** Search places (GET /places/search), Get place details (GET /places/{fsqPlaceId}), Get place photos (GET /places/{fsqPlaceId}/photos).

### Open Brewery DB

`app.openbrewerydb` · Base URL: `https://api.openbrewerydb.org/v1`

**What it does.** Browse and look up breweries, cideries, and brewpubs with no API key.

**How to use.** 1. Add the Open Brewery DB node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **City** (`city`): Optional city filter, for example Portland.
- **State or region** (`state`): Optional state or region filter.
- **Results to return** (`perPage`): Use 1 to 200.
- **Brewery ID** (`breweryId`): Copy the id from a List breweries result.

**Operations.** List breweries (GET /breweries), Get brewery (GET /breweries/{breweryId}), Get brewery totals (GET /breweries/meta).

### BestTime

`app.besttime` · Base URL: `https://besttime.app/api/v1`

**What it does.** Forecast how busy a venue is by hour with BestTime foot-traffic data.

**How to use.** 1. Add the BestTime node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **BestTime private key** (`token`): Create a key set in BestTime account settings. The private key creates new forecasts and is sent as the api_key_private query parameter.
- **BestTime public key** (`publicToken`): Used to read forecasts that already exist, sent as api_key_public.
- **Venue name** (`venueName`): Name of the place to forecast.
- **Venue address** (`venueAddress`): Full street address so BestTime can find the right venue.
- **Venue ID** (`venueId`): The venue_id returned by Create venue forecast.
- **Day of week** (`dayInt`): 0 is Monday, 1 is Tuesday, and so on to 6 for Sunday.

**Operations.** Create venue forecast (POST /forecasts), Get hourly busyness for a day (GET /forecasts/day/raw), Get weekly forecast (GET /forecasts/week).

### SeatGeek

`app.seatgeek` · Base URL: `https://api.seatgeek.com/2`

**What it does.** Search live events, performers, and venues with the SeatGeek Platform API.

**How to use.** 1. Add the SeatGeek node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **SeatGeek client ID** (`token`): Create an app at seatgeek.com/account/develop and copy the client ID. It is sent as the client_id query parameter.
- **Search text** (`query`): Event, artist, team, or venue text to look for.
- **Results to return** (`perPage`): Use 1 to 100.

**Operations.** Search events (GET /events), Search performers (GET /performers), Search venues (GET /venues).

### Ticketmaster

`app.ticketmaster` · Base URL: `https://app.ticketmaster.com/discovery/v2`

**What it does.** Search Ticketmaster events, attractions, and venues by keyword, city, or date.

**How to use.** 1. Add the Ticketmaster node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Ticketmaster API key** (`token`): Register at developer.ticketmaster.com and copy the Consumer Key from your default app. It is sent as the apikey query parameter.
- **Keyword** (`keyword`): Words to match in the event name.
- **City** (`city`): Optional city to narrow the search.
- **Results per page** (`size`): Use 1 to 200.
- **Page** (`page`): Page number starting at 0.

**Operations.** Search events (GET /events.json), Search attractions (GET /attractions.json), Search venues (GET /venues.json).

### Bandsintown

`app.bandsintown` · Base URL: `https://rest.bandsintown.com`

**What it does.** Read artist profiles and upcoming tour dates from the Bandsintown API.

**How to use.** 1. Add the Bandsintown node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Bandsintown app ID** (`token`): Get an app ID from Bandsintown for Artists under Settings → General → API Key, or through their partner program. It is sent as the app_id query parameter.
- **Artist name** (`artistName`): Artist name as it appears on Bandsintown.
- **Which events** (`date`): Choose upcoming, past, or all events.

**Operations.** Get artist (GET /artists/{artistName}), Get artist events (GET /artists/{artistName}/events).

### Etherscan

`app.etherscan` · Base URL: `https://api.etherscan.io/v2/api`

**What it does.** Read EVM wallet balances, recent transactions, and gas prices from Etherscan.

**How to use.** 1. Add the Etherscan node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Etherscan API key** (`token`): Create a free key at etherscan.io/myapikey. The key is sent as the apikey query parameter.
- **Chain ID** (`chainid`): Chain ID to query. Use 1 for Ethereum, 137 for Polygon, 42161 for Arbitrum, or 10 for Optimism.
- **Wallet address** (`address`): The public wallet address to check. The result is the balance in wei.
- **Block tag** (`tag`): Which block to read the balance at. latest is the current balance.
- **Page** (`page`): Page number to read. Start at 1.
- **Transactions per page** (`offset`): How many transactions to return, up to 100.
- **Sort order** (`sort`): Newest first or oldest first.

**Operations.** Get wallet balance (GET /), List wallet transactions (GET /), Get gas prices (GET /).

### Blockfrost

`app.blockfrost` · Base URL: `https://cardano-mainnet.blockfrost.io/api/v0`

**What it does.** Read Cardano blocks, addresses, and stake pools through the Blockfrost API.

**How to use.** 1. Add the Blockfrost node from the palette. 2. Pick an operation. 3. Get your blockfrost project id and paste it as the project_id value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Blockfrost project ID** in the `project_id` header. Create a project in the Blockfrost dashboard and copy its project ID. Mainnet IDs start with mainnet.

**Field notes.**

- **Cardano address** (`address`): The public Cardano address to look up.
- **Pool ID** (`poolId`): The stake pool ID, starting with pool.

**Operations.** Get latest block (GET /blocks/latest), Get address info (GET /addresses/{address}), Get stake pool info (GET /pools/{poolId}).

### BlockCypher

`app.blockcypher` · Base URL: `https://api.blockcypher.com/v1`

**What it does.** Look up Bitcoin blocks, address balances, and address details with BlockCypher.

**How to use.** 1. Add the BlockCypher node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **BlockCypher token (optional)** (`token`): Leave blank for the free public limits. Add a token from blockcypher.com to raise rate limits.
- **Bitcoin address** (`address`): The public Bitcoin address to check. The result is in satoshis.
- **Transactions to include** (`limit`): How many recent transactions to include.

**Operations.** Get Bitcoin main chain (GET /btc/main), Get address balance (GET /btc/main/addrs/{address}/balance), Get address details (GET /btc/main/addrs/{address}).

### Blockchain.com

`app.blockchain-info` · Base URL: `https://blockchain.info`

**What it does.** Read Bitcoin prices, network stats, and address data from Blockchain.com.

**How to use.** 1. Add the Blockchain.com node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Bitcoin address** (`address`): The public Bitcoin address to read.
- **Transactions to include** (`limit`): How many recent transactions to include.

**Operations.** Get market ticker (GET /ticker), Get network stats (GET /stats), Get address data (GET /rawaddr/{address}).

### mempool.space

`app.mempool-space` · Base URL: `https://mempool.space/api`

**What it does.** Check Bitcoin fees, difficulty adjustments, and address activity with mempool.space.

**How to use.** 1. Add the mempool.space node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Bitcoin address** (`address`): The public Bitcoin address to look up.

**Operations.** Get recommended fees (GET /v1/fees/recommended), Get difficulty adjustment (GET /v1/difficulty-adjustment), Get address info (GET /address/{address}).

### CryptoCompare

`app.cryptocompare` · Base URL: `https://min-api.cryptocompare.com/data`

**What it does.** Get crypto prices, full market data, and daily price history from CryptoCompare.

**How to use.** 1. Add the CryptoCompare node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Coin symbol** (`fsym`): The coin to price, for example BTC or ETH.
- **Currency symbols** (`tsyms`): One or more target currencies separated by commas.
- **Currency symbol** (`tsym`): The target currency, for example USD.
- **Days of history** (`limit`): How many daily points to return, from 1 to 2000.

**Operations.** Get price (GET /price), Get full price data (GET /pricemultifull), Get daily price history (GET /v2/histoday).

### Kraken

`app.kraken` · Base URL: `https://api.kraken.com/0`

**What it does.** Read public Kraken market tickers, trading pairs, and recent trades.

**How to use.** 1. Add the Kraken node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Trading pair** (`pair`): The Kraken pair name, for example XBTUSD or ETHUSD.
- **Asset filter (optional)** (`asset`): Leave blank for all pairs, or enter an asset such as XBT to filter.
- **Number of trades** (`count`): How many recent trades to return.

**Operations.** Get ticker (GET /public/Ticker), List asset pairs (GET /public/AssetPairs), Get recent trades (GET /public/Trades).

### OpenSea

`app.opensea` · Base URL: `https://api.opensea.io/api/v2`

**What it does.** Browse NFT collections and read NFTs owned by a wallet through OpenSea.

**How to use.** 1. Add the OpenSea node from the palette. 2. Pick an operation. 3. Get your opensea api key and paste it as the X-API-KEY value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **OpenSea API key** in the `X-API-KEY` header. Create an API key at docs.opensea.io/reference/api-keys. It is sent in the X-API-KEY header.

**Field notes.**

- **Chain** (`chain`): The blockchain to list collections from.
- **Collections to return** (`limit`): How many collections to return, up to 100.
- **Collection slug** (`collectionSlug`): The last part of the collection URL on OpenSea, for example doodles-official.
- **Wallet address** (`address`): The public wallet address to inspect.

**Operations.** List collections (GET /collections), Get collection (GET /collections/{collectionSlug}), List NFTs owned by a wallet (GET /chain/{chain}/account/{address}/nfts).

### AviationStack

`app.aviationstack` · Base URL: `https://api.aviationstack.com/v1`

**What it does.** Track real-time flights and look up airports, airlines, and routes with AviationStack.

**How to use.** 1. Add the AviationStack node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **API access key** (`token`): Create a free key at aviationstack.com and paste the access key here.
- **Max results** (`limit`): How many records to return. The free plan allows small limits.
- **Offset** (`offset`): How many records to skip. Use 0 for the first page.
- **Flight IATA (optional)** (`flightIata`): Filter by flight number, for example AA100. Leave blank to list many flights.
- **Departure airport (optional)** (`depIata`): Three-letter departure airport code, for example JFK.
- **Arrival airport (optional)** (`arrIata`): Three-letter arrival airport code, for example LAX.
- **Search (optional)** (`search`): Part of an airport name or code. Leave blank to list airports.

**Operations.** List flights (GET /flights), List airports (GET /airports), List airlines (GET /airlines), List routes (GET /routes).

### OpenSky Network

`app.opensky` · Base URL: `https://opensky-network.org/api`

**What it does.** Read live aircraft positions and flight history from the free OpenSky Network API.

**How to use.** 1. Add the OpenSky Network node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **South latitude (optional)** (`lamin`): Southern edge of the map area. Fill all four bounds or leave all four blank.
- **North latitude (optional)** (`lamax`): Northern edge of the map area.
- **West longitude (optional)** (`lomin`): Western edge of the map area.
- **East longitude (optional)** (`lomax`): Eastern edge of the map area.
- **Aircraft ICAO24 code** (`icao24`): Six-character hex code from the aircraft transponder.
- **Start time (Unix seconds)** (`begin`): Start of the time range as Unix seconds, for example 2024-01-01 is 1704067200.
- **End time (Unix seconds)** (`end`): End of the time range as Unix seconds. Keep ranges short.
- **Airport ICAO code** (`airport`): Four-letter ICAO airport code, for example EDDF.

**Operations.** Live aircraft states (GET /states/all), Flights by aircraft (GET /flights/aircraft), Arrivals at airport (GET /flights/arrival).

### Aviation Weather

`app.aviationweather` · Base URL: `https://aviationweather.gov/api/data`

**What it does.** Read METAR observations and TAF forecasts from the free NOAA Aviation Weather Center API. No key is needed. NOAA may block browser cross-origin requests, so use the server edition if a browser call fails.

**How to use.** 1. Add the Aviation Weather node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Station IDs** (`ids`): ICAO station codes separated by commas, for example KMCI,KORD.
- **Hours back** (`hours`): How many hours of reports to return.

**Operations.** Get METAR reports (GET /metar), Get TAF forecasts (GET /taf).

### ADSBDB

`app.adsbdb` · Base URL: `https://api.adsbdb.com/v0`

**What it does.** Look up aircraft details and flight routes by registration, Mode-S hex code, or callsign. No API key is needed.

**How to use.** 1. Add the ADSBDB node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Registration or Mode-S hex** (`aircraft`): Aircraft registration (for example G-EUUU) or Mode-S hex code (for example 4009F4).
- **Callsign to include (optional)** (`withCallsign`): Add a callsign to also get the current flight route in the response.
- **Callsign (ICAO or IATA)** (`callsign`): Flight callsign, for example BAW123 or BA123.

**Operations.** Look up aircraft (GET /aircraft/{aircraft}), Look up flight route by callsign (GET /callsign/{callsign}).

### TomTom Maps

`app.tomtom` · Base URL: `https://api.tomtom.com`

**What it does.** Geocode addresses, reverse geocode coordinates, and plan routes with the TomTom Maps API.

**How to use.** 1. Add the TomTom Maps node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **TomTom API key** (`token`): Create a key in the TomTom developer portal at developer.tomtom.com and paste it here.
- **Address or place** (`query`): The street address, city, or place name to find.
- **Max results** (`limit`): How many matching places to return.
- **Country filter (optional)** (`countrySet`): Comma-separated country codes such as US,CA. Leave blank to search all countries.
- **Latitude,longitude** (`position`): Latitude and longitude separated by a comma.
- **Start and end points** (`locations`): Start and end points separated by a colon. Each point is latitude,longitude.
- **Travel mode (optional)** (`travelMode`): car, truck, taxi, bus, van, motorcycle, bicycle, or pedestrian. Leave blank for car.

**Operations.** Geocode an address (GET /search/2/geocode/{query}.json), Reverse geocode a point (GET /search/2/reverseGeocode/{position}.json), Plan a route (GET /routing/1/calculateRoute/{locations}/json).

### what3words

`app.what3words` · Base URL: `https://api.what3words.com/v3`

**What it does.** Convert between three-word addresses and latitude/longitude, and suggest three-word addresses as you type.

**How to use.** 1. Add the what3words node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **what3words API key** (`token`): Get a free key at accounts.what3words.com. The free plan covers autosuggest; paid plans unlock conversions.
- **Three-word address** (`words`): Enter three words with dots, for example filled.count.soap. The /// prefix is optional.
- **Latitude,longitude** (`coordinates`): Latitude and longitude separated by a comma.
- **Language code** (`language`): Two-letter language code for the returned words, for example en.
- **Partial three-word address** (`input`): Start typing three words with dots to get valid suggestions.
- **Focus point (optional)** (`focus`): Latitude,longitude to prefer nearby suggestions.

**Operations.** Convert three words to coordinates (GET /convert-to-coordinates), Convert coordinates to three words (GET /convert-to-3wa), Suggest three-word addresses (GET /autosuggest).

### Open Charge Map

`app.openchargemap` · Base URL: `https://api.openchargemap.io/v3`

**What it does.** Find electric vehicle charging stations and lookup reference data from the Open Charge Map API.

**How to use.** 1. Add the Open Charge Map node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Open Charge Map API key** (`token`): Create a free API key at openchargemap.org and paste it here.
- **Latitude (optional)** (`latitude`): Center latitude for a nearby search, for example 51.5074.
- **Longitude (optional)** (`longitude`): Center longitude for a nearby search, for example -0.1278.
- **Radius in km** (`distance`): Search radius around the latitude and longitude, in kilometers.
- **Max results** (`maxResults`): How many charging stations to return.

**Operations.** Find charging stations (GET /poi), Get reference data (GET /referencedata).

### Transitland

`app.transitland` · Base URL: `https://transit.land/api/v2/rest`

**What it does.** Search public transit feeds, stops, and routes by city or name with the Transitland v2 REST API.

**How to use.** 1. Add the Transitland node from the palette. 2. Pick an operation. 3. Get your transitland api key and paste it as the apikey value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Transitland API key** in the `apikey` header. Create an API key at transit.land. It is sent in the apikey header on each request.

**Field notes.**

- **Feed type (optional)** (`spec`): gtfs, gtfs-rt, gbfs, or mds. Leave blank to list all feed types.
- **Search text (optional)** (`search`): Part of a feed name or location. Leave blank to list feeds.
- **Latitude (optional)** (`latitude`): Latitude for a nearby stop search. Fill latitude, longitude, and radius together.
- **Longitude (optional)** (`longitude`): Longitude for a nearby stop search.
- **Radius in meters** (`radius`): Search radius in meters when latitude and longitude are set. The maximum is 10000.
- **Feed Onestop ID (optional)** (`feedOnestopId`): Limit results to one feed, for example f-9q9-bart.

**Operations.** Search transit feeds (GET /feeds), Find transit stops (GET /stops), Search transit routes (GET /routes).

### ShipEngine

`app.shipengine` · Base URL: `https://api.shipengine.com/v1`

**What it does.** List shipments, labels, and carriers, and track packages with ShipEngine.

**How to use.** 1. Add the ShipEngine node from the palette. 2. Pick an operation. 3. Get your shipengine api key and paste it as the API-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **ShipEngine API key** in the `API-Key` header. Copy an API key from the ShipEngine dashboard under API Keys. Test keys work without buying labels.

**Field notes.**

- **Page** (`page`): Page number to read, starting at 1.
- **Page size** (`pageSize`): How many shipments each page returns, up to 100.
- **Label status** (`labelStatus`): Optional: processing, completed, error, or voided. Leave blank for all labels.
- **Carrier code** (`carrierCode`): Carrier code from the carrier list, for example usps, ups, fedex, or dhl_express.
- **Tracking number** (`trackingNumber`): The tracking number to look up.

**Operations.** List shipments (GET /shipments), List carriers (GET /carriers), List labels (GET /labels), Track a package (GET /tracking).

### Shippo

`app.shippo` · Base URL: `https://api.goshippo.com`

**What it does.** Create shipments, compare shipping rates, and list labels and tracks in Shippo.

**How to use.** 1. Add the Shippo node from the palette. 2. Pick an operation. 3. Get your shippo api token and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Shippo API token** in the `Authorization` header. Enter ShippoToken followed by your token, for example: ShippoToken shippo_test_abc123. Test tokens are free.

**Field notes.**

- **Page** (`page`): Page number to read, starting at 1.
- **Shipment ID** (`shipmentId`): The shipment object ID from a list or create step.
- **From address (JSON)** (`addressFrom`): Sender address as JSON. Use {{ $json.field }} to fill values from earlier steps.
- **To address (JSON)** (`addressTo`): Recipient address as JSON.
- **Parcels (JSON)** (`parcels`): One or more parcels as a JSON list with size and weight.

**Operations.** List shipments (GET /shipments/), Get shipment (GET /shipments/{shipmentId}/), List label transactions (GET /transactions/), Create shipment and get rates (POST /shipments/).

### AfterShip

`app.aftership` · Base URL: `https://api.aftership.com/tracking/2026-07`

**What it does.** Track packages, create tracking records, and list couriers with AfterShip.

**How to use.** 1. Add the AfterShip node from the palette. 2. Pick an operation. 3. Get your aftership api key and paste it as the as-api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **AfterShip API key** in the `as-api-key` header. Create an API key under AfterShip Settings → API keys and paste it here.

**Field notes.**

- **Limit** (`limit`): How many trackings to return (1 to 200).
- **Search keyword** (`keyword`): Optional tracking number, order ID, or title text to filter by.
- **Tracking number** (`trackingNumber`): The tracking number the carrier gave you.
- **Courier code** (`slug`): Optional courier code, for example usps or dhl-germany. Leave blank to let AfterShip detect it.
- **Only active couriers** (`active`): Optional: true lists only couriers you have enabled. Leave blank for all couriers.

**Operations.** List trackings (GET /trackings), Create tracking (POST /trackings), List couriers (GET /couriers).

### 17TRACK

`app.17track` · Base URL: `https://api.17track.net/track/v2.4`

**What it does.** Register tracking numbers and fetch tracking details for carriers worldwide with 17TRACK.

**How to use.** 1. Add the 17TRACK node from the palette. 2. Pick an operation. 3. Get your 17track api key and paste it as the 17token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **17TRACK API key** in the `17token` header. Copy your API key from the 17TRACK API admin page under Settings → Security.

**Field notes.**

- **Tracking number** (`trackingNumber`): The tracking number to register. 17TRACK then tracks it in the background.
- **Carrier code** (`carrier`): Optional numeric 17TRACK carrier code. Leave blank to detect the carrier automatically.
- **Tag** (`tag`): Optional label to help find this shipment later, for example your order number.
- **Page** (`page`): Page number to read, starting at 1.
- **Filter by tracking numbers** (`filterNumbers`): Optional comma-separated tracking numbers, up to 200.

**Operations.** Register tracking number (POST /register), Get tracking details (POST /gettrackinfo), Search trackings (POST /gettracklist), Get quota (POST /getquota).

### Ship24

`app.ship24` · Base URL: `https://api.ship24.com/public/v1`

**What it does.** Track shipments from many couriers, check results, and list couriers with Ship24.

**How to use.** 1. Add the Ship24 node from the palette. 2. Pick an operation. 3. Get your ship24 api key from your Ship24 account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Ship24 API key** (sent as Bearer token). Copy an API key from the Ship24 dashboard under Integrations → API keys.

**Field notes.**

- **Tracking number** (`trackingNumber`): The tracking number to track. Ship24 detects the courier when it can.
- **Tracker ID** (`trackerId`): The trackerId returned by Create tracker or Track a shipment now.

**Operations.** Track a shipment now (POST /trackers/track), Create tracker (POST /trackers), Get tracker results (GET /trackers/{trackerId}/results), List couriers (GET /couriers).

### TrackingMore

`app.trackingmore` · Base URL: `https://api.trackingmore.com/v4`

**What it does.** Create and read tracking records, and list supported couriers with TrackingMore.

**How to use.** 1. Add the TrackingMore node from the palette. 2. Pick an operation. 3. Get your trackingmore api key and paste it as the Tracking-Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **TrackingMore API key** in the `Tracking-Api-Key` header. Create an API key in the TrackingMore admin portal under Developer → API Key.

**Field notes.**

- **Tracking number** (`trackingNumber`): The tracking number from the carrier.
- **Courier code** (`courierCode`): Carrier code from the TrackingMore courier list, for example usps, fedex, or dhl.
- **Tracking numbers** (`trackingNumbers`): One or more tracking numbers separated by commas.

**Operations.** Create tracking (POST /trackings/create), Get tracking results (GET /trackings/get), List all couriers (GET /couriers/all).

### Delhivery

`app.delhivery` · Base URL: `https://track.delhivery.com`

**What it does.** Track Delhivery packages and check Indian pincode serviceability with Delhivery.

**How to use.** 1. Add the Delhivery node from the palette. 2. Pick an operation. 3. Get your delhivery api token and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Delhivery API token** in the `Authorization` header. Enter Token followed by your token, for example: Token abc123. Copy the token from Delhivery One under Settings → API Setup. Use staging-express.delhivery.com for a staging token.

**Field notes.**

- **Waybill number** (`waybill`): The Delhivery waybill (AWB) number from the shipping label.
- **Order reference ID** (`refIds`): Your own order reference ID from the store.
- **Pincode** (`pincode`): Six-digit Indian pincode to check for pickup and delivery.

**Operations.** Track by waybill (GET /api/v1/packages/json/), Track by order reference (GET /api/v1/packages/json/), Check pincode serviceability (GET /c/api/pin-codes/json/).

### Shiprocket

`app.shiprocket` · Base URL: `https://apiv2.shiprocket.in/v1/external`

**What it does.** List orders, read order details, and track shipments with Shiprocket.

**How to use.** 1. Add the Shiprocket node from the palette. 2. Pick an operation. 3. Get your shiprocket api token from your Shiprocket account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Shiprocket API token** (sent as Bearer token). Create an API user under Shiprocket Settings → API → API Users. Get a token from POST https://apiv2.shiprocket.in/v1/external/auth/login with the API user email and password, then paste the token here. Tokens last about 10 days.

**Field notes.**

- **Page** (`page`): Page number to read, starting at 1.
- **Search** (`search`): Optional order number, customer name, or phone text to filter by.
- **Order ID** (`id`): The Shiprocket order ID from a list or order step.
- **Shipment ID** (`shipmentId`): The Shiprocket shipment ID from the order details.

**Operations.** List orders (GET /orders), Get order (GET /orders/show/{id}), Track shipment (GET /courier/track/shipment/{shipmentId}).

### QuickBooks Online

`app.quickbooks` · Base URL: `https://quickbooks.api.intuit.com/v3/company`

**What it does.** Query invoices, customers, and other records in QuickBooks Online.

**How to use.** 1. Add the QuickBooks Online node from the palette. 2. Pick an operation. 3. Get your quickbooks access token from your QuickBooks Online account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **QuickBooks access token** (sent as Bearer token). Connect your Intuit app with OAuth 2.0 and paste the access token here. Tokens expire after about one hour; refresh them in your OAuth flow. Sandbox tokens work with sandbox company IDs only.

**Field notes.**

- **Company ID (Realm ID)** (`realmId`): The numeric company ID from your QuickBooks Online company or the Intuit developer dashboard. Every request needs it.
- **Query** (`query`): A QuickBooks query. Examples: select * from Customer, or select * from Invoice where Balance > '0'.
- **Invoice ID** (`invoiceId`): The QuickBooks invoice ID. Find it in the query result Id field.
- **Customer ID** (`customerId`): The QuickBooks customer ID from a query result.

**Operations.** Run query (GET /{realmId}/query), Get invoice (GET /{realmId}/invoice/{invoiceId}), Get customer (GET /{realmId}/customer/{customerId}).

### FreshBooks

`app.freshbooks` · Base URL: `https://api.freshbooks.com`

**What it does.** List invoices, clients, and expenses in a FreshBooks account.

**How to use.** 1. Add the FreshBooks node from the palette. 2. Pick an operation. 3. Get your freshbooks access token from your FreshBooks account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **FreshBooks access token** (sent as Bearer token). Create an app at FreshBooks Developers and complete the OAuth 2.0 flow. Paste the access token here; it expires, so refresh it in your OAuth flow.

**Field notes.**

- **Account ID** (`accountId`): Your FreshBooks account ID. Open Account & Settings or call /auth/api/v1/users/me to find the account id.
- **Items per page** (`perPage`): How many invoices to return for each page.

**Operations.** List invoices (GET /accounting/account/{accountId}/invoices/invoices), List clients (GET /accounting/account/{accountId}/users/clients), List expenses (GET /accounting/account/{accountId}/expenses/expenses).

### Zoho Books

`app.zoho-books` · Base URL: `https://zohoapis.com/books/v3`

**What it does.** Read invoices, contacts, and expenses from a Zoho Books organization.

**How to use.** 1. Add the Zoho Books node from the palette. 2. Pick an operation. 3. Get your authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Authorization value** in the `Authorization` header. Paste the full value: Zoho-oauthtoken followed by a space and your OAuth access token. Create the token in the Zoho API Console. Base URL setting: **API base URL**. Use the base URL for your Zoho data center: https://zohoapis.com/books/v3 (US), https://zohoapis.eu/books/v3 (EU), https://zohoapis.in/books/v3 (India), https://zohoapis.com.au/books/v3 (Australia), or the matching regional domain.

**Field notes.**

- **Organization ID** (`organizationId`): The numeric Zoho Books organization ID. Open Settings → Organizations, or call List organizations with no ID to find it.
- **Items per page** (`perPage`): How many invoices to return for each page.

**Operations.** List invoices (GET /invoices), List contacts (GET /contacts), List expenses (GET /expenses).

### Invoice Ninja

`app.invoice-ninja` · Base URL: `https://invoicing.co`

**What it does.** List invoices, clients, and payments in Invoice Ninja v5.

**How to use.** 1. Add the Invoice Ninja node from the palette. 2. Pick an operation. 3. Get your api token and paste it as the X-API-TOKEN value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API token** in the `X-API-TOKEN` header. In Invoice Ninja open Settings → Account Management → Integrations → API Tokens and create a token. Paste it here. The node adds the required X-Requested-With header for you. Base URL setting: **Server URL**. Keep https://invoicing.co for the hosted service, or enter your own HTTPS address for a self-hosted Invoice Ninja v5 install.

**Field notes.**

- **Items per page** (`perPage`): How many invoices to return for each page.

**Operations.** List invoices (GET /api/v1/invoices), List clients (GET /api/v1/clients), List payments (GET /api/v1/payments).

### FreeAgent

`app.freeagent` · Base URL: `https://api.freeagent.com/v2`

**What it does.** List invoices, contacts, and expenses in FreeAgent accounting.

**How to use.** 1. Add the FreeAgent node from the palette. 2. Pick an operation. 3. Get your freeagent access token from your FreeAgent account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **FreeAgent access token** (sent as Bearer token). Register an app at FreeAgent Developers and complete the OAuth 2.0 flow. Paste the access token here. The node sends a User-Agent header, which FreeAgent requires.

**Field notes.**

- **Items per page** (`perPage`): How many invoices to return for each page.

**Operations.** List invoices (GET /invoices), List contacts (GET /contacts), List expenses (GET /expenses).

### sevDesk

`app.sevdesk` · Base URL: `https://my.sevdesk.de/api/v1`

**What it does.** Read invoices and contacts from a sevDesk accounting account.

**How to use.** 1. Add the sevDesk node from the palette. 2. Pick an operation. 3. Get your api token and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **API token** in the `Authorization` header. In sevDesk open the user menu → Extensions (Erweiterungen) → Integrations and reveal your API token. Paste the raw token with no Bearer prefix; sevDesk expects it as the whole Authorization header value.

**Field notes.**

- **Items to return** (`limit`): How many invoices to return. sevDesk allows 1 to 1000 per request.
- **Invoice ID** (`invoiceId`): The numeric invoice ID from the List invoices result.

**Operations.** List invoices (GET /Invoice), Get invoice (GET /Invoice/{invoiceId}), List contacts (GET /Contact).

### Holded

`app.holded` · Base URL: `https://api.holded.com`

**What it does.** Read invoices and contacts from a Holded accounting workspace.

**How to use.** 1. Add the Holded node from the palette. 2. Pick an operation. 3. Get your holded api key from your Holded account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Holded API key** (sent as Bearer token). In Holded go to Settings → Developers or Settings → API and create an API token. Copy it once; it is sent as a Bearer token and needs the sales:invoices.read and contacts:contacts.read scopes.

**Field notes.**

- **Items per page** (`limit`): How many invoices to return. Holded allows up to 200 per page.
- **Cursor (next page)** (`cursor`): Leave blank for the first page. Paste the cursor value from the previous response to get the next page.
- **Invoice ID** (`invoiceId`): The invoice id from the List invoices result.

**Operations.** List invoices (GET /api/v2/invoices), Get invoice (GET /api/v2/invoices/{invoiceId}), List contacts (GET /api/v2/contacts).

### Clio

`app.clio` · Base URL: `https://app.clio.com/api/v4`

**What it does.** List matters, contacts, and time entries in Clio legal practice software.

**How to use.** 1. Add the Clio node from the palette. 2. Pick an operation. 3. Get your clio access token from your Clio account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Clio access token** (sent as Bearer token). Create an app at Clio Developers and complete the OAuth 2.0 flow. Paste the access token here. A token for one region does not work with another region URL. Base URL setting: **API base URL (region)**. Use the base URL for your Clio account region: https://app.clio.com/api/v4 (US), https://eu.app.clio.com/api/v4 (EU), https://ca.app.clio.com/api/v4 (Canada), or https://au.app.clio.com/api/v4 (Australia).

**Field notes.**

- **Items to return** (`limit`): How many records to ask for. Most services return fewer on small plans.

**Operations.** List matters (GET /matters.json), List contacts (GET /contacts.json), List time entries (GET /activities.json).

### Printful

`app.printful` · Base URL: `https://api.printful.com`

**What it does.** List print-on-demand products and orders, and calculate shipping rates in Printful.

**How to use.** 1. Add the Printful node from the palette. 2. Pick an operation. 3. Get your printful private token from your Printful account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Printful private token** (sent as Bearer token). Create a private token in the Printful Developer Portal and assign the scopes you need, such as products/read, orders/read, and shipping/read. Account-level tokens may also need an X-PF-Store-Id header; add that through a saved HTTP connection.

**Field notes.**

- **Category ID filter** (`categoryId`): Optional. Only return products in this Printful catalog category.
- **Status filter** (`status`): Optional. For example draft, pending, inprocess, fulfilled, or canceled. Leave blank for all orders.
- **Recipient country code** (`recipientCountryCode`): Two-letter country code, for example US, GB, or DE.
- **Recipient ZIP or postal code** (`recipientZip`): Optional, but a postal code gives more accurate rates.
- **Items (JSON)** (`items`): A JSON list of items, each with variant_id and quantity.

**Operations.** List catalog products (GET /products), List orders (GET /orders), Calculate shipping rates (POST /shipping/rates).

### Printify

`app.printify` · Base URL: `https://api.printify.com/v1`

**What it does.** List Printify shops, products, and orders to track print-on-demand sales.

**How to use.** 1. Add the Printify node from the palette. 2. Pick an operation. 3. Get your printify personal access token from your Printify account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Printify personal access token** (sent as Bearer token). In Printify, open My Profile → Connections → API tokens and generate a token with the shop, product, and order scopes you need.

**Field notes.**

- **Shop ID** (`shopId`): Copy the shop ID from the List shops result.
- **Results per page** (`limit`): How many products to return, up to 50.
- **Page** (`page`): Page number to read, starting at 1.
- **Status filter** (`status`): Optional. Pick a status to narrow the list.

**Operations.** List shops (GET /shops.json), List shop products (GET /shops/{shopId}/products.json), List shop orders (GET /shops/{shopId}/orders.json).

### Recharge

`app.recharge` · Base URL: `https://api.rechargeapps.com`

**What it does.** List Recharge subscriptions, customers, and orders for recurring billing stores.

**How to use.** 1. Add the Recharge node from the palette. 2. Pick an operation. 3. Get your recharge api token and paste it as the X-Recharge-Access-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Recharge API token** in the `X-Recharge-Access-Token` header. In Recharge, open Apps and integrations → API tokens (or the store API settings) and create a token with read_subscriptions, read_customers, and read_orders scopes.

**Field notes.**

- **Results per page** (`limit`): How many subscriptions to return, from 1 to 250.
- **Cursor** (`cursor`): Optional. Paste next_cursor from a past response to get the next page.
- **Status filter** (`status`): Optional. Only return subscriptions with this status.
- **Email filter** (`email`): Optional. Only return customers with this email address.

**Operations.** List subscriptions (GET /subscriptions), List customers (GET /customers), List orders (GET /orders).

### Medusa

`app.medusa` · Base URL: `https://your-store.example.com`

**What it does.** Read products, orders, and customers from your Medusa commerce Admin API.

**How to use.** 1. Add the Medusa node from the palette. 2. Pick an operation. 3. Get your medusa authorization value and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Medusa authorization value** in the `Authorization` header. Paste the full Authorization value: 'Basic <secret API key>' or 'Bearer <admin JWT>'. Create a secret API key in Medusa Admin under Settings → API Keys, or get a JWT by signing in as an admin user. Base URL setting: **Medusa site URL**. The URL of your Medusa server, for example https://shop.example.com. Do not add a slash at the end.

**Field notes.**

- **Results per page** (`limit`): How many products to return.
- **Offset** (`offset`): How many records to skip before returning results.

**Operations.** List products (GET /admin/products), List orders (GET /admin/orders), List customers (GET /admin/customers).

### ShipStation

`app.shipstation` · Base URL: `https://ssapi.shipstation.com`

**What it does.** List orders, shipments, and carriers from your ShipStation account (API v1).

**How to use.** 1. Add the ShipStation node from the palette. 2. Pick an operation. 3. Enter your shipstation api key and shipstation api secret, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **ShipStation API key** and **ShipStation API secret**. In ShipStation, open Settings → Account → API Settings to see your API key and secret. This node uses the legacy v1 API.

**Field notes.**

- **Order status** (`orderStatus`): Optional. Pick a status to narrow the list.
- **Customer name** (`customerName`): Optional. Only return orders that match this customer name.
- **Page** (`page`): Page number to read, starting at 1.
- **Results per page** (`pageSize`): How many orders to return, up to 500.
- **Order number** (`orderNumber`): Optional. Only return shipments for this order number.
- **Tracking number** (`trackingNumber`): Optional. Only return shipments with this tracking number.

**Operations.** List orders (GET /orders), List shipments (GET /shipments), List carriers (GET /carriers).

### Channable

`app.channable` · Base URL: `https://api.channable.com/v1`

**What it does.** Read marketplace project orders from Channable for order sync automations.

**How to use.** 1. Add the Channable node from the palette. 2. Pick an operation. 3. Get your channable api token from your Channable account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Channable API token** (sent as Bearer token). In Channable, open Company settings → Channable API and generate a token. Only company owners can create tokens.

**Field notes.**

- **Company ID** (`companyId`): Your Channable company ID. Find it in the Channable app URL or company settings.
- **Project ID** (`projectId`): Copy the project ID from List company projects.
- **Status filter** (`status`): Optional. For example shipped, not_shipped, waiting, or cancelled.
- **Limit** (`limit`): How many orders to return, up to 100.
- **Offset** (`offset`): How many orders to skip before returning results.
- **Order ID** (`orderId`): The order ID from List project orders.

**Operations.** List company projects (GET /companies/{companyId}/projects), List project orders (GET /companies/{companyId}/projects/{projectId}/orders), Get one order (GET /companies/{companyId}/projects/{projectId}/orders/{orderId}).

### Faire

`app.faire` · Base URL: `https://faire.com/external-api/v2`

**What it does.** List wholesale orders and products from Faire for brand order automation.

**How to use.** 1. Add the Faire node from the palette. 2. Pick an operation. 3. Get your faire brand access token and paste it as the X-FAIRE-ACCESS-TOKEN value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Faire brand access token** in the `X-FAIRE-ACCESS-TOKEN` header. In the Faire Brand Portal, open Developer/API settings and copy your access token. OAuth apps need an extra X-FAIRE-APP-CREDENTIALS header; add it through a saved HTTP connection.

**Field notes.**

- **Results per page** (`limit`): How many orders to return, up to 50.
- **Page** (`page`): Page number to read, starting at 1.
- **Cursor** (`cursor`): Optional. Paste the cursor from a past response to get the next page.
- **Updated after** (`updatedAtMin`): Optional. ISO date or time, for example 2027-01-01T00:00:00Z. Only return orders updated after it.
- **Order ID** (`orderId`): The order ID from List orders.
- **Product ID** (`productId`): The product ID from List products.

**Operations.** List orders (GET /orders), Get one order (GET /orders/{orderId}), List products (GET /products), Get one product (GET /products/{productId}).

### Zoho Inventory

`app.zoho-inventory` · Base URL: `https://zohoapis.com/inventory/v1`

**What it does.** List items, sales orders, and contacts from Zoho Inventory for stock workflows.

**How to use.** 1. Add the Zoho Inventory node from the palette. 2. Pick an operation. 3. Get your zoho oauth access token and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Zoho OAuth access token** in the `Authorization` header. Paste the full header value 'Zoho-oauthtoken <access_token>'. Create a Server-based or Self Client app in the Zoho API Console with the ZohoInventory.items.READ, ZohoInventory.salesorders.READ, and ZohoInventory.contacts.READ scopes. Base URL setting: **API base URL**. Use https://zohoapis.com/inventory/v1 for US accounts, or zohoapis.eu, zohoapis.in, zohoapis.com.au, and other Zoho data center domains.

**Field notes.**

- **Organization ID** (`organizationId`): Find this in Zoho Inventory under Settings → Organizations. Every request needs it.
- **Page** (`page`): Page number to read, starting at 1.
- **Results per page** (`perPage`): How many items to return, up to 200.
- **Search text** (`searchText`): Optional. Search item names and SKUs.
- **Status filter** (`status`): Optional. For example draft, open, confirmed, or closed.
- **Contact name filter** (`contactName`): Optional. Only return contacts whose name matches.

**Operations.** List items (GET /items), List sales orders (GET /salesorders), List contacts (GET /contacts).

### Plausible Analytics

`app.plausible` · Base URL: `https://plausible.io/api/v1`

**What it does.** Read site traffic totals, time series, and current visitors from Plausible Analytics.

**How to use.** 1. Add the Plausible Analytics node from the palette. 2. Pick an operation. 3. Get your plausible stats api key from your Plausible Analytics account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Plausible Stats API key** (sent as Bearer token). In Plausible, open Settings → API keys, create a Stats API key, and copy it. For self-hosted Plausible, use your own instance address in a saved connection or change the base URL in a custom API node.

**Field notes.**

- **Site domain** (`siteId`): The domain exactly as shown in Plausible, for example example.com.
- **Period** (`period`): The date range to total. Pick custom to use the custom date range field.
- **Metrics** (`metrics`): Comma-separated metrics: visitors, pageviews, bounce_rate, visit_duration.
- **Custom date range** (`date`): Only for the custom period. Use YYYY-MM-DD,YYYY-MM-DD.
- **Group by** (`interval`): Use month for longer periods.

**Operations.** Get traffic totals (GET /stats/aggregate), Get traffic over time (GET /stats/timeseries), Get current visitors (GET /stats/realtime/visitors).

### Fathom Analytics

`app.fathom` · Base URL: `https://api.usefathom.com/v1`

**What it does.** Read traffic totals, live visitor counts, and site lists from Fathom Analytics.

**How to use.** 1. Add the Fathom Analytics node from the palette. 2. Pick an operation. 3. Get your fathom api token from your Fathom Analytics account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Fathom API token** (sent as Bearer token). In Fathom, open Settings → API, create a token with read access to your sites, and copy it. The token is shown once.

**Field notes.**

- **Report on** (`entity`): Use pageview for traffic and event for a named conversion event.
- **Site ID** (`siteId`): The short site ID from Fathom. Required for pageview reports; leave blank for event reports.
- **Aggregates** (`aggregates`): Pageview values: visits, uniques, pageviews, avg_duration, bounce_rate. Event values: conversions, unique_conversions, value.
- **From date** (`dateFrom`): Optional. Use YYYY-MM-DD HH:MM:SS in your report timezone.
- **Until date** (`dateTo`): Optional. Use YYYY-MM-DD HH:MM:SS in your report timezone.
- **Group by date** (`dateGrouping`): Leave blank for one total row, or pick a time grouping.
- **Group by field** (`fieldGrouping`): Optional comma-separated fields such as pathname, referrer_source, country_code, or device_type.
- **Sort by** (`sortBy`): Optional field and direction, for example pageviews:desc.
- **Row limit** (`limit`): Use 1 to 1000. Applies to grouped reports.
- **Include top pages and referrers** (`detailed`): Set to true to include the top 150 pages and referrers.

**Operations.** Get a custom traffic report (GET /aggregations), Get current visitors (GET /current_visitors), List sites (GET /sites).

### Matomo Analytics

`app.matomo` · Base URL: `https://your-matomo.example.com`

**What it does.** Read site lists and visit or page reports from a Matomo Analytics server.

**How to use.** 1. Add the Matomo Analytics node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings. Base URL setting: **Matomo URL**. Your Matomo address, for example https://analytics.example.com. Leave blank to use the placeholder; requests fail until a real URL is set.

**Field notes.**

- **Matomo token_auth** (`token`): In Matomo, open Administration → Personal → Security → Auth tokens, create a token, and paste it here. Matomo receives it as the token_auth query parameter.
- **Site ID** (`siteId`): The numeric Matomo site ID, for example 1.
- **Period** (`period`): Use range with a start date and end date.
- **Date** (`date`): Use today, yesterday, YYYY-MM-DD, or YYYY-MM-DD,YYYY-MM-DD for period range.
- **Rows to return** (`limit`): How many page titles to return, most viewed first.

**Operations.** List sites (GET /index.php), Get visit totals (GET /index.php), List page titles (GET /index.php).

### PostHog

`app.posthog` · Base URL: `https://us.posthog.com/api`

**What it does.** Read PostHog projects, insights, and dashboards, and run HogQL queries on event data.

**How to use.** 1. Add the PostHog node from the palette. 2. Pick an operation. 3. Get your posthog personal api key from your PostHog account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **PostHog personal API key** (sent as Bearer token). In PostHog, open Settings → Personal API keys, create a key with read access to projects, insights, dashboards, and query, then copy it. The key starts with phx_. Base URL setting: **API base URL**. Leave blank for PostHog US Cloud (https://us.posthog.com/api). Enter https://eu.posthog.com/api for EU Cloud or your self-hosted address followed by /api.

**Field notes.**

- **Projects per page** (`limit`): Use 1 to 100.
- **Start offset** (`offset`): Use 0 for the first page.
- **Project ID** (`projectId`): The numeric PostHog project ID.
- **HogQL query** (`sql`): Write a HogQL (SQL) query against your PostHog events. Ask for at most 100 rows by default, or add your own LIMIT.

**Operations.** List projects (GET /projects/), List insights (GET /projects/{projectId}/insights/), List dashboards (GET /projects/{projectId}/dashboards/), Run a HogQL query (POST /projects/{projectId}/query/).

### Amplitude

`app.amplitude` · Base URL: `https://amplitude.com/api/2`

**What it does.** Read event counts and the list of event names from Amplitude projects.

**How to use.** 1. Add the Amplitude node from the palette. 2. Pick an operation. 3. Enter your amplitude api key and amplitude secret key, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Amplitude API key** and **Amplitude secret key**. In Amplitude, open Settings → Projects, select your project, and copy the API key and secret key from the General tab. Enter the API key as the username and the secret key as the password.

**Field notes.**

- **Event filter JSON** (`event`): JSON with event_type and optional filters, for example {"event_type":"Sign Up"}.
- **Start date** (`start`): Use YYYYMMDD.
- **End date** (`end`): Use YYYYMMDD.
- **Metric** (`metric`): totals counts events; uniques counts users; average gives events per user.
- **Interval** (`interval`): 1 gives daily points, 7 weekly, and 30 monthly.

**Operations.** Get event counts (GET /events/segmentation), List event types (GET /events/list).

### Iterable

`app.iterable` · Base URL: `https://api.iterable.com/api`

**What it does.** Read Iterable marketing lists and user events, and track new custom events.

**How to use.** 1. Add the Iterable node from the palette. 2. Pick an operation. 3. Get your iterable api key and paste it as the Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Iterable API key** in the `Api-Key` header. In Iterable, open Settings → API keys, create a server-side API key, and copy it. The key is sent in the Api-Key header and works only with the data center where it was created. Base URL setting: **API base URL**. Leave blank for US projects (https://api.iterable.com/api). Enter https://api.eu.iterable.com/api for EU data center projects.

**Field notes.**

- **User email** (`email`): The email address on the Iterable user profile.
- **User ID** (`userId`): Optional Iterable user ID, for example an account number.
- **Event name** (`eventName`): The event name sent to Iterable.
- **Event data (JSON)** (`dataFields`): Optional JSON object with extra fields for the event. Leave blank to send none.

**Operations.** List lists (GET /lists), Get user events (GET /events/{email}), Track custom event (POST /events/track).

### Mixpanel

`app.mixpanel` · Base URL: `https://mixpanel.com/api/query`

**What it does.** Query event segmentation totals and top events from Mixpanel projects.

**How to use.** 1. Add the Mixpanel node from the palette. 2. Pick an operation. 3. Enter your service account username and service account secret, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Service account username** and **Service account secret**. In Mixpanel, open Settings → Service Accounts, create an account with access to your project, and copy its username and secret. Enter username as the username and secret as the password. Include the project ID in every query.

**Field notes.**

- **Project ID** (`projectId`): The numeric Mixpanel project ID from project settings.
- **Event name** (`event`): The exact event name, for example Sign Up.
- **From date** (`fromDate`): Use YYYY-MM-DD; the start date is included.
- **To date** (`toDate`): Use YYYY-MM-DD; the end date is included.
- **Time unit** (`unit`): How to group the counts.
- **Analysis type** (`type`): general counts events, unique counts users, and average gives events per user.
- **Events to return** (`limit`): Use 1 to 100.

**Operations.** Get event totals over time (GET /segmentation), Get today's top events (GET /events/top).

### Google Analytics 4

`app.google-analytics` · Base URL: `https://analyticsdata.googleapis.com/v1beta`

**What it does.** Run Google Analytics 4 reports, realtime reports, and metadata lookups with the Data API.

**How to use.** 1. Add the Google Analytics 4 node from the palette. 2. Pick an operation. 3. Get your google oauth access token from your Google Analytics 4 account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Google OAuth access token** (sent as Bearer token). Create an OAuth 2.0 access token with the analytics.readonly scope, for example with the OAuth 2.0 Playground. Access tokens expire after about an hour, so refresh them in your own flow.

**Field notes.**

- **Property ID** (`propertyId`): The numeric GA4 property ID, not the G-XXXX measurement ID.
- **Date ranges (JSON)** (`dateRanges`): JSON array of date ranges. Use 7daysAgo, yesterday, today, or YYYY-MM-DD dates.
- **Dimensions (JSON)** (`dimensions`): Optional JSON array of dimensions, for example [{"name":"country"}]. Leave blank for no breakdown.
- **Metrics (JSON)** (`metrics`): JSON array of metrics, for example [{"name":"activeUsers"}].

**Operations.** Run a report (POST /properties/{propertyId}:runReport), Run a realtime report (POST /properties/{propertyId}:runRealtimeReport), Get report metadata (GET /properties/{propertyId}/metadata).

### Numverify

`app.numverify` · Base URL: `https://apilayer.net/api`

**What it does.** Check that a phone number is valid and see its country, carrier, and line type.

**How to use.** 1. Add the Numverify node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **APILayer access key** (`token`): Create a free key for Numverify at apilayer.com, then paste the access key here.
- **Phone number** (`number`): Phone number to check. Use the full international number with the country prefix, or add a country code below.
- **Country code (optional)** (`countryCode`): Two-letter country code. Needed only when the number is written in local format.

**Operations.** Validate phone number (GET /validate), List supported countries (GET /countries).

### Mailboxlayer

`app.mailboxlayer` · Base URL: `https://apilayer.net/api`

**What it does.** Check an email address for valid syntax, a real mail domain, and a working mailbox.

**How to use.** 1. Add the Mailboxlayer node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **APILayer access key** (`token`): Create a free key for Mailboxlayer at apilayer.com, then paste the access key here.
- **Email address** (`email`): The address to check. Use {{ $json.email }} to read it from an earlier step.
- **Mailbox check** (`smtp`): Set to 1 to ask the mail server if the mailbox exists. Set to 0 for a faster syntax and domain check.
- **Catch-all check** (`catchAll`): Set to 1 to find domains that accept every address. This takes longer.
- **Email addresses** (`emails`): Comma-separated email addresses. Bulk checks need a Professional Plus or Enterprise Plus plan.

**Operations.** Check email address (GET /check), Check many email addresses (GET /bulk_check).

### ZeroBounce

`app.zerobounce` · Base URL: `https://api.zerobounce.net/v2`

**What it does.** Validate email addresses and check how many ZeroBounce credits your account has left.

**How to use.** 1. Add the ZeroBounce node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **ZeroBounce API key** (`token`): Find your API key in the ZeroBounce account dashboard and paste it here.
- **Email address** (`email`): The address to validate. Use {{ $json.email }} to read it from an earlier step.
- **Signup IP address (optional)** (`ipAddress`): The IP address where the email signed up. Leave blank if you do not know it.

**Operations.** Validate email address (GET /validate), Get credit balance (GET /getcredits).

### NeverBounce

`app.neverbounce` · Base URL: `https://api.neverbounce.com/v4`

**What it does.** Check one email address in real time and read account credit and job counts.

**How to use.** 1. Add the NeverBounce node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **NeverBounce API key** (`token`): Copy the API key from your NeverBounce account settings and paste it here.
- **Email address** (`email`): The address to verify. Each check uses one credit.
- **Include address details** (`addressInfo`): Set to 1 to return parsed details about the address.
- **Include credit details** (`creditsInfo`): Set to 1 to add your remaining credit count to the response.

**Operations.** Verify one email (GET /single/check), Get account info (GET /account/info).

### Kickbox

`app.kickbox` · Base URL: `https://api.kickbox.com/v2`

**What it does.** Verify an email address in real time and check remaining Kickbox verification credits.

**How to use.** 1. Add the Kickbox node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Kickbox API key** (`token`): Copy the API key from the Kickbox dashboard and paste it here.
- **Email address** (`email`): The address to verify. Each check uses one credit.
- **Timeout in milliseconds** (`timeout`): How long to wait for the mail server. Use 6000 for most checks; the maximum is 30000.

**Operations.** Verify email address (GET /verify), Get credit balance (GET /balance).

### IPQualityScore

`app.ipqualityscore` · Base URL: `https://ipqualityscore.com/api/json`

**What it does.** Score emails, phone numbers, and IP addresses for fraud risk before you accept them.

**How to use.** 1. Add the IPQualityScore node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **IPQS API key** (`token`): Create or copy an API key from the IPQualityScore dashboard and paste it here.
- **Email address** (`email`): The address to score. The response includes valid, disposable, and fraud_score fields.
- **Fast check** (`fast`): Set to true to skip the mail server check and answer faster.
- **Timeout in seconds** (`timeout`): How long to wait for the mail server. Use 7 for most checks.
- **Phone number** (`phone`): Phone number to check. Include the country prefix for best results.
- **Country (optional)** (`country`): Two-letter country code to help parse local numbers.
- **IP address** (`ip`): The IPv4 or IPv6 address to check for proxy or abuse signals.
- **Strictness level** (`strictness`): Use 0 for the most lenient check and 2 for the strictest. Higher levels flag more addresses.

**Operations.** Check email address (GET /email/{key}/{email}), Check phone number (GET /phone/{key}/{phone}), Check IP address (GET /ip/{key}/{ip}).

### EmailRep

`app.emailrep` · Base URL: `https://emailrep.io`

**What it does.** Look up the reputation of an email address and report addresses used for abuse.

**How to use.** 1. Add the EmailRep node from the palette. 2. Pick an operation. 3. Get your emailrep api key and paste it as the Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **EmailRep API key** in the `Key` header. Request a free API key at emailrep.io/key. Paste the key here; it goes in the Key header.

**Field notes.**

- **Email address** (`email`): The address to look up. The response shows reputation, suspicious, and risky detail fields.
- **Return a short summary** (`summary`): Set to true to add a plain-language summary to the response.
- **Tags (JSON list)** (`tags`): A JSON list of short tags, for example ["phishing"] or ["malicious", "bec"].
- **Description** (`description`): A short note about what happened. Do not include passwords or private data.

**Operations.** Check email reputation (GET /{email}), Report email address (POST /report).

### Hunter

`app.hunter` · Base URL: `https://api.hunter.io/v2`

**What it does.** Verify email addresses, find email patterns for a domain, and check Hunter account details.

**How to use.** 1. Add the Hunter node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Hunter API key** (`token`): Copy the API key from hunter.io/api-keys and paste it here.
- **Email address** (`email`): The address to verify. The result shows status, score, and deliverability details.
- **Domain** (`domain`): The website domain to search for public email addresses.
- **Max results** (`limit`): How many email addresses to return. Use 1 to 100; your plan may cap the list.

**Operations.** Verify email address (GET /email-verifier), Search emails for a domain (GET /domain-search), Get account details (GET /account).

### Exa

`app.exa` · Base URL: `https://api.exa.ai`

**What it does.** Search the web with AI-ranked results, read page contents, and get sourced answers from Exa.

**How to use.** 1. Add the Exa node from the palette. 2. Pick an operation. 3. Get your exa api key from your Exa account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Exa API key** (sent as Bearer token). Create an API key in the Exa dashboard. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Search query** (`query`): What to search for. Use a full question or a few clear words. Expressions like {{ $json.topic }} work.
- **Number of results** (`numResults`): How many results to return, from 1 to 100. Smaller numbers cost less.
- **Page URLs (JSON array)** (`urls`): A JSON array of page addresses to read, for example ["https://example.com/page"].
- **Question** (`answerQuery`): A question for Exa to answer from web sources. The reply includes an answer and citations.

**Operations.** Search the web (POST /search), Read page contents (POST /contents), Get an answer (POST /answer).

### Serper

`app.serper` · Base URL: `https://google.serper.dev`

**What it does.** Run Google web, news, and image searches through Serper and get the result lists as items.

**How to use.** 1. Add the Serper node from the palette. 2. Pick an operation. 3. Get your serper api key and paste it as the X-API-KEY value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Serper API key** in the `X-API-KEY` header. Copy a key from serper.dev/api-keys. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Search query** (`query`): What to search for on Google.
- **Country code** (`gl`): Two-letter country code for results, for example us or gb.
- **Language code** (`hl`): Two-letter language code for results, for example en or es.
- **Number of results** (`num`): How many results to return.

**Operations.** Web search (POST /search), News search (POST /news), Image search (POST /images).

### SerpApi

`app.serpapi` · Base URL: `https://serpapi.com`

**What it does.** Search Google and Google News through SerpApi and emit one item per result.

**How to use.** 1. Add the SerpApi node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **SerpApi API key** (`token`): Copy your private key from serpapi.com/manage-api-key. Sent as the api_key query parameter; exports strip secrets.
- **Search query** (`query`): What to search for on Google.
- **Location** (`location`): Optional place to search from, for example Austin, Texas. Leave blank for default.
- **Number of results** (`num`): How many results to ask for.
- **Country code** (`gl`): Two-letter country code, for example us or gb.
- **Language code** (`hl`): Two-letter language code, for example en or es.

**Operations.** Google search (GET /search.json), Google News search (GET /search.json).

### Brave Search

`app.brave-search` · Base URL: `https://api.search.brave.com/res/v1`

**What it does.** Search the web, news, and images with the independent Brave Search index.

**How to use.** 1. Add the Brave Search node from the palette. 2. Pick an operation. 3. Get your brave search api key and paste it as the X-Subscription-Token value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Brave Search API key** in the `X-Subscription-Token` header. Create a key at api.search.brave.com/app/keys. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Search query** (`query`): What to search for on the web.
- **Number of results** (`count`): How many results to return.
- **Country code** (`country`): Two-letter country code, for example US or GB.
- **Language code** (`searchLang`): Two-letter language code, for example en or es.

**Operations.** Web search (GET /web/search), News search (GET /news/search), Image search (GET /images/search).

### Firecrawl

`app.firecrawl` · Base URL: `https://api.firecrawl.dev/v2`

**What it does.** Scrape single pages, search the web with page content, and start site crawls with Firecrawl.

**How to use.** 1. Add the Firecrawl node from the palette. 2. Pick an operation. 3. Get your firecrawl api key from your Firecrawl account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Firecrawl API key** (sent as Bearer token). Create a key at firecrawl.dev/app/api-keys. Stored in the workflow config; exports strip secrets. The v2 API needs a key for crawl jobs.

**Field notes.**

- **Page URL** (`url`): The page to read, for example {{ $json.url }}.
- **Formats (JSON array)** (`formats`): What to return, for example ["markdown"] or ["markdown","links"]. Leave blank for the default.
- **Search query** (`query`): What to search for. Firecrawl returns titles, links, and snippets.
- **Result limit** (`limit`): How many results to return, from 1 to 100.
- **Start URL** (`crawlUrl`): The page where the crawl starts. Firecrawl follows links on that site.
- **Page limit** (`crawlLimit`): Maximum number of pages to crawl. Keep this small on large sites.
- **Crawl job ID** (`crawlId`): The ID returned by Start a crawl. Use it to check progress and read pages.

**Operations.** Scrape a page (POST /scrape), Search the web (POST /search), Start a crawl (POST /crawl), Get crawl status (GET /crawl/{crawlId}).

### Apify

`app.apify` · Base URL: `https://api.apify.com/v2`

**What it does.** List Apify Actors, start Actor runs, check run status, and read dataset items.

**How to use.** 1. Add the Apify node from the palette. 2. Pick an operation. 3. Get your apify api token from your Apify account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Apify API token** (sent as Bearer token). Copy a token from Apify Console under Settings → API & Integrations. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Number of Actors** (`limit`): How many Actors to list.
- **Search text** (`search`): Optional words to find in Actor names. Leave blank to list popular Actors.
- **Actor ID** (`actorId`): The Actor name like username~actor-name or its ID from Apify Console.
- **Actor input (JSON)** (`input`): JSON input for the Actor. Leave {} to use its default input. The run starts in the background.
- **Run ID** (`runId`): The run ID returned by Run an Actor. The reply includes status and the default dataset ID.
- **Dataset ID** (`datasetId`): The dataset ID from a run, for example {{ $json.defaultDatasetId }}.
- **Start offset** (`offset`): Skip this many rows. Use 0 to start at the beginning.

**Operations.** List Actors (GET /acts), Run an Actor (POST /acts/{actorId}/runs), Get a run (GET /actor-runs/{runId}), Get dataset items (GET /datasets/{datasetId}/items).

### AssemblyAI

`app.assemblyai` · Base URL: `https://api.assemblyai.com/v2`

**What it does.** Turn audio and video links into text transcripts with AssemblyAI.

**How to use.** 1. Add the AssemblyAI node from the palette. 2. Pick an operation. 3. Get your assemblyai api key and paste it as the Authorization value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **AssemblyAI API key** in the `Authorization` header. Copy the key from assemblyai.com/app/api-keys and paste it as-is. AssemblyAI wants the raw key with no Bearer prefix.

**Field notes.**

- **Audio or video URL** (`audioUrl`): A public link to an MP3, WAV, MP4, or other media file. The job runs in the background.
- **Language code** (`languageCode`): Optional language code like en_us. Leave blank to let AssemblyAI detect the language.
- **Transcript ID** (`transcriptId`): The ID returned by Transcribe audio. Poll this step until status is completed, then read text.
- **Number of transcripts** (`limit`): How many recent transcripts to list.
- **Status filter** (`status`): Optional status filter. Pick none to list every status.

**Operations.** Transcribe audio (POST /transcript), Get a transcript (GET /transcript/{transcriptId}), List transcripts (GET /transcript).

### Voyage AI

`app.voyage-ai` · Base URL: `https://api.voyageai.com/v1`

**What it does.** Create text embeddings and rerank documents with Voyage AI models for search and RAG.

**How to use.** 1. Add the Voyage AI node from the palette. 2. Pick an operation. 3. Get your voyage ai api key from your Voyage AI account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Voyage AI API key** (sent as Bearer token). Create a model API key at dashboard.voyageai.com/organization/api-keys. Stored in the workflow config; exports strip secrets.

**Field notes.**

- **Input text** (`input`): The text to turn into an embedding vector.
- **Embedding model** (`model`): The model name from Voyage docs, for example voyage-4-large or voyage-3.5-lite.
- **Query** (`query`): The search question or phrase to rank documents against.
- **Documents (JSON array)** (`documents`): A JSON array of document texts, for example ["Passage one","Passage two"].
- **Rerank model** (`rerankModel`): The reranker model name from Voyage docs, for example rerank-2.

**Operations.** Create embeddings (POST /embeddings), Rerank documents (POST /rerank).

### OpenCorporates

`app.opencorporates` · Base URL: `https://api.opencorporates.com/v0.4`

**What it does.** Search company registries, read company records, and list company officers around the world.

**How to use.** 1. Add the OpenCorporates node from the palette. 2. Pick an operation. 3. Get your opencorporates api token and paste it as the X-API-TOKEN value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **OpenCorporates API token** in the `X-API-TOKEN` header. Copy the API token from your OpenCorporates account page. Free accounts have monthly and daily request limits. The token is sent in the X-API-TOKEN header.

**Field notes.**

- **Company name** (`query`): Name or keywords to search for. All words must appear in the company name.
- **Jurisdiction code** (`jurisdiction`): Optional two-letter country code (for example gb) or country and state code (for example us_ca).
- **Page** (`page`): Page number to read, starting at 1.
- **Results per page** (`perPage`): Use 1 to 100.
- **Company number** (`companyNumber`): Registry number from the search results.
- **Page** (`officerPage`): Page number to read, starting at 1.
- **Results per page** (`officerPerPage`): Use 1 to 100.

**Operations.** Search companies (GET /companies/search), Get company (GET /companies/{jurisdiction}/{companyNumber}), List company officers (GET /companies/{jurisdiction}/{companyNumber}/officers).

### People Data Labs

`app.people-data-labs` · Base URL: `https://api.peopledatalabs.com/v5`

**What it does.** Enrich people and companies with profile data and search a large people dataset with SQL.

**How to use.** 1. Add the People Data Labs node from the palette. 2. Pick an operation. 3. Get your people data labs api key and paste it as the X-Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **People Data Labs API key** in the `X-Api-Key` header. Create an API key in the People Data Labs dashboard under API Keys. The key is sent in the X-Api-Key header. Each enrichment or search result uses credits.

**Field notes.**

- **Email** (`email`): Work or personal email address. Optional if you enter another identifier.
- **Phone** (`phone`): Phone number in international format.
- **LinkedIn profile URL** (`profile`): Profile URL or username.
- **Full name** (`name`): Full name to match.
- **Company name** (`company`): Company name to help match the person.
- **Company website** (`website`): Company domain or website, for example stripe.com.
- **Company name** (`companyName`): Company name to help match the record.
- **SQL query** (`sql`): Use SELECT * FROM person WHERE ... with PDL field names. Do not add LIMIT; use Max results instead.
- **Max results** (`size`): Use 1 to 100. Each returned profile uses credits.

**Operations.** Enrich person (GET /person/enrich), Enrich company (GET /company/enrich), Search people with SQL (POST /person/search).

### FullContact

`app.fullcontact` · Base URL: `https://api.fullcontact.com/v3`

**What it does.** Enrich people and companies with contact details, social profiles, and firmographics.

**How to use.** 1. Add the FullContact node from the palette. 2. Pick an operation. 3. Get your fullcontact api key from your FullContact account and paste it in the node settings, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **FullContact API key** (sent as Bearer token). Create an API key in the FullContact platform under Developers → API keys. The key is sent as a Bearer token.

**Field notes.**

- **Email** (`email`): Enter at least one of email, phone, Twitter, or full name.
- **Phone** (`phone`): Phone number in international format.
- **Twitter handle** (`twitter`): Twitter or X handle.
- **Full name** (`fullName`): Full name to help match the person.
- **Company domain** (`domain`): Company website domain, without https://.

**Operations.** Enrich person (POST /person.enrich), Enrich company (POST /company.enrich).

### GNews

`app.gnews` · Base URL: `https://gnews.io/api/v4`

**What it does.** Find recent news articles by keyword or read top headlines by category and country.

**How to use.** 1. Add the GNews node from the palette. 2. Pick an operation. 3. Get your gnews api key and paste it as the X-Api-Key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **GNews API key** in the `X-Api-Key` header. Sign up at gnews.io, verify your email, and copy the API key from the dashboard. The key is sent in the X-Api-Key header. Free plans allow a limited number of requests a day.

**Field notes.**

- **Search query** (`q`): Words to search for. Use quotes for an exact phrase, or AND, OR, and NOT.
- **Language** (`lang`): Two-letter language code, for example en, es, or fr.
- **Country** (`country`): Two-letter country code. Leave blank for all countries.
- **Max articles** (`max`): Up to 100 on paid plans. Free plans often allow 10.

**Operations.** Search articles (GET /search), Top headlines (GET /top-headlines).

### Mediastack

`app.mediastack` · Base URL: `https://api.mediastack.com/v1`

**What it does.** Search live and recent news articles and list news sources from around the world.

**How to use.** 1. Add the Mediastack node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Mediastack API access key** (`token`): Sign up at mediastack.com and copy the access key from your dashboard. The key is sent as the access_key query parameter. Free plans allow 500 requests a month.
- **Keywords** (`keywords`): Words to find in articles. Use commas for OR, or put a minus sign before a word to exclude it.
- **Countries** (`countries`): Comma-separated country codes, for example us,gb,de.
- **Languages** (`languages`): Comma-separated language codes, for example en,de.
- **Categories** (`categories`): Comma-separated categories: general, business, entertainment, health, science, sports, technology, or politics.
- **Max articles** (`limit`): Use 1 to 100.
- **Offset** (`offset`): Skip this many results to page through news.
- **Search sources** (`sourceSearch`): Optional words to find in source names.

**Operations.** Search news (GET /news), List news sources (GET /sources).

### Marketaux

`app.marketaux` · Base URL: `https://api.marketaux.com/v1`

**What it does.** Get finance and market news with entity tags and sentiment scores, and look up entities.

**How to use.** 1. Add the Marketaux node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Marketaux API token** (`token`): Create a free account at marketaux.com and copy the API token from the dashboard. The token is sent as the api_token query parameter.
- **Stock symbols** (`symbols`): Comma-separated tickers to match. Optional; leave blank for all news.
- **Search text** (`search`): Words to find in article titles, descriptions, or text.
- **Language** (`language`): Two-letter language code.
- **Max articles** (`limit`): Use 1 to 50 on most plans.
- **Page** (`page`): Page number to read, starting at 1.
- **Filter by entities** (`filterEntities`): Keep only articles that match the symbols you entered.
- **Entity name or symbol** (`entitySearch`): Company name or ticker to look up in Marketaux entity data.

**Operations.** Search market news (GET /news/all), Search entities (GET /entity/search), List news sources (GET /sources).

### Diffbot

`app.diffbot` · Base URL: `https://api.diffbot.com/v3`

**What it does.** Extract clean article text, product details, or any page type from a web page as structured JSON.

**How to use.** 1. Add the Diffbot node from the palette. 2. Pick an operation. 3. Fill any site, account, or token field the operation needs. Some operations need no key. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** No API key is needed for the operations listed in the node help. Some services still need a token field for specific operations; check the node settings.

**Field notes.**

- **Diffbot API token** (`token`): Register at diffbot.com and copy the token from the Diffbot dashboard home page. The token is sent as the token query parameter. Each request uses credits.
- **Web page URL** (`url`): Full URL of the article or blog post to read.

**Operations.** Extract article (GET /article), Extract product (GET /product), Analyze page (GET /analyze).

### Apollo.io

`app.apollo` · Base URL: `https://api.apollo.io/api/v1`

**What it does.** Search Apollo sales contacts and companies, and enrich company records by domain.

**How to use.** 1. Add the Apollo.io node from the palette. 2. Pick an operation. 3. Get your apollo api key and paste it as the x-api-key value, or pick a saved HTTP connection. Token, password, and other credential fields are masked in the Inspector. 4. Fill the operation fields. Use {{ $json.field }} for values from earlier steps. 5. Click Run or Test workflow, then open this step in the Run panel to see the response and any error message. Exports remove credentials.

**Auth.** Auth: **Apollo API key** in the `x-api-key` header. Create an API key in Apollo under Settings → Integrations → API. The key is sent in the x-api-key header. A scoped key is safer than a master key. Some features need a paid plan.

**Field notes.**

- **Keywords** (`keywords`): Words to match in names, job titles, or company names.
- **Job titles (JSON array)** (`titles`): Optional JSON array, for example ["CTO","Head of Sales"].
- **Page** (`page`): Page number to read, starting at 1.
- **Results per page** (`perPage`): Use 1 to 100.
- **Company name** (`company`): Full or partial company name to search for.
- **Company domain** (`domain`): Company website domain, without https://.

**Operations.** Search people (POST /mixed_people/api_search), Search companies (POST /mixed_companies/search), Enrich company by domain (GET /organizations/enrich).
