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

New to the Studio? Pick one of the two **Tutorial** templates in **Templates** first. They use canvas sticky notes and simple no-code steps to walk through opening a step, using the Inspector, running a workflow, reading the Run panel, saving, going Live, and browsing Templates and Connections. The [Guided tutorials](#guided-tutorials) section below walks through both, note by note. You can also start from scratch with **New workflow**, or type a task in the prompt box on the Studio page and press **Find my start** to match it to a template.

### Guided tutorials

Templates has two hands-on tours in the **Tutorial** category, listed first in the gallery.

| Tutorial | Runnable steps | Sticky notes | Best for |
| --- | --- | --- | --- |
| **Start here: your first workflow** | 4 | 6 | Your first run, the Inspector, branches, saving |
| **Start here: add AI and share your workflow** | 6 | 7 | AI steps, simple routing, going Live |

**How to start.**

1. Open **Templates** in the sidebar.
2. Find the **Tutorial** category, or pick a card under **Start here**.
3. Open the preview, or click **Use template** straight away. The preview shows runnable steps and sticky notes as separate counts, and draws only the connected runnable steps.
4. The tutorial opens in the builder as its own workflow. Click **Run** (or press `Ctrl+Enter` / `Cmd+Enter`).

Both tutorials run offline with **Demo AI**. They need no key, no account, and no code. No node data leaves this browser while you follow them.

**How to read a tutorial.** Each tutorial uses two kinds of items on the canvas:

- **Runnable steps** are the connected nodes: a trigger, an If, an AI Agent, and Edit Fields steps. They send data to each other when you run the workflow.
- **Sticky notes** are the numbered instructions above and below the steps. They never run, do not appear in run steps, and **Checks** ignores them. You can select, move, edit, or delete a note like any other node, and notes stay in the workflow JSON, version history, and exports.

Read the notes in order: left to right along the top row, then left to right along the bottom row. Each note starts with its number and a short title.

#### Tutorial 1: Start here: your first workflow

This tour is a practice flow. It starts with a sample payload, routes it with a simple If, and shows two branches.

**The flow:**

| Step | Type | What it does |
| --- | --- | --- |
| **Start here** | Manual Trigger | Sends the sample payload `{ "name": "Ada", "topic": "tutorial" }` |
| **Is this the tutorial?** | If | Checks whether `topic` equals `tutorial` |
| **Write a greeting** | Edit Fields | True path. Adds a greeting for Ada |
| **Try another topic** | Edit Fields | False path. Adds a different message |

**The notes, in reading order:**

| Note | Where it sits | What to do |
| --- | --- | --- |
| **START HERE** | Top row, first | Read the goal, then follow the notes in order. |
| **1. RUN IT** | Top row, second | Click **Run workflow** in the top bar. Open the **Run** panel and click a step there to see the data it received and sent. |
| **2. OPEN THE INSPECTOR** | Top row, third | Click any step on the canvas. The **Inspector** opens on the right. Change a value, then click **Run workflow** again to see what changes. |
| **3. TRY A BRANCH** | Bottom row, first | The If step sends each item to **True** or **False**. Change `tutorial` in the start step to another word, run again, and watch **Try another topic** run instead. |
| **4. SAVE AND UNDO** | Bottom row, second | The workflow name at the top saves as you type. Press `Ctrl/⌘+S` to save. Use **Undo** (`Ctrl/⌘+Z`) to step back. Press `?` for keyboard shortcuts. |
| **5. KEEP GOING** | Bottom row, third | Open **Checks** to find problems before going Live. Open **Templates** for ready-made workflows, or **Connections** to add AI keys and saved logins. |

**Try this:** set `topic` back to `tutorial` to see the first branch again. Then open **Checks** and notice that sticky notes do not add warnings or errors.

#### Tutorial 2: Start here: add AI and share your workflow

This tour adds an AI step to a support request, labels the result, and routes it to one of two teams.

**The flow:**

| Step | Type | What it does |
| --- | --- | --- |
| **Customer question** | Manual Trigger | Sends a sample message from Jordan Lee about a double charge |
| **Draft a reply** | AI Agent | Writes a reply with **Demo AI**; this runs offline |
| **Add a label** | Edit Fields | Adds `channel: email` and `status: draft ready` without removing the AI answer |
| **Mentioned billing?** | If | Checks whether the draft reply contains `billing lead` |
| **Route to billing** | Edit Fields | True path. Sets the owner to Billing team and priority high |
| **Route to support** | Edit Fields | False path. Sets the owner to Support team and priority normal |

**The notes, in reading order:**

| Note | Where it sits | What to do |
| --- | --- | --- |
| **START HERE** | Top row, first | Read the goal. Follow the notes in order. |
| **1. TEST THE INPUT** | Top row, second | Click **Run workflow**. Open the **Run** panel and click the first step to see the sample customer request it sends. |
| **2. EDIT THE AI PROMPT** | Top row, third | Click the **Draft a reply** step. In the **Inspector**, change the prompt or role text, then click **Run workflow** again. For real model answers, add a provider on **Connections**. |
| **3. CHANGE THE DATA** | Bottom row, first | Open **Add a label** and change `channel` or `status`, then click **Run workflow** again. |
| **4. ROUTE THE WORK** | Bottom row, second | Open **Mentioned billing?** and try another phrase. **True** goes to **Route to billing** and **False** goes to **Route to support**. |
| **5. GO LIVE AND SHARE** | Bottom row, third | Click **Live** at the top to turn on triggers. Run **Checks** first. In the browser edition, Live turns on local demo triggers for this browser only; public form, chat, or webhook links for other people need the server edition. Keep private data out of public replies. |
| **6. USE A REAL MODEL** | Bottom row, fourth | Demo AI answers offline. Open **Connections** to add Ollama or an OpenAI-compatible key, then pick it in the **Draft a reply** step. Open **Templates** for more blueprints. |

**What to expect.** Demo AI writes a draft that mentions `billing lead`, so the default run takes the **True** path to **Route to billing**. If you change the prompt or the condition and the draft no longer contains that phrase, the **False** path to **Route to support** runs instead.

#### How tutorials open on different screens

- **Phones and narrow screens (620px wide or less):** a tutorial opens at **72% zoom**, moved to the first sticky note so the instructions are readable right away. Click **Fit** in the canvas controls to see the whole workflow.
- **Desktop and larger screens:** a tutorial opens fitted to the whole workflow, the same way other templates open.
- **Other templates:** non-tutorial templates keep the normal fit on every screen size.

#### Restart or remove a tutorial

- **Start over:** open **Templates**, find the tutorial, and click **Use template** again. This makes a fresh copy with the notes and sample data reset.
- **Undo changes:** use **Undo** (`Ctrl/⌘+Z`) while the builder is open, or restore a version from version history.
- **Clean up:** edits save automatically in this browser. When you finish a practice workflow, delete it from the Studio page so your workflow list stays clear. Clearing this site's data removes it too.

## 3. Studio tour

| Page | What it does |
| --- | --- |
| **Studio** | Home. New workflow, prompt starter, recent workflows, stats, and how-to cards. |
| **Templates** | Ready-to-use blueprints across everyday and work tasks, plus two guided **Tutorial** templates listed first. Tutorials use canvas sticky notes and simple no-code steps to explain the Studio: open a step, use the Inspector, run a workflow, read the Run panel, save, go Live, and browse Templates and Connections. Filter by category or open a template preview. |
| **Runs** | Search and filter run history. Open a run to see every step as JSON, Table, or Schema, copy the output, copy a link to the run, or retry the workflow. Click **Retention** to set how many runs to keep and how long to keep them. |
| **Variables** | Shared values for expressions such as `{{ $vars.COMPANY_NAME }}`. Plain values only, not secrets. Links to **Connections** for provider secrets and **Developers** for REST API keys. |
| **Connections** | Saved provider keys and header auth, plus a **Your API keys** list with local REST API key metadata (name, prefix, scopes, created date, last used, expiry, and Active or Expired status) and a link to **Developers** to create or revoke keys. Works in both editions: the browser edition keeps everything in this browser on this device and shows a local-only notice; the server edition stores connections encrypted at rest and lists keys for that server. |
| **Developers** | API keys for `/api/v1` with Read / Run / Write scopes and optional expiry, trigger links, and a **Try it locally** API console. The browser edition makes local demo keys; the server edition makes keys for outside apps. |
| **Guide** | Built-in handbook: quick start, node library, n8n comparison, and planned features. |
| **Documentation** | Searchable reference for every node, how each node works in code, local demo steps, privacy, and setup links. |
| **Sponsors** | How to support the project by email. No payment is taken on the site. |

The sidebar footer links to the legal pages: Privacy, Terms, Accessibility, Cookies, and Licenses. The **Dark theme** button above the footer card switches between the warm paper light theme and the dark counterpart. The choice is saved in this browser only (`terresamation.theme`); light stays the default. On a phone, open the menu to reach the toggle. Public forms, chat pages, and the access gate use the same saved theme.

The floating **Accessibility** button opens an accessibility menu with Light and Dark presets plus saved custom themes. A custom theme can set a custom font, text color, and background across the whole site; save it to reuse later. Accessibility theme choices are saved in this browser only and never sent to a server.

### Builder basics

- **Add a node:** click **+ Nodes** or press `N` / `/` to search, then click or drag it onto the canvas.
- **Sticky notes:** search for **Sticky Note** (under Core) and add it to the canvas. Type a note in the Inspector and pick yellow, pink, blue, or green. Notes never run, do not appear in run steps, and the Checks panel ignores them. They stay in the workflow JSON, version history, and exports, and you can select, move, copy, or delete them like any other node.
- **Connect nodes:** drag from an output port to an input port. Branching nodes have named outputs such as `true` / `false`.
- **Edit a node:** click it to open the Inspector. Rename steps, set fields, use `{{ ... }}` expressions, or use **Retry on fail** and **If this step fails** under Reliability.
- **Send failures to an error branch:** select a step, open **Reliability**, and set **If this step fails** to **Send to error output**. The step card then shows a second output port called **Error**, with a red label. Draw a link from that port to the step that should handle failures. When the step fails after any retries, each input item goes to the Error path with an `error` field added. The normal output gets no items, so normal next steps are skipped. The run keeps going and ends as success if the handler succeeds. If nothing is connected to the Error port, Checks shows a warning and the failure has no handler. Workflow timeouts still stop the whole run. To remove the branch, choose another **If this step fails** setting; its Error links are removed too.
- **Expression helpers:** `$if(condition, whenTrue, whenFalse)` picks a value and runs only the chosen branch, so the other branch can hold a lookup that would fail. `$max(date1, date2, …)` returns the later date and `$min(date1, date2, …)` returns the earlier date as ISO text; both accept ISO text, epoch milliseconds, Date values, or arrays of dates. Examples: `{{ $if($json.count > 0, $json.name, 'Guest') }}`, `{{ $max($now, $json.dueAt) }}`, `{{ $min($json.startsAt, $json.endsAt) }}`. Invalid dates and wrong argument counts show a clear expression error.
- **Expression suggestions and preview:** in a text or textarea field, type `{{` to see suggestions for built-in roots, workspace variables (`$vars.NAME`), and step names (`$node["Step"].json`). Press `Ctrl/⌘+Space` to open suggestions anywhere, Arrow Up/Down to move, Enter or Tab to accept, and Escape to close. When a field contains `{{ ... }}`, a **Live preview** under the field shows the result with sample data (`name: Ada Lovelace`, `email: ada@example.com`, and a few other sample fields) and your workspace variables and step names. The preview uses the same safe interpreter as runs; unbalanced braces or expression errors show inline. It uses sample data, not real run output.
- **Undo / redo:** use the toolbar buttons or `Ctrl+Z` / `Ctrl+Shift+Z` (`Cmd` on Mac).
- **Select several steps:** click a step, then Shift-click, Ctrl-click, or Cmd-click other steps. You can also hold Shift and drag a box on the canvas. A small counter shows how many steps are selected.
- **Copy, paste, and duplicate:** with steps selected, press `Ctrl/⌘+C` to copy, `Ctrl/⌘+X` to cut, `Ctrl/⌘+V` to paste, or `Ctrl/⌘+D` to duplicate. Pasted steps land slightly offset and keep connections between selected steps. The clipboard stays inside this browser tab, and each paste is one undo step. `Delete` or `Backspace` removes all selected steps or the selected connection.
- **Templates drawer:** click **Templates** in the node library header (or the **Templates** button on the canvas) to search templates and click **Insert template**. It adds the template's steps and connections to the current workflow, selects the new steps, and takes one undo step. Nothing in the workflow is replaced.
- **Checks before publishing:** click **Checks** in the builder toolbar to see errors, warnings, and notes. Checks cover empty workflows, missing or disabled triggers, missing or duplicate public paths (including Live clashes with other workflows), missing required fields, steps not connected to a trigger, dead-end steps, and likely secrets typed in ordinary fields. Use **Copy report** to copy the list. When you set a draft workflow to **Live** and Checks finds errors, a **Publish preflight** dialog lists them; choose **Cancel** to fix them or **Publish anyway**.
- **Run one step:** use the step test in the Inspector, or run the whole workflow and click a step in the run panel. Step input, output, and final results have **JSON**, **Table**, and **Schema** tabs. Use the arrow keys on the tabs, scroll wide tables sideways, and use **Copy JSON** in the JSON tab. Very large outputs show a capped number of rows, columns, or schema fields with a note.
- **Pin a test output:** run the workflow, open the Run panel, click a step, and click **Pin output** next to **Copy**. Terressamation saves a copy of that step's first output as mock data on the node (up to 100 items and 256 KB). The next manual run or **Test workflow** uses the pinned items and skips that node, including its HTTP, AI, or Code call; the step shows a **Pinned** badge. Live webhooks, forms, chats, schedules, error runs, and REST API v1 runs ignore pinned data and run the real node. A sub-workflow inherits the parent run's rule, so a live parent never uses pinned data in its child. A banner at the top of the Run panel lists pinned nodes, with **Unpin** buttons; you can also select a step and click **Unpin**. Pins stay in the workflow, its versions, and exports; exports remove secret-named fields. Do not pin secrets you do not want stored in the workflow file.
- **Version history, compare, and restore:** every meaningful save records the previous version. Open the version list from the builder toolbar to restore a version, or click **Compare** next to a version to see a visual diff against the current workflow. The diff covers details, settings, added/removed/renamed/changed steps with old and new field values, and added/removed connections; secret-looking values are hidden.
  - **Selective restore:** use **Restore** on one workflow detail or setting, one changed field or step property, or one changed step to bring back only that change. Other edits in the current workflow stay as they are. A step removed since the saved version comes back with its saved links when both ends exist in the current workflow; a step added since the saved version has **Remove step**. Hidden fields can be restored without showing their values on screen. Every selective restore asks for confirmation first.
  - **Whole-version restore:** **Restore this version** replaces the whole workflow and asks for confirmation first. In both cases the current state is saved as a version before restoring.
- **Workflow timeout:** open workflow settings in the builder and set **Workflow timeout** in seconds (1 to 600), then leave the field blank to remove the limit. If a run passes the deadline, Terressamation stops the whole workflow, marks the run as error with `Workflow timed out after N seconds.`, and does not start later steps. The limit covers waits, retry delays, network requests, and sub-workflows. A Code step with a long synchronous loop cannot be interrupted mid-line; the timeout is checked when it returns. Works in both editions.
- **Workflow timezone and locale:** open workflow settings (click empty canvas) to set **Timezone** and **Locale**. **Timezone** is an IANA name such as `America/New_York` or `UTC`; schedules use it, and Date & Time format tokens use it when set (otherwise Date & Time keeps UTC). **Locale** is a BCP 47 language tag such as `de-DE`, `en-GB`, or `ja-JP`. In a Date & Time **Format a date** step, `MMMM`, `MMM`, `dddd`, and `ddd` output month and weekday names in the workflow locale, while `YYYY`, `MM`, `DD`, `HH`, `mm`, and `ss` stay numeric. For example `YYYY-MM-DD dddd MMMM` with `de-DE` gives `2026-03-04 Mittwoch März`. Leave **Locale** blank for the browser or server default. Tags are canonicalized when valid (`de-de` becomes `de-DE`); an invalid tag shows an inline error and is not saved. Clearing the field removes the setting. Add and Now operations still return ISO timestamps in UTC.
- **Test cases in the builder:** click **Test cases** in the builder toolbar to open the test cases panel. Paste or load a JSON file with a `cases` array (up to 50 cases and 256 KB), then click **Run cases**. Each case can pass an `input` object to the trigger, check `expectStatus` (`success` or `error`), check `expectErrorIncludes` text, and check `expect` output: objects match as a subset of the first output item, and arrays must match every output item in order. This is the same cases format as the workflow CLI. Results show PASS or FAIL with mismatch details and an output preview, and **Copy results** copies a plain-text report. Cases run the saved workflow, so wait for the **Saved** badge before running. Drafts stay in this browser's local storage for that workflow; they are not uploaded and not shared with other people or browsers. Do not store secrets in test inputs. Use **Load file** to bring in a cases file from the CLI, or **Reset to example** for a starter template.
- **Import / export:** use the import button or the export menu in the builder. **Terressamation JSON** round-trips everything. **n8n JSON** is a best-effort import for core nodes. Every import shows a preview first: source format, file name, workflow name, step/connection/trigger counts, warnings, and skipped items. Nothing is created until you confirm. Workflows that contain Code steps keep an explicit trust warning and a trust button; only import files from people you trust, because Code steps run unsandboxed JavaScript. Files over 2 MB are rejected. Export files never include saved credentials and scrub secret-named fields, sensitive rows, Slack and Discord webhook URLs, URL credentials in free text, and inline secret values in non-code text where detectable. Before any download, Builder exports and Studio workflow card downloads scan the file and show a **Possible secrets in this export** warning when free-text fields such as Code or prompts still look like they contain secrets. Cancel to remove them, or choose **Export anyway** for harmless test values. Review every export before sharing it.

### New core nodes

- **Stop and Error** (`core.stopError`): add an **Error message** (expressions allowed). The run stops with status error and shows that message. If the node or workflow uses **Continue on error**, input items pass on with an `error` field instead. If the node uses **Send to error output**, the items go to its Error port instead.
- **GraphQL Request** (`core.graphql`): set the **GraphQL endpoint** and **Query**, plus optional **Variables (JSON)**, headers, a saved HTTP header connection, and timeout. Each item outputs `{ data, errors, _http }`. GraphQL errors returned with HTTP 200 stay in `errors` and add a step log note; HTTP failures stop the node. It uses the same outbound guard as HTTP Request, so private and local addresses are blocked by default. See [CONNECTIONS.md](CONNECTIONS.md#outbound-requests-and-local-services).
- **Markdown** (`core.markdown`): choose **Markdown to HTML** or **HTML to Markdown**, enter **Text** (expressions allowed), and set **Save result in field** (default `output`). The node keeps the item's fields and adds the converted output and `format`. Raw HTML in Markdown is escaped, unsafe link schemes are removed, and `script` and `style` blocks are dropped.
- **XML** (`core.xml`): choose **Parse XML to JSON** or **Build XML from JSON**, enter **XML or JSON** (expressions allowed), optionally set the **Root element** for build (default `root`), and set **Save result in field** (default `data`). Parse maps attributes to `@name` keys, repeats sibling names as arrays, and puts mixed text in `#text`. Build uses the same conventions: `@` keys become attributes, arrays repeat elements, and `#text` adds text. DOCTYPE and ENTITY declarations are rejected, unknown entities fail, and input is capped at 1 MB (64 levels, 50,000 elements).
- **HTML** (`core.html`): choose **Extract text**, **Extract title**, or **Extract links**, enter **HTML** (expressions allowed), and set **Save result in field** (default `data`). Text output removes the head element, scripts, styles, templates, comments, and tags, decodes common entities, and collapses whitespace. Links output is an array of `{ text, href }` pairs and skips `javascript:`, `vbscript:`, and `data:` targets. Nothing is fetched or executed; input is capped at 1 MB and links at 500.

### Local data nodes

The **Data** group has five nodes that run fully in the browser edition and the server edition. They use no network and send nothing off the device:

- **Mask Data** (`core.mask`): **Mask patterns in text** replaces emails, phone numbers, or card numbers with `[email]`, `[phone]`, or `[card]` and saves the result in **Save masked text in field** (default `masked`). **Mask item fields** masks the fields you list (comma- or newline-separated, dot paths allowed) and keeps the last characters set in **Keep last characters** (default 4). Missing fields, objects, and lists are left as they are.
- **JSON Schema Check** (`core.jsonSchema`): checks a value (default the current item) against a local JSON Schema subset. Supported keywords are `type`, `enum`, `const`, `properties`, `required`, `additionalProperties`, `items`, numeric bounds, string length and `pattern`, array bounds, `uniqueItems`, `allOf`, `anyOf`, and `oneOf`. Other keywords such as `$ref`, `format`, and `patternProperties` are ignored and nothing is fetched. Each item gets `{ valid, errors }` in **Save result in field** (default `validation`). Turn on **Stop on invalid value** to fail the run instead.
- **Text Diff** (`core.diff`): compares **Left (old)** and **Right (new)** line by line. Each item gets `{ changed, added, removed, summary, diff }` in **Save result in field** (default `diff`). Non-text values are pretty-printed as JSON. Each side is capped at 1 MB and 2,000 lines.
- **YAML** (`core.yaml`): **YAML to JSON** parses a safe YAML subset (block mappings and sequences, comments, quoted and plain scalars, flow `[]` and `{}`, and `|` or `>` blocks). **JSON to YAML** builds readable text. Anchors, aliases, tags, directives, and multiple documents are rejected with a line number; input is capped at 1 MB.
- **JSON Lines** (`core.jsonl`): **JSON Lines to items** turns one JSON value per line into items, and **Items to JSON Lines** joins items into compact JSON Lines text. Invalid lines show the line number; input is capped at 1 MB and 10,000 lines.

See [NODES.md](NODES.md) for every setting and the code path.

### App and integration nodes

The palette has 352 app nodes besides Slack and Discord. New groups include SMS and push alerts, link and file utilities, local reviews and events, crypto and blockchain, flights and transit, shipping and tracking, accounting, print-on-demand and subscriptions, analytics, email and phone verification, AI web search and transcription, and business data enrichment. They also cover maps and geo (Google Maps, Mapbox, Nominatim), weather and science (NASA, USGS, WeatherAPI), government data, more markets and finance, recruiting and HR, e-signatures and documents, learning and trivia, security lookups, more cloud hosts, monitoring, media libraries, and design and forms (Canva, Typeform, Jotform, Webflow). They cover Google, Microsoft, and iCloud apps; email and marketing (SendGrid, Mailgun, Mailchimp, Klaviyo, and more); CRM and support (HubSpot, Salesforce, Pipedrive, Zendesk, Intercom, Freshdesk, and more); payments and commerce (Stripe, PayPal, Square, Shopify, WooCommerce, and more); developer tools and cloud (GitHub, GitLab, Sentry, Vercel, Cloudflare, and more); data, vector, and search (Supabase, Pinecone, Qdrant, Algolia, Elasticsearch, and more); social and content (Bluesky, Reddit, YouTube, Open Library, Wikipedia, and more); and AI providers (OpenAI, Anthropic, Gemini, Mistral, ElevenLabs, and more). See [NODES.md](NODES.md) for every node and [CONNECTIONS.md](CONNECTIONS.md) for setup steps.

1. Add the service node, then pick its **Operation** (for example **Google Calendar → List events**). The settings below change to match the operation.
2. Add the token, API key, or email and password in the node settings. Token, password, API-key, and basic-auth fields are masked in the Inspector; click the eye icon to show a value. Open-Meteo and Hacker News need no key. **iCloud Calendar** uses your Apple ID and an app-specific password from appleid.apple.com (Sign in and Security), not your normal Apple ID password.
3. Run the workflow. List operations output one item per record, so you can pass the results to the next node.

In the **browser edition**, the node calls the service API directly from your browser. The service must allow cross-origin requests (CORS). Tokens you type in node settings, and any connection you save on Connections, stay in this browser's local storage and go only to the service you configured. Do not use production keys there.

In both editions, you can pick a saved **HTTP header** connection in the node's **Saved connection** field instead of typing a token. In the browser edition this is a local demo connection kept in this browser; in the server edition it is encrypted at rest. Every field the node catalog marks as secret (tokens, passwords, basic-auth usernames, API keys), look-alike secret names, sensitive header and query rows, Slack and Discord webhook URLs, URL credentials and sensitive URL values in free text, and literal `key=value` secrets outside Code steps are scrubbed from Terressamation JSON, n8n JSON, and template exports. n8n HTTP Request exports also leave out literal secret query values and keep expressions only. Code steps and other free-text fields can still hold secrets that no scrubber can detect, so Builder exports and Studio workflow card downloads scan the file first and ask for confirmation when they find likely secrets. Review exports before sharing them.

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
- **Download a workflow.** Click the download icon on a Studio workflow card, or **Export** in the builder, to save the workflow as a JSON file. The file keeps custom API node definitions. Exports scrub secret-named and look-alike fields, sensitive header and query rows, webhook URLs in text, URL credentials, and literal `key=value` secrets outside Code steps. Both download paths scan the file first: when free text such as Code or prompts still looks like it holds a secret, a **Possible secrets in this export** dialog lists the fields and offers **Cancel** or **Export anyway**. No Studio workflow download path skips this scan. Review the file before sharing it. Import the file on another device or in the server edition to move or restore the workflow.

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
- **API keys.** Open **Developers**, enter a key name, tick the scopes the key needs (**Read**, **Run**, **Write**; all three are on by default), pick an expiry (**Never expires**, 1, 7, 30, 90, or 365 days), and click **Create key**. Copy the key when it is shown: only a SHA-256 hash and the key's name, scopes, and expiry date are kept in this browser. The key list shows scope badges, expiry status, and an **Expired** badge. Use the key in the **Try it locally** console on the same page to call the in-browser API (for example `GET /api/v1/workflows` or `POST /api/v1/workflows/<id>/run`). A key without the needed scope gets a 403 error; an expired key gets a 401 error. The **Connections** page lists these local keys with their name, prefix, scopes, created and last-used dates, expiry, and an Active or Expired badge; click **Refresh API keys** to reload the list after creating or revoking a key. Only metadata is shown there — copy a new key when it is first created, because the full key is never shown again. These local keys work only in this browser demo. For real HTTP API keys that outside apps can use, run the server edition. Keys created before scopes and expiry existed keep full access and never expire.
- **Webhooks.** Open a workflow with a Webhook Trigger, flip **Live** in the top bar, and click **Open local webhook tester** in the trigger settings (or open `#/webhooks/<path>`). Pick the method, edit the JSON body, add the auth header name and token if the trigger uses header auth, and click **Send test request**. The workflow runs in this browser. **Revoke link**, **Restore link**, and **Rotate link** in trigger settings stop a link with HTTP 410 or replace its path with a new random one (the old link returns HTTP 404). A real URL that other services can call (`/api/webhooks/<path>`) needs the server edition.
- **Forms and chat.** Open a workflow with a Form Trigger or Chat Trigger, flip **Live**, and open the local link shown in the trigger settings (`#/forms/<path>` or `#/chat/<path>`). Submissions and messages run the workflow in this browser and stay on this device. **Revoke link**, **Restore link**, and **Rotate link** in trigger settings close or replace the link the same way as webhook links. A public link for other people needs the server edition.
- **Schedules.** Open a workflow with a Schedule Trigger and flip **Live**. Pick **Minutes**, **Hours**, **Day at a time** (24-hour time), or **Custom (cron)** with a cron expression. Set the workflow **Timezone** in workflow settings (for example `America/New_York` or `UTC`) to use an IANA timezone for daily and cron runs; leave it blank for this device's local time. Cron supports 5 fields (`minute hour day month weekday`) or 6 fields with leading seconds, lists, ranges, steps, and month/weekday names; weekday `0` or `7` is Sunday. When both day-of-month and weekday are restricted, either can match. Daylight saving changes are handled safely. While this site is open in a tab, Terressamation checks schedules about every 15 seconds and runs due workflows in this browser. The first time it sees a schedule it starts the clock without running it. If a due time passed while the tab was closed, it catches up with one run when the tab is visible again. Schedules do not run while the site is closed; use the server edition for always-on schedules.
- **Try-it links and run links.** On the Studio page, Live workflow cards show **Open form**, **Open chat**, and **Test webhook** links for each active trigger with a path. They open the public page or the local webhook tester. Revoked triggers are skipped by these links. Opening a run on **Runs** updates the address to `/executions/<id>` (browser edition: `#/executions/<id>`), so restarting the browser or sharing the address opens the same run detail on that browser or server. Use **Copy link** in the run detail header to copy it. Links do not contain a login; on a shared browser or server, anyone who can open the studio can open the linked run. A run removed by **Retention** or by clearing site data no longer opens from an old link.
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

### Webhook request log

Open **Webhook log** in the sidebar (browser edition: `#/webhook-log`, server edition: `/webhook-log`) to see the last 200 webhook attempts. Each row shows the outcome, method, path, HTTP status, time, and matching workflow or step when known.

- **Redacted before saving.** Sensitive header names (such as `Authorization`, `Cookie`, API keys, webhook tokens, signatures, and the trigger's custom auth or signature header), sensitive query names, and sensitive body fields (such as password, secret, token, API key, credential, and authorization) are replaced with `[redacted]` before the log is saved. Bodies over 8 KB are stored as a truncated marker; long strings and large lists are capped.
- **Filter and inspect.** Filter by webhook path and outcome, refresh, and open **Details** on a row to see the request metadata, redacted headers, query, and body. The body has a copy button.
- **Replay.** Click **Replay** to run the active workflow again with the saved redacted request. Replay requires studio access on the server (the access key) and skips public auth, link expiry, revocation, and submission caps. Because secrets were redacted before saving, a replayed request carries `[redacted]` in those fields. A replayed entry shows **Replay** and links to the new run.
- **Clear log.** **Clear log** asks for confirmation, then removes every stored entry.
- **Where it stays.** In the browser edition, attempts from the local webhook tester stay in this browser's local storage and are never uploaded. In the server edition, entries stay in `webhook-log.json` in the data folder with owner-only permissions. Failed attempts still count toward the 200-entry limit.
- **Not logged:** CORS preflight `OPTIONS` requests, requests rejected by the webhook rate limit before the route runs, and malformed JSON rejected by the body parser.

### Security audit log

Open **Audit log** in the sidebar (browser edition: `#/audit-log`, server edition: `/audit-log`) to see the newest 1,000 security-relevant actions on this workspace. Each row shows the outcome, event, target, actor, time, short summary, and request ID; open **Details** for the full record. Filter by event or outcome, and refresh after making changes in another tab.

- **What is recorded.** Rejected studio access keys; failed API key authentication or scope checks on `/api/v1`; workflow create, update, publish, unpublish, duplicate, version restore, and delete; API key create and revoke; connection create and delete; variable create, update, and delete; and retention settings updates (from the studio and from API keys). Actors are `studio` (the shared studio session), `api_key` (the `/api/v1` key), or `local` (browser edition).
- **What is never recorded.** Studio access keys, raw API keys, key prefixes, connection secrets or header values, variable values, webhook headers/bodies, and workflow contents. Records only keep names, identifiers, and short fixed summaries. Secret-looking text is masked as a second line of defense.
- **Where it stays.** In the browser edition, entries stay in this browser's local storage and are never uploaded. In the server edition, entries stay in `audit-log.json` in the data folder with owner-only permissions; reading the log needs studio access.
- **Limits.** The newest 1,000 entries are kept and older ones drop off. The log has no clear or delete control in the app; the cap is the only pruning. It is a local audit trail, not tamper-proof storage: anyone who can edit the data folder or browser storage can change it, and with one shared studio account the actor shows the session type rather than a named person. To ship entries to a collector, read `GET /api/audit-log` (server edition, studio access) or enable structured request logs with `TERRESSAMATION_LOG_FORMAT=json`.

## 6. AI in the browser edition

The browser edition uses **Demo AI** by default. It is free, offline, needs no key, and gives deterministic drafts for every template and sample. It is not a real language model; it is built so you can learn the builder and test workflows without cost or setup.

In the browser edition you can save your own Ollama or OpenAI-compatible connection on **Connections** and pick it in an AI node. The provider must allow cross-origin calls from the browser, and browsers may block `http://localhost` Ollama calls from an HTTPS page. If a provider is blocked, use an HTTPS OpenAI-compatible endpoint or run the server edition. The server edition supports Ollama, OpenAI-compatible endpoints, and AI Horde with encrypted connections. Saved browser connections stay in this browser only and are never sent to GitHub or any Terressamation server.

### Find models in an AI node

1. Open an AI node such as **AI Agent** and expand **AI provider & model**.
2. Pick a provider and a saved connection. For Ollama, the connection is optional; the default is `http://127.0.0.1:11434`.
3. Click **Find models**. The picker lists models from the provider, up to 200 names.
4. Pick a model from **Available models**. It fills the **Model** field. You can still type any model name by hand, or leave the field empty for the provider default.

How discovery works:

- **Server edition:** The server reads your saved connection (or `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OLLAMA_URL`, `HORDE_BASE_URL`, and `HORDE_API_KEY`) and asks the provider for its model list. Your API key stays on the server and is never returned to the browser, shown in errors, or written to logs.
- **Browser edition:** This browser calls the provider directly with your saved local connection. The provider must allow cross-origin calls, and an HTTPS page may not reach `http://localhost` Ollama. Use an HTTPS OpenAI-compatible endpoint or the server edition if the call is blocked.
- **Outbound rules:** Model discovery uses the same outbound guard as AI runs and HTTP Request. Cloud metadata addresses stay blocked. Local Ollama needs `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` on the server. Outbound allow and deny lists apply to discovery too.
- **Errors:** If a key is rejected, the provider is offline, or no models are found, the picker shows the reason. Check the connection under **Connections** and the base URL.
- **Demo AI:** Demo AI runs offline and does not list models, so the picker is hidden for it.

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

Open <http://localhost:3000>. Data is stored in `./.data/`. The development web server and API bind to `127.0.0.1` by default, and Vite blocks `.data`, data files, `.env*`, and key files. Set `TERRESSAMATION_DEV_HOST` only when you need LAN or preview access. Set `API_HOST` only if the dev API must listen on another address. Never expose the development server to the internet: its API is open unless `TERRESSAMATION_ACCESS_KEY` is set.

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
- **Connections and API keys:** create connections on **Connections** and REST API keys on **Developers**. Saved connections are encrypted at rest with AES-256-GCM on the server and never appear in exports. Workflow exports scrub secret-named fields and sensitive rows, plus recognizable secrets in free text. Builder exports and Studio workflow card downloads warn before download when Code, notes, prompts, or other text still looks like it holds a secret.
- **API keys are scoped admin-level credentials:** give each key only the scopes it needs (**Read**, **Run**, **Write**) and an optional expiry (1–3650 days or never). Keys without a scope get HTTP 403; expired keys get HTTP 401 `This API key has expired.` Any key can still read or change workflows allowed by its scopes, and workflow responses include tokens typed directly into node fields. Prefer Connections for secrets and revoke keys you no longer need. See [API.md](API.md) and the OpenAPI spec at `/openapi.yaml` for endpoint-to-scope details.
- **Schedules:** the server scheduler supports the same cron expressions and workflow timezone as the browser edition and runs while the server is running. An invalid cron expression does not run on a short loop; fix the expression in the Schedule Trigger.
- **Run retention:** **Runs → Retention** saves the policy in `retention.json` on the server and removes old runs from `executions.json` immediately, on new runs, and on startup. The same settings are available through `GET /api/retention` and `PUT /api/retention` (studio access key required). Limits are 10–5,000 runs and 1–3,650 days or no age limit; the run detail link for a removed run no longer opens.
- **Workflow CLI test runner:** with the repository checked out, run exported workflows and test cases from a terminal with `npm run workflow -- run my-workflow.json --input '{"name":"Ada"}' --offline --json` or `npm run workflow -- test my-workflow.json --cases my-workflow.cases.json`. The runner uses the same engine, stays in memory, does not read or write your app data folder, and never needs a running server. `--offline` blocks all network requests. Cases files use the same format as the builder **Test cases** panel. See [CLI.md](CLI.md) for commands, flags, cases format, and exit codes.
- **Public triggers:** publish a workflow with **Live** to open its webhook, form, or chat link. Webhooks can also require a header token. Use **Revoke link** (HTTP 410 until restored) or **Rotate link** (new random path; old links return HTTP 404) in the trigger card when a link was shared too widely; rotation keeps expiry, submission limits, and used counts. Failed public runs return a generic error and an execution ID; full details stay in the studio run history.
- **Outbound requests:** HTTP, custom API, integration, and AI requests allow only http/https, always block cloud metadata and link-local addresses, and block loopback/private network targets unless you set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` (needed for local Ollama or LAN services). On the server, DNS failures or timeouts block the request. Redirects are re-checked up to 5 hops, timeouts cover the full response body, and responses are capped at 10 MB. iCloud Calendar only calls `https://*.icloud.com`. Optional `TERRESSAMATION_OUTBOUND_ALLOW` and `TERRESSAMATION_OUTBOUND_DENY` host lists restrict or block outbound hosts; see **Outbound allow and deny lists** below.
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
| `TERRESSAMATION_HSTS_INCLUDE_SUBDOMAINS=1` | Adds `includeSubDomains` to the `Strict-Transport-Security` header. Off by default; turn it on only when every subdomain uses HTTPS. |
| `TERRESSAMATION_DEV_HOST` | Host for the Vite web server in `npm run dev`. Default `127.0.0.1`. Set `0.0.0.0` only for deliberate LAN or preview access. |
| `API_HOST` | Host for the development API in `npm run dev`. Default `127.0.0.1`. The production server uses `HOST` (default `0.0.0.0`). |
| `PREVIEW_HOSTNAME` | Extra allowed host names for `npm run dev` (comma-separated). No preview domains are trusted by default. |
| `TERRESSAMATION_OUTBOUND_ALLOW` | Comma-separated outbound host allow list. When set and non-empty, only matching hosts may be called: exact names (`api.openai.com`) or wildcard subdomains (`*.example.com`). A wildcard does not match the apex (`example.com`) unless you list it too. Invalid entries are ignored; if no valid rules remain, every outbound request is blocked. Deny list entries win over this list. |
| `TERRESSAMATION_OUTBOUND_DENY` | Comma-separated outbound host deny list, same syntax as the allow list. Matching hosts are always blocked, even when they also match the allow list. |
| `TERRESSAMATION_LOG_FORMAT` | `pretty` (default) keeps short human-readable console lines. `json` writes one JSON object per line to stdout for log collectors. Invalid values fall back to `pretty`. |
| `TERRESSAMATION_LOG_LEVEL` | Minimum log level: `debug`, `info` (default), `warn`, or `error`. Invalid values fall back to `info`. |
| `TERRESSAMATION_LOG_REQUESTS=1` | Adds one completed-request line per API/page request in `pretty` mode. `json` mode always includes request lines. Static asset GET/HEAD requests are skipped. |
| `VITE_TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` | Browser-build equivalent of the private network opt-in. Set it at build time if you need local or LAN endpoints from the static site. |
| `VITE_TERRESSAMATION_OUTBOUND_ALLOW` | Browser-build version of the outbound allow list. Baked in when the static site is built. |
| `VITE_TERRESSAMATION_OUTBOUND_DENY` | Browser-build version of the outbound deny list. Baked in when the static site is built. |

### Structured JSON logs

The server prints concise console lines by default. To send structured logs to a collector, start the server with `TERRESSAMATION_LOG_FORMAT=json` (and optionally `TERRESSAMATION_LOG_LEVEL=warn`):

```bash
TERRESSAMATION_LOG_FORMAT=json npm run start
```

Each line is one JSON object with `time` (ISO date), `level`, `msg`, and event fields. Startup and shutdown events include safe fields such as the mode, port, data folder, and key state. Completed requests log `msg: "request completed"` with `requestId`, `method`, `path`, `status`, and `durationMs`; `2xx`/`3xx` lines are `info`, `4xx` lines are `warn`, and `5xx` lines are `error`. Unexpected failures also log a `request failed` error line, and webhook run failures log a `webhook run failed` error line.

- **Request IDs:** every response gets an `x-request-id` header. A safe incoming ID (8–64 letters, digits, `.`, `_`, or `-`) is reused; anything else is replaced with a new UUID.
- **No secrets in logs:** request headers, cookies, request bodies, query strings, access keys, and API keys are never logged. Field names such as `authorization`, `cookie`, `token`, `secret`, `password`, `apiKey`, `accessKey`, `signature`, and `credential` are redacted recursively as `[redacted]`, and secret-looking values in strings (for example `Bearer …`, `trm_…`, or `sk-…`) are redacted too. Strings, arrays, and nesting are capped.
- **What is logged:** API routes and page routes (including public form/chat/webhook routes). Static asset GET/HEAD requests such as `.js`, `.css`, images, fonts, `favicon.ico`, and the manifest are skipped. Rate-limited and locked responses that complete are logged by status without the access key or headers.
- **Pretty mode:** default output stays human-readable. Add `TERRESSAMATION_LOG_REQUESTS=1` to include completed-request lines in pretty output. `TERRESSAMATION_LOG_LEVEL` filters all logger output.

### Outbound allow and deny lists

Server edition: set `TERRESSAMATION_OUTBOUND_ALLOW` or `TERRESSAMATION_OUTBOUND_DENY` before starting the server, then restart it. Browser edition: set `VITE_TERRESSAMATION_OUTBOUND_ALLOW` or `VITE_TERRESSAMATION_OUTBOUND_DENY` when you build the static site; the values are fixed at build time. Both editions share the same matching rules:

- Separate rules with commas. Use an exact hostname (`api.openai.com`) or a wildcard subdomain (`*.example.com`). Wildcards match one or more subdomain labels and do not match the apex (`example.com`); list both when you need both. Rules match host names only, not ports or paths.
- An allow list limits every outbound call (HTTP Request, GraphQL, Custom API, integrations, AI providers, Slack and Discord) to matching hosts. A deny list blocks matching hosts. **Deny wins** if a host matches both lists. Code steps are not covered by these lists: they run unsandboxed JavaScript and can make their own network calls, so only run workflows you trust.
- Host lists never bypass the default safety checks. Cloud metadata and link-local addresses are still refused. Loopback and private network addresses still need `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` (or the browser `VITE_` form), and server DNS answers and redirect targets are still checked. A redirect to a host that fails the policy is blocked.
- Empty or missing variables mean no extra restriction. Invalid entries are ignored. If an allow list is set but has no valid entries, all outbound requests are blocked (fail closed).
- Example: `TERRESSAMATION_OUTBOUND_ALLOW="api.openai.com,*.github.com,*.slack.com"` and `TERRESSAMATION_OUTBOUND_DENY="*.internal.example.com"`.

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
| A webhook replay fails or misses secret values | Replay uses the saved redacted request, so secret header, query, and body fields arrive as `[redacted]`. Check the workflow with those values, or send a fresh request. Replay also needs a Live workflow at the same path and method. |
| A schedule did not run | Browser schedules run only while the site is open in a tab. Check that the workflow is Live, that the schedule is due, and that the tab is visible. Check the cron expression (5 fields, or 6 with leading seconds) and the workflow timezone; an invalid expression does not run. For always-on schedules, use the server edition. |
| A REST API key gets 401 or 403 | On **Developers**, check whether the key shows **Expired** (create a new key) and whether it has the scope the endpoint needs: **Read** for GET routes, **Run** for workflow run/retry, **Write** for create, edit, delete, and publish. |
| A copied run link opens a missing-run message | The run may have been cleared, pruned by **Retention**, or created in another browser/server. Open the run on the same browser or server where it ran, or copy a fresh link from **Runs**. |
| The Retention dialog will not save | **Keep last** must be a whole number from 10 to 5,000. **Delete runs older than** must be **Forever** or a whole number of days from 1 to 3,650. Fix the inline error and save again. |
| `npm run dev` fails with a host error on a remote preview hostname | Start it with `TERRESSAMATION_DEV_HOST=0.0.0.0 PREVIEW_HOSTNAME=<host> npm run dev`. The dev server binds `127.0.0.1` by default and only allows host names you set in `PREVIEW_HOSTNAME` or `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`. |
| Server edition unlock screen rejects the key | Use `TERRESSAMATION_ACCESS_KEY` or read `<data folder>/access-key.txt`. After 8 wrong tries the same client IP waits 5 minutes, but a correct key still unlocks and resets the counter. Behind a reverse proxy, set `TERRESSAMATION_TRUST_PROXY` so limits see real client IPs. |
| Server request to localhost or a LAN address is blocked | Outbound loopback and private network addresses are blocked by default. Set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` before starting the server when you need local Ollama or LAN services. Cloud metadata addresses stay blocked. |
| Outbound request is blocked by an allow or deny list | Check `TERRESSAMATION_OUTBOUND_ALLOW` and `TERRESSAMATION_OUTBOUND_DENY` (or the `VITE_` forms for a browser build). A deny entry wins over an allow entry. Add the exact host or a `*.example.com` rule (the wildcard does not match the apex), make sure the allow list has at least one valid entry, and restart the server or rebuild the browser site. Host lists do not lift private-network or metadata blocks. |
| Export is missing a token I typed into a note or URL | Exports scrub secret-named fields, sensitive rows, Slack and Discord webhook URLs, URL credentials, and literal `key=value` secrets outside Code steps. Other free text, such as Code or prose, is exported as written, and Builder exports and Studio workflow card downloads warn before download if it still looks like a secret. Remove secrets from those fields before exporting, or use Connections for secrets. |
| Credentials say "Missing connection" after moving data | The encryption key changed or `secret.key` was lost. Restore the original key and data, or create the connection again. |
| A long server run times out at a proxy | Raise the proxy read timeout and shorten HTTP Request or Wait steps. |

## 10. Privacy and safety

- **Your work stays yours.** In the browser edition, workflows, runs, prompts, saved provider keys, API keys, form replies, and chat messages stay in this browser on this device. They are never sent to GitHub or any Terressamation server. Only workflow steps that call outside APIs send data to those APIs. Demo AI makes no network calls. See [PRIVACY.md](PRIVACY.md) for the full statement, data map, and GitHub Pages limits.
- **Browser edition:** the site is static files on GitHub Pages. Opening the page loads files from GitHub Pages like any website. All workflow logic runs in your browser. The app uses no cookies for work data, no analytics, and no third-party scripts. Local demo webhooks, forms, chat, schedules, connections, and API keys work only in this browser; **Connections** shows a local-only notice, and other browsers and devices cannot see this data. Anyone who uses this browser profile on this device can open it. Local storage is per browser profile, not per person, and is shared across every site under the same `caydenwolfe.github.io` origin. Saved connections are not passcode-encrypted. Exports scrub common secret fields and recognizable secrets in free text, and Builder exports and Studio workflow card downloads warn before download when free text still looks like a secret. Import previews, version compare, Checks, expression suggestions, and live previews run locally. Imported Code steps run unsandboxed in the page; only import trusted files. Expressions use a safe interpreter. Run retention settings and cleanup stay in this browser and delete old local runs; clearing site data resets the policy.
- **Server edition:** you control the machine, the data folder, and the network. Webhooks, forms, and chat are public by design while a workflow is Live and not revoked, and failed public runs return only a generic error and execution ID. API keys can be limited to Read, Run, and Write scopes with optional expiry; expired keys return 401 and missing scopes return 403. Run retention settings are saved in `retention.json` and delete old runs from your data folder. Code nodes run trusted JavaScript in-process; only run workflows you wrote or reviewed. Expressions use a safe interpreter. Outbound HTTP blocks metadata addresses and private networks by default; set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` only when needed. Use `TERRESSAMATION_TRUST_PROXY` behind a reverse proxy.
- **Repository:** `npm run check` runs typecheck, tests, a production build, and a smoke test before every release. Isolation tests (`tests/browser-local-demo.test.ts`, `tests/backend-isolation.test.ts`) check that local browser API calls make no network requests, no cookies are used, public trigger routes do not return secrets, and studio routes reject requests without the access key. Security tests cover the expression interpreter (`tests/expression-security.test.ts`), outbound URL guard (`tests/outbound-security.test.ts`), export scrubbing and import limits (`tests/import-export-security.test.ts`), and server checks (`tests/security.test.ts`, `tests/server-security.test.ts`).

Report security issues through the private process in [`SECURITY.md`](../SECURITY.md).
