# Terressamation node reference

This guide explains every node in Terressamation: what it does, what happens at run time, and how it works in the code. It covers the built-in nodes, the 31 app integration nodes, and custom API nodes.

The same information is available inside the site on the **Documentation** tab (`#/documentation`). The data lives in `shared/node-docs.ts`; the Documentation page reads it directly.

For service keys, OAuth scopes, and app-specific passwords, see [CONNECTIONS.md](CONNECTIONS.md). For privacy and local data, see [PRIVACY.md](PRIVACY.md).

## How a run works

- Every workflow is a list of nodes and edges. A run starts at a trigger node, or at a node you pick in the editor.
- Each step takes a list of **items**. One item is `{ "json": { ...fields } }`. Nodes that loop over items run once per item in order.
- Values in node settings can use expressions such as `{{ $json.email }}`, `{{ $node["Read the lead"].json.data.name }}`, `{{ $vars.COMPANY_NAME }}`, `{{ $now }}`, `{{ $today }}`, `{{ $itemIndex }}`, `{{ $workflow.name }}`, and `{{ $execution.id }}`. Expressions are evaluated by a limited interpreter, not by JavaScript `eval`: they support lookups, operators, and safe pure helpers, with hard limits on size and steps. They cannot reach `process`, `globalThis`, `fetch`, browser storage, or `constructor`/`__proto__`.
- A step may have several output handles, such as `true` and `false` on IF, or `case1`, `case2`, `case3`, and `fallback` on Switch. Only handles that receive items pass items to the next step.
- Errors stop the run unless the step sets **Continue on error** or the workflow error mode is Continue. Steps can also retry on failure with a set number of tries and wait time.
- The runner checks the graph for loops before it runs anything. Sub-workflows are limited to 4 levels of nesting.
- Every run is saved with each step input, output, logs, timing, and error, so you can inspect it on the Runs page.

## How node code is organized

| File | Role |
| --- | --- |
| `shared/catalog.ts` | Definitions for built-in nodes: type, label, category, description, fields, defaults, inputs, and outputs. Also builds the full catalog list and search helpers. |
| `shared/integrations/*.ts` | Service definitions for the 31 app nodes: base URL, auth, operations, field labels, body templates, and result keys. `shared/integrations/index.ts` turns them into `app.<id>` catalog nodes. |
| `shared/custom-nodes.ts` | Validation (`normalizeCustomNodeInput`) and catalog node building (`customNodeTypeDef`) for user-made custom API nodes. |
| `server/engine.ts` | Workflow runner. `runWorkflow()` schedules reachable steps in order; `executeNode()` switches on the node type and calls helper functions for triggers, AI, logic, core, data, and actions. The default branch sends `app.*` nodes to `executeIntegration()` and `custom.*` nodes to `executeCustomNode()`. |
| `server/integrations.ts` | Shared app integration executor: resolves templates and expressions, applies auth from node settings or a saved connection, sends requests with `integrationRequest()`, and shapes results. Gmail Send has a dedicated MIME builder. |
| `server/icloud-calendar.ts` | CalDAV handler for iCloud Calendar: calendar discovery, REPORT queries, PUT and DELETE, and iCalendar parsing and building. |
| `server/custom-nodes.ts` | Executor for custom API nodes: field placeholders, auth, headers, query, body, timeout, and result shaping. |
| `server/expression.ts` | Builds the expression context and evaluates `{{ ... }}` expressions with a safe interpreter that never compiles or runs dynamic code. |
| `shared/outbound-url.ts` | Shared outbound URL policy: only http/https, metadata always blocked, loopback/private network opt-in, URL redaction. |
| `server/outbound.ts` | Outbound fetch wrapper: DNS checks, redirect re-validation (max 5), timeout covering body read, and 10 MB response cap. |
| `server/ai.ts` | `completeChat()` talks to Ollama, OpenAI-compatible endpoints, and AI Horde. Demo AI replies are built in `server/engine.ts`. |
| `server/scheduler.ts` | Server-side schedule poller. `startScheduler()` runs due schedule triggers while the server runs. |
| `server/app.ts` | Express routes for the studio API, REST API v1, webhooks, forms, and chat. |
| `src/lib/browser/*` | Browser edition backend and local store. `backend.ts` answers the same studio API, runs the same engine, and implements local webhooks, forms, chat, API keys, saved connections, and schedule runs; `scheduler.ts` runs schedules while the tab is open. |
| `src/pages/Documentation.tsx` | The in-app Documentation tab that renders `shared/node-docs.ts`. |

## Triggers in the browser edition and the server edition

| Trigger | Browser edition (GitHub Pages) | Server edition (self-hosted) |
| --- | --- | --- |
| Manual Trigger | Runs from the editor and tests. | Runs from the editor, API v1, and tests. |
| Webhook Trigger | Local tester page `#/webhooks/<path>` calls the in-browser backend. External callers cannot reach a static site. | Public endpoint `/api/webhooks/<path>` with optional header-token, Basic, or HMAC signature auth. |
| Schedule Trigger | Runs while a tab with the site is open in this browser. State is saved in local storage. | Runs while the server process is up. State is saved in `schedules.json`. |
| Form Trigger | Local form page `#/forms/<path>` works in this browser while the workflow is Live. | Public form page `/forms/<path>` and API `/api/forms/<path>`. |
| Chat Trigger | Local chat page `#/chat/<path>` works in this browser while the workflow is Live. | Public chat page `/chat/<path>` and API `/api/chat/<path>`. |

In both editions, only workflows that are **Live** and have an enabled trigger with the matching path can be reached by a trigger link or route. The browser edition stores all data in this browser on this device. It does not use cookies for work data and sends nothing to GitHub or any Terressamation server.

## Node reference

## Triggers

### Manual Trigger

`trigger.manual` · Triggers

**What it does.** Start the workflow by hand from the editor or a test run.

**How it works.** Emits one item. A live run uses the trigger data supplied by the caller, such as the test payload; otherwise it reads the Sample payload JSON from the node settings. If the payload is not an object, it is wrapped as { data: value }.

**In the code.** shared/catalog.ts defines trigger.manual with samplePayload. server/engine.ts executeNode case "trigger.manual" picks options.triggerData or parses samplePayload with parseJsonValue() and returns one main item. runWorkflow() starts here when no startNodeId is given.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `samplePayload` | Sample payload | This JSON is sent to the first step when you press Run. |

**Output.** main: one item with the payload object.

**Tips.**

- Use the Sample payload tab in the inspector to set test data.
- Paste any object to simulate the input of the next steps.

### Webhook Trigger

`trigger.webhook` · Triggers

**What it does.** Run when an HTTP request hits the workflow webhook path.

**How it works.** Emits one item with { body, query, headers, method }. When a request carries body, query, headers, or method fields, those become the trigger item. Choose open access, a shared secret header, HTTP Basic auth with a username and password, or an HMAC-SHA256 signature of the raw request body. HMAC signatures are sent in a configurable header as sha256=<hex> or the plain hex digest, and they cover the exact bytes received, so send JSON with Content-Type: application/json. HMAC checks do not include a timestamp tolerance or replay protection. An optional Link expiry blocks requests with HTTP 410 after the date and time (`YYYY-MM-DDTHH:MM` local time, date-only to the end of that local day, or an ISO value with a timezone). An invalid expiry blocks the link with HTTP 410 "This link is not available." An optional Submission limit accepts only that many accepted requests, then returns HTTP 429 "This link has reached its submission limit." Failed method or auth checks do not consume a count. Counters persist per trigger in `public-limits.json` on the server or `publicCounters` in browser local storage; clearing app data resets them. Headers and auth values are redacted before the run is saved. In the server edition the endpoint is /api/webhooks/<path>; in the browser edition a local tester page (#/webhooks/<path>) calls the in-browser backend, and external URLs need the server edition. The local tester signs the compact JSON body it sends.

**In the code.** shared/catalog.ts defines path, method, sampleBody, auth, authHeader, authToken, basicUsername, basicPassword, hmacSecret, hmacHeader, expiresAt, and maxSubmissions. shared/webhook-auth.ts provides verifyBasicAuth(), verifyHmacSignature(), hmacSha256Hex(), and normalizeHmacHeaderName() using Web Crypto only. shared/public-limits.ts provides parseLinkExpiry(), normalizeSubmissionLimit(), evaluatePublicLimit(), and publicLimitKey(); server Store and BrowserStore keep counters in public-limits.json or browser publicCounters. server/engine.ts case "trigger.webhook" shapes the trigger item. server/app.ts handles /api/webhooks/:path: finds active workflows with a matching enabled node, checks method, expiry, auth, and the cap, then runs runWorkflowWithStore() with mode "webhook"; it captures the raw JSON body for HMAC checks. The browser uses webhookRoutes() in src/lib/browser/backend.ts and src/pages/WebhookTester.tsx with the same helpers.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `path` | Webhook path | Your endpoint becomes /api/webhooks/<path>. Only published workflows accept requests. Required. |
| `method` | Method |  |
| `sampleBody` | Sample body | Used for manual test runs. Incoming requests arrive as { body, query, headers, method }. |
| `auth` | Request auth | None, shared secret header, Basic auth, or HMAC signature. |
| `authHeader` | Header name | Header that carries the shared secret token (header auth only). |
| `authToken` | Secret token | Stored in this workflow config. Exports remove it, and it is never shown to callers. |
| `basicUsername` | Username | Callers send this username and password in an Authorization: Basic header. Required for Basic auth. |
| `basicPassword` | Password | Stored in this workflow config. Exports remove it, and it is never shown to callers. Required for Basic auth. |
| `hmacSecret` | HMAC secret | Signs the raw request body with HMAC-SHA256. Stored in this workflow config; exports remove it. Required for HMAC signature auth. |
| `hmacHeader` | Signature header | Header name that carries the signature. Send sha256=<hex> or the plain hex digest of the raw body. |
| `expiresAt` | Link expiry | Stop accepting requests after this date and time. Leave blank for no expiry. Use YYYY-MM-DDTHH:MM (local time), a date-only value for the end of that local day, or an ISO date with a timezone. |
| `maxSubmissions` | Submission limit | Stop accepting requests after this many accepted submissions. Leave blank or 0 for no limit. |

**Output.** main: one item with { body, query, headers, method }.

**Tips.**

- Flip Live in the top bar before sending requests.
- Use a long random value and store it in Connections or a password manager, not in chat or email.
- HMAC signatures cover the raw body bytes. There is no replay protection, so use HTTPS and check timestamps in a first step if you need them.
- Set a Link expiry or Submission limit before sharing the webhook URL. Failed auth and wrong-method requests do not consume the limit.

### Schedule Trigger

`trigger.schedule` · Triggers

**What it does.** Run on a repeating interval, once a day at a set time, or on a cron schedule.

**How it works.** Emits one item with executedAt and scheduledAt ISO times. Simple modes add N minutes or hours or run daily at a 24h time. Custom cron mode accepts 5 fields (minute hour day-of-month month day-of-week) or 6 fields with leading seconds, with lists, ranges, steps, and month or weekday names. When day-of-month and day-of-week are both restricted, either match runs the workflow. Daily at-times and cron schedules use the workflow Timezone setting when it is a valid IANA name, and local time otherwise; daylight-saving gaps are skipped and repeated times run in order. The server edition polls active workflows every 15 seconds; the first time a trigger is seen its clock starts at now, then it runs when getNextScheduleRun() says it is due. The browser edition does the same while the site is open in a tab. Missed runs run once when the tab or server is available again.

**In the code.** shared/schedule.ts exports parseCronExpression(), isValidCronExpression(), getNextCronRun(), getNextScheduleRun(), isValidTimeZone(), and describeSchedule(). It converts wall-clock times with Intl.DateTimeFormat and no dependencies. server/engine.ts case "trigger.schedule" builds the timestamp item. server/scheduler.ts startScheduler() drives the server edition (started in server/index.ts) and passes workflow.settings.timezone; it stores state in schedules.json. src/lib/browser/scheduler.ts startBrowserScheduler() drives the browser edition (started in src/main.tsx) with the same timezone argument and stores state in browser scheduleRuns.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `frequency` | Repeat every | Minutes, Hours, Day at a time, or Custom (cron). |
| `interval` | Interval | For minutes, use 1 or more. Schedules run while Terressamation is running. |
| `atTime` | Time (24h) | Uses the workflow timezone, or server/browser local time when no timezone is set. |
| `cronExpression` | Cron expression | 5 fields: minute hour day month weekday. Add a 6th field at the front for seconds. Use `*`, lists (`1,15`), ranges (`1-5`), steps (`*/15`), and names (`JAN-DEC`, `SUN-SAT`). Uses the workflow timezone. |

**Cron examples.**

| Expression | Meaning |
| --- | --- |
| `*/15 * * * *` | Every 15 minutes at second 0. |
| `0 9 * * 1-5` | Weekdays at 09:00. |
| `30 8 * * MON-FRI` | Weekdays at 08:30 using names. |
| `0 0 1 * *` | Midnight on the first day of each month. |
| `0 0 13 * 5` | The 13th of the month or any Friday (both day fields are restricted). |
| `*/10 * * * * *` | Every 10 seconds (6 fields with leading seconds). |

**Output.** main: one item with { executedAt, scheduledAt }.

**Tips.**

- Browser schedules run only while a tab with the site is open.
- Set Timezone in Workflow settings for daily and cron triggers; leave it blank to use local time.
- Invalid cron expressions never run; fix them before publishing.

### Form Trigger

`trigger.form` · Triggers

**What it does.** Show a hosted form page and run when someone submits it.

**How it works.** Emits one item with { body, query, headers, method }, where body holds the validated answers. Required fields, email format, number values, and select options are checked before the workflow runs. A Respond to Webhook node can send a custom reply. An optional Link expiry blocks the form page and submissions with HTTP 410 after the date and time; an invalid expiry blocks the link with HTTP 410 "This link is not available." An optional Submission limit accepts only that many replies, then returns HTTP 429 "This link has reached its submission limit." Invalid submissions do not consume a count. Counters persist per trigger in `public-limits.json` on the server or `publicCounters` in browser local storage; clearing app data resets them. In the browser edition the form link (#/forms/<path>) is local to this browser and works while the workflow is Live; a public link for other people needs the server edition.

**In the code.** shared/catalog.ts stores fields as JSON, plus expiresAt and maxSubmissions. shared/public-limits.ts provides parseLinkExpiry(), normalizeSubmissionLimit(), evaluatePublicLimit(), and publicLimitKey(); server Store and BrowserStore keep counters in public-limits.json or browser publicCounters. src/lib/browser/backend.ts formSchemaFor() and validateSubmission() parse and check fields. server/app.ts serves GET and POST /api/forms/:path in the server edition and checks expiry and the cap before running; src/lib/browser/backend.ts formRoutes() runs the same logic locally. src/pages/PublicForm.tsx renders the page.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `path` | Form link | Your public form lives at /forms/<path>. Publish the workflow to accept replies. Required. |
| `title` | Form title |  |
| `description` | Intro text |  |
| `fields` | Form fields (JSON) | A list of fields: name, label, type (text, email, textarea, number, select, checkbox), required, and options for selects. |
| `submitLabel` | Button text |  |
| `successMessage` | Message after submit |  |
| `sampleBody` | Sample submission (JSON) | Used when you test the workflow in the builder. Real submissions arrive as { body, query, headers, method }. |
| `expiresAt` | Link expiry | Stop accepting replies after this date and time. Leave blank for no expiry. Use YYYY-MM-DDTHH:MM (local time), a date-only value for the end of that local day, or an ISO date with a timezone. |
| `maxSubmissions` | Submission limit | Stop accepting replies after this many accepted submissions. Leave blank or 0 for no limit. |

**Output.** main: one item with { body, query, headers, method }.

**Tips.**

- Fields is a JSON array with name, label, type, and required.
- Add Respond to Webhook after the trigger to control the thank-you reply.
- Set a Link expiry or Submission limit to stop replies automatically. Invalid attempts and validation errors do not consume the limit.

### Chat Trigger

`trigger.chat` · Triggers

**What it does.** Give the workflow a chat page that runs on each message.

**How it works.** Emits one item with { message, sessionId, history }. The reply comes from the execution response body, a field named reply, text, answer, message, or output, or the matching field on the first output item. An optional Link expiry blocks the chat page and messages with HTTP 410 after the date and time; an invalid expiry blocks the link with HTTP 410 "This link is not available." An optional Submission limit accepts only that many messages, then returns HTTP 429 "This link has reached its submission limit." Empty or invalid messages do not consume a count. Counters persist per trigger in `public-limits.json` on the server or `publicCounters` in browser local storage; clearing app data resets them. In the browser edition the chat link (#/chat/<path>) works locally in this browser while Live; a public page for other people needs the server edition.

**In the code.** shared/catalog.ts defines path, title, greeting, placeholder, sampleMessage, expiresAt, and maxSubmissions. shared/public-limits.ts provides parseLinkExpiry(), normalizeSubmissionLimit(), evaluatePublicLimit(), and publicLimitKey(); server Store and BrowserStore keep counters in public-limits.json or browser publicCounters. server/engine.ts case "trigger.chat" shapes the message item. server/app.ts handles GET and POST /api/chat/:path; src/lib/browser/backend.ts chatRoutes() and replyFromExecution() run it locally. src/pages/PublicChat.tsx renders the page.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `path` | Chat link | Your chat page lives at /chat/<path>. Publish the workflow to accept messages. Required. |
| `title` | Chat title |  |
| `greeting` | Welcome message |  |
| `placeholder` | Input placeholder |  |
| `sampleMessage` | Sample message | Used when you test the workflow in the builder. Real messages arrive as { message, sessionId, history }. |
| `expiresAt` | Link expiry | Stop accepting messages after this date and time. Leave blank for no expiry. Use YYYY-MM-DDTHH:MM (local time), a date-only value for the end of that local day, or an ISO date with a timezone. |
| `maxSubmissions` | Submission limit | Stop accepting messages after this many accepted messages. Leave blank or 0 for no limit. |

**Output.** main: one item with { message, sessionId, history }.

**Tips.**

- Return a field called reply or text for a clean chat answer.
- History keeps the last messages from the same session.
- Set a Link expiry or Submission limit to stop new messages automatically. Empty messages do not consume the limit.

## AI

### AI Agent

`ai.agent` · AI

**What it does.** Write, draft, or reason with a prompt and the incoming data.

**How it works.** For each item it resolves the system prompt and prompt with expressions. In Demo AI mode it builds a deterministic reply from the item data; with Ollama, an OpenAI-compatible connection, or AI Horde it sends the messages to completeChat(). The answer is saved in the output field on a copy of the item.

**In the code.** shared/catalog.ts defines ai.agent fields. server/engine.ts case "ai.agent" resolves prompts with resolveText()/resolveValue(), calls demoAgentReply() for Demo AI or callAi() otherwise. aiSettings() reads provider, model, temperature, and the credentialId lookup from state.options.credentials. callAi() delegates to completeChat() in server/ai.ts.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `systemPrompt` | Role and instructions | Sets the voice, rules, and output format. |
| `prompt` | Prompt | Use {{ $json.field }} to pull data from the current item. Leave empty to send the item as JSON. |
| `outputField` | Save answer in field | The input item is kept and the answer is added under this key. |
| `provider` | AI provider | Demo AI works offline for instant tests. Ollama is free on your machine. OpenAI-compatible and AI Horde need a model name. |
| `credentialId` | Connection | Optional. Add a connection under Connections. Ollama defaults to http://127.0.0.1:11434. |
| `model` | Model | Leave empty to use the provider default. |
| `temperature` | Temperature | Lower is more focused. Higher is more creative. |

**Output.** main: each item with the answer saved in outputField (default "text").

**Tips.**

- Demo AI is free and offline; pick a saved connection for real model output.
- If the prompt is empty, the whole item JSON is sent.

### AI Summarizer

`ai.summarize` · AI

**What it does.** Turn long text into a short, clear summary.

**How it works.** Resolves the text expression, then either uses the built-in extractive summarizer in Demo AI mode or asks the chosen model for a summary within Max words. It adds the summary field and keeps the other item fields.

**In the code.** server/engine.ts case "ai.summarize" uses demoSummarize() and wordCount() for Demo AI or callAi() with a summarizer system message. server/ai.ts completeChat() handles real providers.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `text` | Text to summarize |  |
| `maxWords` | Max words |  |
| `outputField` | Save summary in field |  |
| `provider` | AI provider | Demo AI works offline for instant tests. Ollama is free on your machine. OpenAI-compatible and AI Horde need a model name. |
| `credentialId` | Connection | Optional. Add a connection under Connections. Ollama defaults to http://127.0.0.1:11434. |
| `model` | Model | Leave empty to use the provider default. |
| `temperature` | Temperature | Lower is more focused. Higher is more creative. |

**Output.** main: each item with the summary saved in outputField (default "summary").

**Tips.**

- Set Max words to control length.
- Great after HTTP, Gmail, or form nodes.

### AI Classifier

`ai.classify` · AI

**What it does.** Sort text into one of your categories.

**How it works.** Splits the Categories text on commas. Demo AI scores keywords for each label; real models return JSON that is checked against the allowed labels. Each item gets the chosen category, a confidence from 0 to 1, and a short reason.

**In the code.** server/engine.ts case "ai.classify" calls demoClassify() for Demo AI or parseAiObject() on the model reply; it matches the label case-insensitively and clamps confidence. Categories come from configValue("categories").

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `text` | Text to classify |  |
| `categories` | Categories | Comma-separated labels. The best match is returned. |
| `outputField` | Save label in field |  |
| `provider` | AI provider | Demo AI works offline for instant tests. Ollama is free on your machine. OpenAI-compatible and AI Horde need a model name. |
| `credentialId` | Connection | Optional. Add a connection under Connections. Ollama defaults to http://127.0.0.1:11434. |
| `model` | Model | Leave empty to use the provider default. |
| `temperature` | Temperature | Lower is more focused. Higher is more creative. |

**Output.** main: each item plus category (outputField), confidence, and reason.

**Tips.**

- Use two to ten clear labels.
- Keep labels short and different from each other.

### AI Extract

`ai.extract` · AI

**What it does.** Pull structured fields out of messy text.

**How it works.** Reads a comma-separated list of field names from Fields to extract. Demo AI matches names, emails, dates, amounts, and similar values with rules; real models return a JSON object. The object is saved in the output field on the item.

**In the code.** server/engine.ts case "ai.extract" calls demoExtract() in Demo AI mode or parseAiObject() with callAi() for real providers; keys come from splitting schema on commas.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `text` | Source text | Key: value lines work even in Demo AI mode. |
| `schema` | Fields to extract | A comma-separated list of field names. Numbers, emails, and booleans are detected automatically. |
| `outputField` | Save object in field |  |
| `provider` | AI provider | Demo AI works offline for instant tests. Ollama is free on your machine. OpenAI-compatible and AI Horde need a model name. |
| `credentialId` | Connection | Optional. Add a connection under Connections. Ollama defaults to http://127.0.0.1:11434. |
| `model` | Model | Leave empty to use the provider default. |
| `temperature` | Temperature | Lower is more focused. Higher is more creative. |

**Output.** main: each item with an object in outputField (default "data").

**Tips.**

- Use simple key names like name, email, company, priority.
- Missing values are left out of the extracted object.

### AI Sentiment

`ai.sentiment` · AI

**What it does.** Read the mood of a message as positive, neutral, or negative.

**How it works.** Demo AI uses a word-scoring function; real models return JSON with sentiment, score, and reason. The result adds the sentiment label, a score from -1 to 1, and a reason to each item.

**In the code.** server/engine.ts case "ai.sentiment" uses demoClassifySentiment() for Demo AI or parseAiObject() with callAi(); score is clamped to -1..1 and the label falls back from the score when needed.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `text` | Text to read |  |
| `outputField` | Save mood in field |  |
| `provider` | AI provider | Demo AI works offline for instant tests. Ollama is free on your machine. OpenAI-compatible and AI Horde need a model name. |
| `credentialId` | Connection | Optional. Add a connection under Connections. Ollama defaults to http://127.0.0.1:11434. |
| `model` | Model | Leave empty to use the provider default. |
| `temperature` | Temperature | Lower is more focused. Higher is more creative. |

**Output.** main: each item plus sentiment (outputField), score, and reason.

**Tips.**

- Use it to flag angry replies before routing.
- Score near zero means neutral.

### AI Translate

`ai.translate` · AI

**What it does.** Translate text into another language.

**How it works.** Resolves the text and Target language, then asks the chosen model for a translation that keeps meaning and tone. Demo AI cannot translate and returns a note plus the original text, so connect a model provider for real translations.

**In the code.** server/engine.ts case "ai.translate" builds a translator system prompt and calls callAi(); the reply is stored in outputField. Demo mode returns a fixed explanation string.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `text` | Text to translate |  |
| `targetLanguage` | Translate to |  |
| `outputField` | Save translation in field |  |
| `provider` | AI provider | Demo AI works offline for instant tests. Ollama is free on your machine. OpenAI-compatible and AI Horde need a model name. |
| `credentialId` | Connection | Optional. Add a connection under Connections. Ollama defaults to http://127.0.0.1:11434. |
| `model` | Model | Leave empty to use the provider default. |
| `temperature` | Temperature | Lower is more focused. Higher is more creative. |

**Output.** main: each item with the translation in outputField (default "translation").

**Tips.**

- Connect Ollama or an OpenAI-compatible provider for real output.
- Language names like Spanish or Japanese work well.

### AI Router

`ai.route` · AI

**What it does.** Send each item to a path chosen by AI.

**How it works.** Reads the text and sorts it into your categories, up to three. The first category label uses the category1 output, the second uses category2, and the third uses category3. Items that match no label go to fallback. Demo AI picks the label by matching keywords, so it works offline; a real provider reads the whole message.

**In the code.** shared/catalog.ts defines text, categories, and the shared AI provider fields. server/engine.ts case "ai.route" uses demoClassify() in demo mode or callAi() with a JSON reply for real providers, then pushes each item to category1, category2, category3, or fallback.

**Output.** category1, category2, category3, and fallback lists of items.

**Tips.**

- Put the labels in the order of the outputs you want.
- Connect AI Router straight to actions instead of adding a Switch step.
- Use AI Classifier and Switch if you need more than three paths.

### Knowledge Base Answer

`ai.knowledge` · AI

**What it does.** Find the best answer in your notes and reply with it.

**How it works.** Splits your notes into one line per note and scores each note by how many words it shares with the question. The top matches are listed in matches and the best line becomes the answer. Demo AI returns the best matching line with no API key. A real provider reads the top matches and writes a short answer from them, and says it does not know when the notes do not cover the question.

**In the code.** server/engine.ts case "ai.knowledge" tokenizes with knowledgeTokens() and stop words, scores notes by shared words, keeps topMatches notes, and returns the answer with matches and score. Demo mode picks the best note; real providers call callAi() with the notes as context.

**Output.** main: each item with the answer in outputField (default "answer"), matches, and score.

**Tips.**

- Put one fact or answer on each line of Your notes.
- Set topMatches to 3 or more for better answers with a real model.
- Demo AI is free and offline: try your notes before connecting a provider.

### Check Content

`ai.safety` · AI

**What it does.** Find private data or banned words in text.

**How it works.** Scans the text for emails, phone numbers, card-like numbers, and any banned words you list. It adds safe (true when nothing was found), flags (a list like email, phone number, card number, or word: spam), and redacted, which replaces the matches with [email], [phone], [card], or [hidden]. It works offline with no API key.

**In the code.** server/engine.ts case "ai.safety" runs email, card, phone, and banned-word checks with regular expressions per item and returns safe, flags, and redacted fields. shared/catalog.ts defines text and bannedWords.

**Output.** main: each item plus safe, flags, and redacted.

**Tips.**

- Use IF with {{ $json.safe }} equals false to send flagged messages to a person.
- Use {{ $json.redacted }} in a prompt or message to keep private data out of it.
- Banned words can be single words or short phrases.

## Core

The Core group includes utility nodes for encoding, text, lists, numbers, URLs, tables, files, compression, and feeds. They run in both editions unless a node says it needs the server.

| Node | Type | What it does |
| --- | --- | --- |
| Base64 | `core.base64` | Encode or decode text or JSON as standard or URL-safe Base64 |
| JWT | `core.jwt` | Sign or verify an HS256 JSON Web Token |
| URL | `core.url` | Parse a URL or build a URL with query parameters |
| Text | `core.text` | Upper, lower, trim, replace, split, join, find, count, length, wrap |
| Regex | `core.regex` | Test, match, extract, extract groups, or replace with a regular expression |
| Number | `core.number` | Sum, average, min, max, count, round, format, abs, ceil, floor |
| List | `core.list` | First, last, pick, slice, chunk, reverse, flatten, unique, sort, join, length |
| HTML Table | `core.htmlTable` | Extract rows from an HTML table into items |
| Delimited Text | `core.textTable` | Convert delimited text to items or items to text |
| File | `core.file` | Read, write, or list files inside the server data folder (server edition only) |
| Compression | `core.gzip` | gzip text to Base64 or Base64 to text |
| RSS Feed | `core.rss` | Parse RSS 2.0 or Atom feed text into items |


### HTTP Request

`core.http` · Core

**What it does.** Call any REST API, with no code.

**How it works.** For each item it resolves the URL, query parameters, headers, and body with expressions, then sends the request with a timeout. A saved HTTP headers connection can add auth headers without pasting tokens. JSON responses become fields on the output item with _http.statusCode; other responses are stored in data. Non-2xx responses stop the node with the status and a short body.

Outbound requests allow only http:// and https:// URLs and reject URLs with embedded usernames or passwords. Cloud metadata and link-local addresses are always blocked. Loopback and private network targets, such as localhost or 127.0.0.1, are blocked by default; set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` on the server (or `VITE_TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` in a browser build) to allow local Ollama or LAN services. On the server, DNS answers and every redirect target are checked (max 5 redirects). The timeout covers reading the response body too, and response bodies are capped at 10 MB. Errors show URLs without usernames, passwords, or query values.

**In the code.** shared/catalog.ts defines method, url, headers, query, bodyType, body, credentialId, timeout. server/engine.ts case "core.http" calls executeHttp(), which merges credential headers from state.options.credentials, builds the URL, encodes JSON or form bodies, and sends the request through the outbound guard (server/outbound.ts and shared/outbound-url.ts) with a timeout that covers the whole body and a 10 MB response cap. The browser uses the same engine with bound fetch().

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `method` | Method |  |
| `url` | URL | Expressions are allowed in the URL, headers, query, and body. Required. |
| `headers` | Headers |  |
| `query` | Query parameters |  |
| `bodyType` | Body type |  |
| `body` | Body |  |
| `credentialId` | Header auth (optional) | Adds encrypted headers from a connection. |
| `timeout` | Timeout (seconds) |  |

**Output.** main: one item per input item with response fields and _http.statusCode (or { data, _http }).

**Tips.**

- Use {{ $json.field }} inside the URL, headers, or body.
- Pick a saved HTTP headers connection for tokens instead of typing them into the node.

### Read Web Page

`core.webReader` · Core

**What it does.** Open a web page and get its title, text, and links.

**How it works.** Fetches the URL for each item with a 30 second timeout, the outbound guard, and a 2 MB size limit. HTML pages are cleaned into plain text with the title and up to 100 links; JSON, CSV, and plain text are kept as text. The longest text setting caps how much text is returned. Non-2xx responses stop the step with the status. In the browser edition the page must allow cross-origin requests.

**In the code.** shared/catalog.ts defines url and maxChars. server/engine.ts case "core.webReader" calls fetchOutboundText() from server/outbound.ts and reuses extractHtmlTitle(), htmlToText(), and extractHtmlLinks() from shared/html.ts, then stores url, title, text, links, and statusCode on each item.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `url` | Page URL | The address to open. Use {{ $json.url }} to read a link from an earlier step. Required. |
| `maxChars` | Longest text | Keep only the first part of the page text. Use 1000 to 100000. |

**Output.** main: each item plus url, title, text, links, and statusCode.

**Tips.**

- Use {{ $json.url }} to read a link from an earlier step.
- Pass {{ $json.text }} to AI Summarizer or Knowledge Base Answer.
- Some sites block bots or browser requests; use the server edition for pages that block CORS.

### Fill Template

`core.template` · Core

**What it does.** Fill a text template with values from each item.

**How it works.** For each item it replaces every {{ expression }} in the template with the value from that item and stores the filled text under outputField. Plain words stay as they are. Use it to build prompts, emails, and messages before sending them.

**In the code.** shared/catalog.ts defines template and outputField. server/engine.ts case "core.template" resolves the template with resolveText() using ctxFor() per item and writes the result to outputField.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `template` | Template | Plain text with values in double braces, like {{ $json.name }}. Values are filled for each item. Required. |
| `outputField` | Save text in field | The filled text is stored under this key. The other item fields stay. |

**Output.** main: each item plus the filled text in outputField (default "text").

**Tips.**

- Use {{ $json.name }} and {{ $json.orderId }} inside a sentence.
- Pass the filled text to AI Agent or a Send Email step.

### GraphQL Request

`core.graphql` · Core

**What it does.** Run a GraphQL query or mutation and keep the data.

**How it works.** For each item it resolves the endpoint URL, query, JSON variables, and headers with expressions, then sends a POST request with { query, variables }. A saved HTTP headers connection can add auth headers without pasting tokens. The output item is { data, errors, _http }. GraphQL errors in a 200 response stay in errors and add a log note; non-2xx responses or invalid JSON stop the node with the status and a short message. Requests use the outbound guard, timeout, and response size limit.

**In the code.** shared/catalog.ts defines url, query, variables, headers, credentialId, timeout. server/engine.ts case "core.graphql" calls executeGraphql(), which merges credential headers, parses the variables object, and sends the request through fetchOutboundText() from server/outbound.ts.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `url` | GraphQL endpoint | Expressions are allowed in the endpoint, query, variables, and headers. Required. |
| `query` | Query | A GraphQL query or mutation. Expressions like {{ $json.id }} are resolved first. Required. |
| `variables` | Variables (JSON) | Optional JSON object of GraphQL variables. Expressions are resolved before parsing. |
| `headers` | Headers |  |
| `credentialId` | Header auth (optional) | Adds saved headers from an HTTP headers connection. Node headers take priority. |
| `timeout` | Timeout (seconds) |  |

**Output.** main: one item per input item with { data, errors, _http: { statusCode } }.

**Tips.**

- Store API tokens in an HTTP headers connection instead of typing them into the node.
- Use variables instead of pasting values into the query text.
- GraphQL errors with HTTP 200 stay in errors so the next step can check them.

### Edit Fields

`core.set` · Core

**What it does.** Add or overwrite values on each item.

**How it works.** For every item it resolves each field value with expressions and writes it to the item. Keep incoming fields controls whether the old fields stay. Values can be text, numbers, booleans, JSON, or expressions.

**In the code.** server/engine.ts case "core.set" normalizes the fields array from configValue("fields") with normalizeKv(), resolves each value with resolveValue(), and returns new items. Undefined results become null.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `fields` | Fields to set | A value that is one full {{ expression }} keeps its type. Mixed text becomes a string. |
| `includeOtherFields` | Keep incoming fields | Leave on to add to each item. Turn off to output only the fields above. |

**Output.** main: each item with the configured fields set.

**Tips.**

- Turn off Keep incoming fields to send only the new shape.
- Use it to rename or tidy data before a database or API step.

### Code

`core.code` · Core

**What it does.** Shape data with JavaScript for full control.

**How it works.** Your code runs in an async function with $input ($input.all(), $input.first(), $input.last(), $input.item), $json, $itemIndex, $now, input, console, and fetch. Return an array of objects, a single object, or { json: {...} } items. In each mode it runs once per item; in all mode it runs once with every item. Console lines appear in the step logs.

**In the code.** shared/catalog.ts defines mode and code. server/engine.ts compileCode() builds an AsyncFunction with the allowed arguments and executeCode() calls it, converts results with entriesToItems(), and makes console logs through makeLogConsole(). In each mode a null result drops the item and undefined keeps the original item.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `mode` | Mode |  |
| `code` | JavaScript | Available: $input.all(), $input.first(), $json, $itemIndex, $now, console.log(). Top-level await works. Code is not sandboxed; only run workflows you trust. |

**Output.** main: items built from the code return value.

**Tips.**

- Code is trusted JavaScript; only run workflows you wrote or reviewed. In the browser edition, Code runs in the page and can read data in this browser's storage and contact other sites. Workflows that contain Code steps ask for trust confirmation before import, and files over 2 MB are rejected.
- Use all mode for sorting or grouping across every item.

### Markdown

`core.markdown` · Core

**What it does.** Convert Markdown to safe HTML or HTML back to Markdown.

**How it works.** Markdown to HTML escapes all raw HTML first, then turns headings, paragraphs, emphasis, inline and fenced code, lists, blockquotes, horizontal rules, and links into HTML. Links allow only http, https, mailto, and relative targets, so javascript, data, and vbscript links are dropped. HTML to Markdown removes script, style, and similar blocks, keeps safe links, drops unsafe link targets to plain text, and strips all remaining tags. Each output item keeps the input fields plus the converted text in outputField and a format value of html or markdown.

**In the code.** shared/catalog.ts defines mode, text, outputField. shared/markdown.ts exports markdownToHtml(), htmlToMarkdown(), escapeHtml(), decodeHtmlEntities(), and sanitizeLinkUrl(). server/engine.ts case "core.markdown" resolves expressions with resolveText() and converts each item.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `mode` | Mode |  |
| `text` | Text | Expressions are allowed. Markdown output escapes raw HTML; links allow only http, https, mailto, and relative targets. Required. |
| `outputField` | Save result in field | The converted text is stored here. The format field records html or markdown. |

**Output.** main: each input item plus outputField (default "output") and format (html or markdown).

**Tips.**

- Markdown to HTML escapes raw HTML so pasted text cannot inject tags.
- Unsafe links such as javascript: are dropped; the link text stays.
- Use HTML to Markdown to clean rich text before sending it to a text-only field.

### XML

`core.xml` · Core

**What it does.** Parse XML text into JSON or build XML text from JSON.

**How it works.** Parse reads XML text and returns JSON. The root element content is returned directly without a wrapper key. An element with only text becomes a trimmed string; attributes become keys prefixed with @; repeated sibling elements become arrays; text on an element with attributes or children becomes #text. Build takes a JSON value (a JSON string is parsed first) and wraps it in rootName: object keys become child elements, arrays repeat the element, @ keys become attributes, and #text adds text content. DOCTYPE and ENTITY declarations are rejected, entities are limited to the predefined five and numeric references, and input and output are capped at 1 MB, 64 levels, 50,000 elements, and 100 attributes per element. Bad XML or JSON stops the node with a clear message.

**In the code.** shared/catalog.ts defines operation, value, rootName, outputField. shared/xml.ts exports parseXml() and buildXml() with secure limits. server/engine.ts case "core.xml" resolves expressions per item, calls parseXml() or buildXml(), and writes the result under outputField (default "data").

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Parse turns XML text into JSON. Build turns JSON into XML text. |
| `value` | XML or JSON | Expressions are allowed. Parse expects XML text. Build expects a JSON value (a JSON string also works). DOCTYPE and ENTITY declarations are rejected. Required. |
| `rootName` | Root element | Name of the root element for Build XML. Must be a valid XML name. |
| `outputField` | Save result in field | Parsed JSON or built XML is stored in this field. The other item fields stay. |

**Output.** main: each input item keeps its fields plus outputField with parsed JSON or built XML text.

**Tips.**

- DOCTYPE and ENTITY declarations are rejected to block external-entity attacks.
- Use @id in build JSON to add an id attribute to the parent element.
- Parse returns the root element content directly; add your own wrapper field if you need the root tag name.

### HTML

`core.html` · Core

**What it does.** Extract text, title, or links from HTML without running scripts.

**How it works.** For each item the node resolves the HTML text and applies the chosen operation. Extract text removes the head element, comments, declarations, scripts, styles, templates, and tags, turns block tags into line breaks, decodes common entities, and collapses extra whitespace. Extract title returns the first title element text. Extract links returns an array of { text, href } pairs, decodes entities in attributes, ignores anchors without href, and skips javascript, vbscript, and data targets. Nothing is fetched or executed. Input is capped at 1 MB, link results at 500 links, and text at 200,000 characters.

**In the code.** shared/catalog.ts defines operation, value, outputField. shared/html.ts exports htmlToText(), extractHtmlTitle(), and extractHtmlLinks() using a linear scanner with quote-aware tag skipping. server/engine.ts case "core.html" resolves expressions with resolveValue(), runs the chosen helper per item, and stores the result under outputField (default "data").

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Text removes head, scripts, styles, comments, and tags, then decodes common entities. Links returns { text, href } pairs and skips javascript, vbscript, and data targets. |
| `value` | HTML | HTML text or an expression that returns HTML. Scripts are never run and nothing is fetched. Required. |
| `outputField` | Save result in field | Extracted text, title, or links array is stored in this field. The other item fields stay. |

**Output.** main: each input item keeps its fields plus outputField with a text string, title string, or links array.

**Tips.**

- Use Extract title after HTTP Request to label pages or feeds.
- Extract links skips unsafe javascript: and data: targets.
- Pair with Markdown when you need to turn HTML into Markdown instead.

### Merge

`core.merge` · Core

**What it does.** Join two branches back together.

**How it works.** Append mode joins input1 items then input2 items. Combine by position mode pairs items by index and merges their fields, with input2 winning on key clashes, until the longer input runs out. Combine by matching field mode reads a key from each item, for example an ID or email, and joins only items with the same key; unmatched items from Input 1 stay as they are and unmatched items from Input 2 are added at the end.

**In the code.** shared/catalog.ts defines inputs input1 and input2 plus mode, key1, and key2. server/engine.ts case "core.merge" reads inputByHandle and returns appended, index-combined, or key-matched items.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `mode` | How to join | Pick how items from the two inputs should meet. |
| `key1` | Match Input 1 by | A field that identifies each record, like an email or ID. |
| `key2` | Match Input 2 by | Use the same kind of value as Input 1 so records can pair up. |

**Output.** main: merged items.

**Tips.**

- Use Append after two parallel branches.
- Combine by position needs both branches to produce items in the same order.
- Use Combine by matching field to join contacts or orders on an email or ID.

### Wait

`core.wait` · Core

**What it does.** Pause the workflow for a short time.

**How it works.** Sleeps between 0 and 60 seconds, then passes the input items through unchanged. Tests replace the sleep with a fake timer so they stay fast.

**In the code.** server/engine.ts case "core.wait" clamps the seconds value, uses state.options.sleep when provided, otherwise sleepReal(), then returns inputItems.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `seconds` | Seconds | Use 0–60 seconds. Items pass through unchanged. |

**Output.** main: the original input items.

**Tips.**

- Short waits help with rate limits between API calls.
- For long waits, use a schedule trigger instead.

### Date & Time

`core.dateTime` · Core

**What it does.** Format, shift, or read the current date and time.

**How it works.** Format turns a date into text with tokens YYYY, MM, MMMM, MMM, DD, dddd, ddd, HH, mm, and ss. It uses the workflow timezone when set (UTC otherwise); month and weekday names use the workflow locale when set. Add shifts a date by minutes, hours, days, or weeks and returns an ISO time. Now returns the run start time as ISO. A missing or invalid date stops the node.

**In the code.** server/engine.ts case "core.dateTime" parses the value with new Date(), uses state.runDate for now, formats with token replacement in UTC, and adds unitMs offsets.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation |  |
| `value` | Date value | An ISO date, a readable date, or an expression that returns one. |
| `format` | Format | Tokens: YYYY, MM, MMMM, MMM, DD, dddd, ddd, HH, mm, ss. Month and weekday names use the workflow locale; time uses the workflow timezone (UTC if unset). Leave empty for an ISO timestamp. |
| `amount` | Amount |  |
| `unit` | Unit | Use a negative amount to subtract time. |
| `outputField` | Save result in field |  |

**Output.** main: each item plus the result in outputField (default "date").

**Tips.**

- Set a workflow timezone and locale to localize month and weekday names.
- Add days then Format to build due dates.

### Crypto

`core.crypto` · Core

**What it does.** Hash text, sign with HMAC, or create a UUID.

**How it works.** Hash creates a digest of the value with sha256, sha512, sha1, or md5 in hex or base64. HMAC uses a secret and the same algorithms. UUID creates a random identifier per item. The result is saved in the output field.

**In the code.** server/engine.ts case "core.crypto" calls createHash(), createHmac(), or randomUUID() from node:crypto; the browser build aliases node:crypto to src/lib/browser/crypto.ts.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation |  |
| `algorithm` | Algorithm |  |
| `value` | Text to process |  |
| `secret` | HMAC secret | Kept in workflow config and stripped from exports when stored as a secret field. |
| `encoding` | Output encoding |  |
| `outputField` | Save result in field |  |

**Output.** main: each item plus hash, signature, or UUID in outputField.

**Tips.**

- Never store passwords with plain MD5 or SHA; use a real password hash.
- HMAC helps verify webhook signatures.

### Sub-workflow

`core.subworkflow` · Core

**What it does.** Run another workflow and use its result.

**How it works.** Finds another workflow by exact name or ID and runs it for each input item, passing the item as trigger data. Wait for the result controls whether the child output or the original item leaves the node. Nesting is limited to 4 levels and a workflow cannot call itself.

**In the code.** server/engine.ts case "core.subworkflow" resolves the key with resolveText(), calls state.options.resolveWorkflow(), then runWorkflow() with mode "test", depth + 1, and skipErrorWorkflow. A failed child stops the parent with its error.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `workflow` | Workflow | Enter the exact name or ID of another workflow. Its first trigger receives each item as JSON. Up to 4 levels deep. Required. |
| `waitForResult` | Wait for the result | On: this node outputs what the child workflow returned. Off: items pass through after the child finishes. |

**Output.** main: child workflow output items, or the input items when waitForResult is off.

**Tips.**

- Keep shared logic in one workflow and reuse it.
- Set waitForResult off for fire-and-forget sub-workflows.

### Respond to Webhook

`core.respond` · Core

**What it does.** Send your own status, headers, and body back to the caller.

**How it works.** Works with Webhook and Form triggers. Resolves the status code (200 to 599), headers, and body; a JSON body is parsed when valid. The execution stores this response and the trigger route returns it to the caller. Items pass through unchanged.

**In the code.** shared/catalog.ts defines statusCode, body, headers. server/engine.ts case "core.respond" resolves fields, parses JSON bodies, and sets state.executionMeta.response. server/app.ts and src/lib/browser/backend.ts return that response from webhook and form routes.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `statusCode` | Status code |  |
| `body` | Response body | JSON with expressions. Leave empty to return the items unchanged. |
| `headers` | Response headers |  |

**Output.** main: the original input items.

**Tips.**

- Use it on webhook workflows that expect JSON in reply.
- Status 204 works for empty acknowledgements.

### Stop and Error

`core.stopError` · Core

**What it does.** Stop the workflow and report an error.

**How it works.** Resolves the error message with expressions and stops the run by throwing an error, so steps after it do not run. Node error settings still apply: retries can be configured, and when error handling is set to continue the run records the step error and passes the input items on with an error field.

**In the code.** shared/catalog.ts defines message and one error output handle for continue mode. server/engine.ts case "core.stopError" resolves the message with resolveText() and throws an Error; the workflow runner catches it, marks the step and run as error, and stores the message.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `message` | Error message | Expressions are allowed. The run stops as an error with this message. Required. |

**Output.** No items normally: the run stops with the rendered error message. With Continue error handling, input items pass on with an error field.

**Tips.**

- Use it inside an IF branch to reject bad input with a clear message.
- Add expressions such as {{ $json.orderId }} so the error says which item failed.

### Sticky Note

`core.note` · Core

**What it does.** Leave a free-floating note on the canvas for your team.

**How it works.** A sticky note is a canvas annotation, not a workflow step. Set its text and color in the Inspector. It has no handles on the canvas, never runs, does not appear in execution steps, and the Checks panel ignores it. Notes stay in the workflow JSON, version history, and exports; n8n export uses a n8n sticky note.

**In the code.** shared/catalog.ts defines core.note with text and color fields, zero visible handles in src/builder/FlowNode.tsx, and a pastel card style in src/builder/builder.css. server/engine.ts filters core.note out before choosing a trigger or running steps. shared/lint.ts excludes notes from runnable checks. src/lib/n8n.ts maps core.note to n8n-nodes-base.stickyNote.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `text` | Note text | A note on the canvas. It does not run and does not pass data. |
| `color` | Color | Pick a note color for this card on the canvas. |

**Output.** None. Sticky notes stay on the canvas and do not run or output items.

**Tips.**

- Use notes to label a branch or remind the next editor why a step exists.
- Per-node notes in the Inspector still work for notes attached to a single step.
- Delete a sticky note like any other node: select it and press Delete.

## Logic

### IF

`logic.if` · Logic

**What it does.** Send each item down a true or false path.

**How it works.** Checks every item against the condition list. With Run this path when set to Every condition is true, all conditions must pass; with At least one condition is true, one is enough. Matching items go to true and the rest go to false. Left and right values support expressions and operators such as equals, contains, gt, exists, and regex.

**In the code.** shared/catalog.ts defines combinator and conditions. server/engine.ts case "logic.if" calls evaluateConditions() (which calls evaluateCondition() and looseEquals()) per item and returns { true, false } outputs. The workflow runner only runs nodes connected to a handle that received items.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `combinator` | Run this path when | Choose how the conditions below work together. |
| `conditions` | Conditions | Example: check {{ $json.email }} contains @gmail.com. Values can be plain text, numbers, or {{ $json.field }}. |

**Output.** true and false: two lists of items.

**Tips.**

- Both branches are optional; connect only the one you need.
- Use {{ $json.field }} on either side of a condition.

### Filter

`logic.filter` · Logic

**What it does.** Keep only the items that match a condition.

**How it works.** Runs the same condition checks as IF on each item. Matching items leave on kept; the others leave on discarded so you can handle or ignore them separately.

**In the code.** server/engine.ts case "logic.filter" calls evaluateConditions() per item and returns { kept, discarded }. Condition helpers live in the same file (evaluateCondition, looseEquals, isEmptyValue).

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `combinator` | Run this path when | Choose how the conditions below work together. |
| `conditions` | Conditions | Example: check {{ $json.email }} contains @gmail.com. Values can be plain text, numbers, or {{ $json.field }}. |

**Output.** kept and discarded: two lists of items.

**Tips.**

- Connect discarded if you want to log rejected items.
- Use exists or isNotEmpty to drop blank values.

### Switch

`logic.switch` · Logic

**What it does.** Route items to one of several cases.

**How it works.** Compares the Value to compare with each case value using loose equality. The first match wins; items that match no case go to fallback. Each case value is a full expression, so you can write a fixed word or a value from the item.

**In the code.** server/engine.ts case "logic.switch" loops cases case1..case3 and pushes items to outputs case1, case2, case3, or fallback based on looseEquals().

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `value` | Value to compare | Usually a field from the previous step, like {{ $json.category }}. |
| `case1` | Case 1 — send here if value equals | Text, a number, or {{ $json.field }}. Leave blank to skip this case. |
| `case2` | Case 2 — send here if value equals | Text, a number, or {{ $json.field }}. Leave blank to skip this case. |
| `case3` | Case 3 — send here if value equals | Text, a number, or {{ $json.field }}. Leave blank to skip this case. |

**Output.** case1, case2, case3, and fallback lists.

**Tips.**

- Case values are expressions: use text for constants or {{ $json.x }} for dynamic values.
- Leave a case blank if you do not need it.

### Do Nothing

`logic.noop` · Logic

**What it does.** Let items pass through unchanged.

**How it works.** Returns the incoming items exactly as they arrived. Use it as a placeholder on a branch, as a clean end point for a path, or while you plan the next step.

**In the code.** server/engine.ts case "logic.noop" returns { main: inputItems }. shared/catalog.ts defines the node with one input and one output and no settings.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `none` | No settings needed | Items pass through unchanged. There is nothing to set. |

**Output.** main: the same items, unchanged.

**Tips.**

- Use it to mark the end of a branch so the flow is easy to read.
- Disabled nodes already pass items through, so this is best for an active step.

### Random Chance

`logic.chance` · Logic

**What it does.** Send each item to one path by chance.

**How it works.** Each item rolls a random number from 0 to 99. It goes to true when the roll is below the chance value and to false otherwise. A value of 0 sends every item to false and 100 sends every item to true. This is useful for A/B tests, samples, or adding a little randomness.

**In the code.** server/engine.ts case "logic.chance" clamps percent to 0..100 and uses Math.random() per item to fill the true and false outputs.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `percent` | Chance of True (%) | Use 0 to 100. Each item rolls a random number and goes to True when it is below this value. |

**Output.** true and false: two lists of items.

**Tips.**

- Set 50 for an even split, or 10 to send about one item in ten to the True path.
- Runs are random, so repeated runs can split items differently.

### Check for Errors

`logic.errorCheck` · Logic

**What it does.** Send failed items to one path and clean items to another.

**How it works.** Checks an error field on each item. Items with an empty or missing value go to ok; items with any other value go to error. When an earlier step fails and its error handling is set to continue, it adds an error field to the items it passes on, so this node can separate them.

**In the code.** server/engine.ts case "logic.errorCheck" reads the error field from item.json, checks it with isEmptyValue(), and returns error and ok outputs.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `field` | Error field | Items with a value in this field go to Has error. Steps set this field when they continue after a failure. |

**Output.** error and ok: two lists of items.

**Tips.**

- Connect the Has error output to a Slack message or a cleanup step.
- Change the error field if an earlier step uses a different field name.

### Compare Lists

`logic.compare` · Logic

**What it does.** Find what is the same or different between two lists.

**How it works.** Reads each list and builds a key for every item with the match fields. Items in Input 1 whose key also appears in Input 2 go to same. Items only in Input 1 go to onlyInFirst, and items only in Input 2 go to onlyInSecond. If both match fields are empty, the whole item JSON is the key. Values are compared as loose text, so the number 7 and the text 7 match.

**In the code.** server/engine.ts case "logic.compare" uses inputByHandle.input1 and inputByHandle.input2, resolves key1 and key2 per item, builds key sets, and returns onlyInFirst, onlyInSecond, and same outputs.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `key1` | Match Input 1 by | A value that identifies each record, like an email or ID. Leave both match fields empty to compare whole items. |
| `key2` | Match Input 2 by | Use the same kind of value as Input 1 so records can pair up. |

**Output.** onlyInFirst, onlyInSecond, and same lists.

**Tips.**

- Use it to find new records, missing records, or overlaps between two sources.
- Match on a stable value like an email address or order ID.
- Connect just the outputs you need; unused outputs are ignored.

### Wait Until Time

`logic.waitUntil` · Logic

**What it does.** Pause until a date and time, then continue.

**How it works.** Reads the Wait until value as a date and time. If the time is in the future, the step sleeps until then and passes the items on. If the time has already passed, it continues at once. Choose a longest wait from 0 to 300 seconds; if the target is later than that, the step stops with a clear error so runs never hang for a long time. Tests can replace the sleep with a fake timer.

**In the code.** server/engine.ts case "logic.waitUntil" resolves the until value, parses it with Date.parse(), checks the maxSeconds limit, uses state.options.sleep when provided or sleepReal(), and returns inputItems.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `until` | Wait until | A date and time like 2027-01-01T09:00:00Z, or a field that holds one. |
| `maxSeconds` | Longest wait (seconds) | Use 0 to 300. The step stops with an error if the target time is later than this. |

**Output.** main: the original input items after the wait.

**Tips.**

- Use it with a date field from an earlier step, like {{ $json.sendAt }}.
- Keep waits short in editor tests. For hours or days, use a schedule trigger instead.

## Data

### Split Out

`core.splitOut` · Data

**What it does.** Turn a list inside one item into separate items.

**How it works.** Resolves the array field and creates one output item per entry. Objects keep their fields; simple values become { value }. If the field is not an array, the node stops with a clear error.

**In the code.** server/engine.ts case "core.splitOut" resolves the field expression with resolveValue() and loops entries into items.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `field` | Array field | An expression that returns an array. Objects are kept; plain values become { value }. |

**Output.** main: one item per array entry.

**Tips.**

- Use it after an API list or an Aggregate collect step.
- The field must be an array, not a JSON string; parse JSON first if needed.

### Aggregate

`core.aggregate` · Data

**What it does.** Collect many items into one result.

**How it works.** Collect puts every item JSON into one array field. Count returns the number of items. Sum adds a numeric expression. Join builds text from an expression with a separator. First returns the first item. The output field name sets where the result is saved.

**In the code.** server/engine.ts case "core.aggregate" handles modes collect, count, sum, join, and first; sum uses toFiniteNumber() and rounds to 10 decimals; join uses stringifyValue().

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `mode` | Operation |  |
| `outputField` | Output field |  |
| `valueExpression` | Value expression |  |
| `separator` | Separator |  |

**Output.** main: one item with the result in outputField.

**Tips.**

- Great before sending a digest email or a chat summary.
- Use Join with {{ $json.title }} to build a bullet list.

### Limit

`core.limit` · Data

**What it does.** Keep only the first or last items.

**How it works.** Takes at most Max items from the start or the end of the list. A Max of zero or less returns an empty list.

**In the code.** server/engine.ts case "core.limit" slices inputItems with Array.slice() after clamping max and checking the from setting.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `max` | Max items |  |
| `from` | Keep |  |

**Output.** main: up to Max items.

**Tips.**

- Use it to cap API results or top-N lists.
- Choose Last items to grab the newest entries.

### Sort

`core.sort` · Data

**What it does.** Order items by any value.

**How it works.** Resolves the sort expression on each item. Numbers sort numerically and text sorts naturally, ignoring case. Equal values keep their original order. Order controls ascending or descending.

**In the code.** server/engine.ts case "core.sort" maps items to { item, index, key } using resolveValue(), compares with toFiniteNumber() or localeCompare(), and returns items in sorted order.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `field` | Sort by | Numbers sort as numbers; other values sort as text. |
| `order` | Order |  |

**Output.** main: sorted items.

**Tips.**

- Sort by score with descending order for leaderboards.
- Sort before Limit to get the top items.

### Remove Duplicates

`core.dedupe` · Data

**What it does.** Drop repeated items based on a value.

**How it works.** Resolves the compare expression for each item and keeps the first item for each unique value. Objects and arrays are compared by their JSON text; text, numbers, and booleans are compared by type and value.

**In the code.** server/engine.ts case "core.dedupe" builds a Set of keys from resolveValue() results with safeJson() for objects and returns the first item for each key.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `field` | Compare by |  |

**Output.** main: unique items in their original order.

**Tips.**

- Compare by email or id to remove duplicate leads.
- Try {{ $json.email }} or {{ $json.id }}.

### JSON

`core.json` · Data

**What it does.** Parse a JSON string or turn a value into JSON text.

**How it works.** Parse reads a JSON string into a value and saves it in the output field; a non-string value passes through. Stringify converts any value into compact JSON text. The other item fields stay.

**In the code.** server/engine.ts case "core.json" resolves the value with resolveValue(), calls JSON.parse() or JSON.stringify(), and saves the result under outField().

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `mode` | Operation |  |
| `value` | Value | A JSON string to parse, or a value to stringify. Expressions welcome. |
| `outputField` | Save result in field |  |

**Output.** main: each item plus the result in outputField (default "data").

**Tips.**

- Use Parse after a Code or HTTP step that returns a JSON string.
- Use Stringify before sending an object in a text field.

### CSV

`core.csv` · Data

**What it does.** Parse CSV text into items or turn items into CSV.

**How it works.** Parse reads CSV text, uses the first row as column names when enabled, handles quotes and commas inside quotes, and emits one item per data row. Stringify collects every key across items as headers, escapes cells, and returns one csv text field.

**In the code.** server/engine.ts case "core.csv" uses parseCsvRows() for parsing and an escapeCell() helper for stringify; values resolve with resolveText().

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation |  |
| `value` | CSV text | Handles quoted fields, commas, and line breaks inside quotes. |
| `delimiter` | Delimiter | Usually a comma. Use a tab or semicolon if your file needs it. |
| `hasHeader` | First row has column names | On: each row becomes fields named by the first row. Off: columns are named column_1, column_2, and so on. |
| `outputField` | Save CSV text in field |  |

**Output.** Parse: one item per row. Stringify: one item with csv text in outputField.

**Tips.**

- CSV parse is handy for form exports and reports.
- Change the delimiter for semicolon or tab files.

## Actions

### Slack

`action.slack` · Actions

**What it does.** Post a message with a Slack incoming webhook.

**How it works.** For each item it resolves the webhook URL and message text, then POSTs { text } as JSON. Slack formatting such as *bold* and links works in the message. Each output item gains sent: true and channel: slack.

**In the code.** shared/catalog.ts defines webhookUrl and message. server/engine.ts case "action.slack" resolves expressions with resolveText() and calls postJson() with a 30 second timeout; errors include the HTTP status and a short response body.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `webhookUrl` | Slack webhook URL | Create an incoming webhook in Slack. The URL is saved in this workflow, so avoid exporting it to others. Required. |
| `message` | Message | Slack formatting is supported. Expressions are resolved per item. |

**Output.** main: each item plus sent: true and channel: "slack".

**Tips.**

- Create an incoming webhook in your Slack app settings.
- The webhook URL is a secret; exports strip it when it is in a secret field.

### Discord

`action.discord` · Actions

**What it does.** Send a message to a Discord channel webhook.

**How it works.** Resolves the webhook URL, content, and optional bot name, then POSTs JSON to Discord. Each output item gains sent: true and channel: discord.

**In the code.** server/engine.ts case "action.discord" resolves fields with resolveText() and calls postJson() with { content, username? } and a 30 second timeout.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `webhookUrl` | Discord webhook URL | Channel settings → Integrations → Webhooks. The URL is saved in this workflow. Required. |
| `content` | Message | Expressions are resolved per item. |
| `username` | Bot name (optional) |  |

**Output.** main: each item plus sent: true and channel: "discord".

**Tips.**

- Server Settings then Integrations then Webhooks creates the URL.
- Mentions and markdown follow Discord message syntax.

## Integrations

### Google

#### Google Calendar

`app.google-calendar` · Integrations · Google

**What it does.** List calendars, find events, and create, update, or delete events in Google Calendar.

**How it works.** Pick an operation, then fill fields such as calendarId, time range, or event details. Bearer token auth uses the OAuth access token from your Google Cloud project; a saved HTTP connection can supply the Authorization header instead. Event list results come back as one item per event with _http.statusCode.

**In the code.** shared/integrations/google.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The executor resolves path or query values, sends JSON bodies for create/update, and returns event lists from resultKey "items". The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Google access token | OAuth 2.0 access token for a Google Cloud project with this API enabled. Tokens expire after about an hour; refresh them in your own OAuth app and pass the token with {{ $json.access_token }} or an environment variable. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `calendarId` | Calendar ID | Use "primary" for the main calendar or an email address for a shared calendar. |
| `timeMin` | Starts after | ISO 8601 date-time. Leave a space before it to avoid quoting issues. |
| `timeMax` | Ends before |  |
| `maxResults` | Max results |  |
| `search` | Search text |  |
| `summary` | Title | Required. |
| `description` | Description |  |
| `location` | Location |  |
| `start` | Start (ISO 8601) | Required. |
| `end` | End (ISO 8601) | Required. |
| `timeZone` | Time zone |  |
| `eventId` | Event ID | The id field from List events. Required. |
| `newTitle` | New title |  |
| `newDescription` | New description |  |
| `newLocation` | New location |  |
| `newStart` | New start (ISO 8601) |  |
| `newEnd` | New end (ISO 8601) |  |
| `newTimeZone` | New time zone |  |
| `calendars` | Calendars (JSON array) |  |

**Output.** main: one item per event or calendar, or the API response object with _http.statusCode.

**Tips.**

- OAuth tokens expire in about an hour; paste a fresh one when you get a 401.
- Enable the Google Calendar API in your Google Cloud project first.

#### Gmail

`app.gmail` · Integrations · Google

**What it does.** Send email and read messages through the Gmail API.

**How it works.** Send builds a MIME message and posts it to Gmail. To, Cc, and From reject line breaks and the subject is flattened to one line to block header injection. List messages returns message summaries and Get message reads one message; results use the Gmail API fields.

**In the code.** shared/integrations/google.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Send uses executeGmailSend() in server/integrations.ts, which builds base64url MIME content and calls integrationRequest() to the send endpoint. List and get use the standard executor with resultKey shaping. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Google access token | OAuth 2.0 access token for a Google Cloud project with this API enabled. Tokens expire after about an hour; refresh them in your own OAuth app and pass the token with {{ $json.access_token }} or an environment variable. Sending needs the gmail.send scope. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `to` | To | Required. |
| `cc` | Cc |  |
| `subject` | Subject |  |
| `body` | Message |  |
| `from` | From (optional) |  |
| `search` | Search query |  |
| `maxResults` | Max results |  |
| `messageId` | Message ID | Required. |

**Output.** main: sent message details, one item per message, or the message object with _http.statusCode.

**Tips.**

- Use the gmail.send scope for sending and gmail.readonly for reading.
- Tokens from the OAuth Playground last about an hour.

#### Google Sheets

`app.google-sheets` · Integrations · Google

**What it does.** Read, append, update, and clear rows in Google Sheets.

**How it works.** Give the spreadsheetId and A1 range. Read range returns rows; Append row adds values; Update range overwrites cells; Clear range removes values. Values are edited as JSON arrays in the node settings.

**In the code.** shared/integrations/google.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call the Sheets v4 endpoints under spreadsheets; request bodies send the values field and responses are shaped by the executor. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Google access token | OAuth 2.0 access token for a Google Cloud project with this API enabled. Tokens expire after about an hour; refresh them in your own OAuth app and pass the token with {{ $json.access_token }} or an environment variable. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `spreadsheetId` | Spreadsheet ID | Required. |
| `range` | Range | Required. |
| `values` | Row values (JSON array of arrays) |  |

**Output.** main: spreadsheet response fields such as values or updatedCells, with _http.statusCode.

**Tips.**

- Enable the Google Sheets API and use the spreadsheets scope.
- Share the sheet with the Google account that created the token.

#### Google Drive

`app.google-drive` · Integrations · Google

**What it does.** Find files, read file details, create folders, and delete files in Google Drive.

**How it works.** List files searches Drive with an optional query, page size, and order; Get file reads metadata; Create folder makes a new directory; Delete file sends a file to trash. File lists come back as one item per file.

**In the code.** shared/integrations/google.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. List uses resultKey "files" with emitArray; create and delete target the Drive v3 files endpoints. File ids resolve through path placeholders. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Google access token | OAuth 2.0 access token for a Google Cloud project with this API enabled. Tokens expire after about an hour; refresh them in your own OAuth app and pass the token with {{ $json.access_token }} or an environment variable. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `query` | Search query |  |
| `pageSize` | Max files |  |
| `orderBy` | Order by |  |
| `fileId` | File ID | Required. |
| `name` | Folder name | Required. |

**Output.** main: one item per file or the file/folder object with _http.statusCode.

**Tips.**

- Enable the Google Drive API.
- Use drive.file scope for files the app creates or opens.

#### Google Tasks

`app.google-tasks` · Integrations · Google

**What it does.** List, create, and complete tasks in Google Tasks.

**How it works.** List tasks reads items from a task list; Create task adds a task with title, notes, and due date; Complete task marks a task done. Task lists default to the primary list when taskListId is empty.

**In the code.** shared/integrations/google.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call the Tasks v1 API; list uses resultKey "items", create posts a JSON task, and complete patches the task status. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Google access token | OAuth 2.0 access token for a Google Cloud project with this API enabled. Tokens expire after about an hour; refresh them in your own OAuth app and pass the token with {{ $json.access_token }} or an environment variable. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `taskListId` | Task list ID |  |
| `showCompleted` | Show completed |  |
| `maxResults` | Max results |  |
| `title` | Title | Required. |
| `notes` | Notes |  |
| `due` | Due (RFC 3339) |  |
| `taskId` | Task ID | Required. |

**Output.** main: one item per task or the task object with _http.statusCode.

**Tips.**

- Enable the Google Tasks API.
- Use RFC 3339 due dates such as 2026-12-31T00:00:00Z.

#### Google Contacts

`app.google-contacts` · Integrations · Google

**What it does.** List and create people in Google Contacts.

**How it works.** List contacts reads connections from the People API; Create contact adds a person from first name, last name, email, and phone. List results come back as one item per contact.

**In the code.** shared/integrations/google.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call the People API people/me/connections and people endpoints; request bodies map the fields into names, emailAddresses, and phoneNumbers arrays. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Google access token | OAuth 2.0 access token for a Google Cloud project with this API enabled. Tokens expire after about an hour; refresh them in your own OAuth app and pass the token with {{ $json.access_token }} or an environment variable. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `pageSize` | Max contacts |  |
| `firstName` | First name | Required. |
| `lastName` | Last name |  |
| `email` | Email |  |
| `phone` | Phone |  |

**Output.** main: one item per contact or the created person with _http.statusCode.

**Tips.**

- Enable the People API.
- Use the contacts.readonly scope for listing or contacts scope for creating.

### Apple

#### iCloud Calendar

`app.icloud-calendar` · Integrations · Apple

**What it does.** Read, create, update, and delete events in iCloud Calendar over CalDAV with an Apple ID app-specific password.

**How it works.** Apple does not use an API key here: sign in with your Apple ID as username and an app-specific password from appleid.apple.com. The node discovers your calendars at caldav.icloud.com, then lists events with a CalDAV REPORT or sends PUT and DELETE requests with iCalendar data. Calendar names match the chosen calendarName. For safety, it only sends requests to `https://*.icloud.com` hosts, including discovered calendar URLs, redirects, and `eventUrl` values supplied to Update or Delete event. Any other host is rejected before your Apple ID password is sent.

**In the code.** shared/integrations/google.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. executeIntegration() hands this service to executeIcloudCalendar() in server/icloud-calendar.ts, which uses davRequest(), discoverCalendars(), ICS helpers (buildEventIcs, parseEventBlock), and basic auth. iCloud host checks and redirect refusals keep the app-specific password on iCloud hosts. Because iCloud does not allow browser cross-origin CalDAV requests, use the server edition. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `username` | Apple ID | Create an app-specific password at appleid.apple.com under Sign-in and Security. Your normal Apple ID password does not work here. Calendar access must be on. |
| `password` | App-specific password | Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `calendarName` | Calendar name | Display name shown in the Calendar app. Leave blank to use the first calendar. |
| `start` | Starts after |  |
| `end` | Ends before |  |
| `summary` | Title | Required. |
| `location` | Location |  |
| `description` | Description |  |
| `eventUrl` | Event URL | The href field from List events (full URL or path). Required. |
| `etag` | ETag (optional) | The etag field from List events. Prevents overwriting changes made elsewhere. |

**Output.** main: one item per event or the created/updated event with _http.statusCode.

**Tips.**

- Turn on two-factor auth for the Apple ID, then generate an app-specific password.
- The normal Apple ID password will not work.
- Only `https://*.icloud.com` URLs are accepted for discovery and for `eventUrl`; the node rejects other hosts to protect your password.
- Use the server edition for iCloud Calendar; browsers block direct CalDAV calls.

### Microsoft

#### Microsoft Outlook

`app.outlook` · Integrations · Microsoft

**What it does.** Read mail, send email, and manage calendar events with Microsoft Outlook.

**How it works.** Uses Microsoft Graph with a bearer access token from your Entra app registration. List messages reads the mailbox, Send mail posts a message, and the calendar operations read or create events. Message and event lists become one item per record.

**In the code.** shared/integrations/microsoft.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call Graph v1.0 endpoints under /me; list operations use resultKey "value" with emitArray and send requests post JSON bodies. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Microsoft Graph token | Microsoft Graph access token for a Microsoft account or Microsoft 365 tenant (scope Mail.ReadWrite, Mail.Send, Calendars.ReadWrite, or Teams). Tokens expire; refresh them in your own Entra app. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `search` | Search text |  |
| `top` | Max results |  |
| `to` | To | Required. |
| `subject` | Subject |  |
| `body` | Message |  |
| `start` | Starts after |  |
| `end` | Ends before |  |
| `timeZone` | Time zone |  |
| `description` | Description |  |

**Output.** main: one item per message or event, or the Graph response object with _http.statusCode.

**Tips.**

- Grant delegated permissions such as Mail.ReadWrite, Mail.Send, and Calendars.ReadWrite.
- Graph tokens expire in about an hour.

#### Microsoft Teams

`app.microsoft-teams` · Integrations · Microsoft

**What it does.** List teams and send a message to a Microsoft Teams channel.

**How it works.** List teams reads the teams you belong to. Send channel message posts a message to the given teamId and channelId using Microsoft Graph with your bearer token.

**In the code.** shared/integrations/microsoft.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. List uses resultKey "value" against /me/joinedTeams; send posts to /teams/{teamId}/channels/{channelId}/messages with a JSON body. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Microsoft Graph token | Microsoft Graph access token for a Microsoft account or Microsoft 365 tenant (scope Mail.ReadWrite, Mail.Send, Calendars.ReadWrite, or Teams). Tokens expire; refresh them in your own Entra app. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `teamId` | Team ID | Required. |
| `channelId` | Channel ID | Required. |
| `message` | Message | Required. |

**Output.** main: one item per team or the sent message object with _http.statusCode.

**Tips.**

- You need the team and channel IDs; use List teams first.
- Channel messages need the ChannelMessage.Send permission and access to the team.

### Business

#### Notion

`app.notion` · Integrations · Business

**What it does.** Search pages, query databases, create pages, read pages, and append text blocks in Notion.

**How it works.** Uses an internal integration secret with the Notion-Version header that the node adds. Share each target page or database with the integration in Notion, or the API returns not found. Query database filters become one item per page; search returns matching pages and databases.

**In the code.** shared/integrations/microsoft.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call Notion API v1 endpoints (search, databases/{id}/query, pages, blocks/{id}/children). The definition sets the Notion-Version header and JSON body templates; resultKey shapes page lists. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Notion integration token | Create an internal integration at notion.so/my-integrations, then share the target pages or databases with it. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `query` | Search text |  |
| `pageSize` | Max results |  |
| `databaseId` | Database ID | Required. |
| `filter` | Filter (optional JSON) |  |
| `properties` | Properties (JSON) |  |
| `pageId` | Page ID | Required. |
| `blockId` | Page ID | A page ID works here as well as a block ID. Required. |
| `text` | Text to append | Required. |

**Output.** main: one item per page, or the page or block object with _http.statusCode.

**Tips.**

- Create the integration at notion.so/my-integrations and copy the secret.
- In Notion open the page or database menu, choose Connections, and add your integration.

#### Airtable

`app.airtable` · Integrations · Business

**What it does.** List, create, update, and delete records in an Airtable base table.

**How it works.** Give baseId and tableId (or table name). List records supports filter formulas, view, and max records; create and update take JSON fields; delete removes a record. List results become one item per record with its fields.

**In the code.** shared/integrations/microsoft.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call https://api.airtable.com/v0/{baseId}/{tableId}; list uses resultKey "records", create/update send a fields object, and delete targets a record id. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Airtable personal access token | Create a personal access token at airtable.com/create/tokens with data.records scopes for your base. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `baseId` | Base ID | Required. |
| `tableId` | Table name or ID | Required. |
| `formula` | Filter formula |  |
| `maxRecords` | Max records |  |
| `view` | View name |  |
| `fields` | Fields (JSON) |  |
| `recordId` | Record ID | Required. |

**Output.** main: one item per record or the record object with _http.statusCode.

**Tips.**

- Create a personal access token with data.records:read and data.records:write scopes.
- Find record ids by listing records first.

#### Trello

`app.trello` · Integrations · Business

**What it does.** List boards and cards, create cards, move cards, and comment on cards in Trello.

**How it works.** Trello uses no Authorization header: the API key and token are passed as query parameters. List boards finds your boards, list cards reads a list, create adds a card, move changes idList, and comment posts a reply.

**In the code.** shared/integrations/microsoft.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth is none and shared apiKey and token fields are sent as query parameters by the executor (query mapping in shared/integrations/microsoft.ts). List cards uses resultKey shaping. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `apiKey` | API key | Get your API key at trello.com/power-ups/admin, then create a token on the same page. |
| `token` | Token | Trello member token paired with your API key. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `listId` | List ID | Required. |
| `name` | Card title | Required. |
| `description` | Description |  |
| `cardId` | Card ID | Required. |
| `comment` | Comment | Required. |

**Output.** main: one item per board or card, or the created/updated card object with _http.statusCode.

**Tips.**

- Get your API key and token from trello.com/app-key and the authorize link.
- Copy the listId from the board URL or a list request.

#### Asana

`app.asana` · Integrations · Business

**What it does.** List workspaces, projects, and tasks, and create or complete tasks in Asana.

**How it works.** Uses a personal access token as a bearer token. List workspaces and projects find IDs; list tasks reads tasks in a project; create task adds a task with name, notes, and due date; complete task marks it done.

**In the code.** shared/integrations/microsoft.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call Asana API 1.0 endpoints under workspaces, projects, and tasks; list operations read the data array through resultKey and create/update send JSON data objects. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Asana personal access token | Create a personal access token at app.asana.com/0/my-apps (Developer apps → Create new token). Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `workspaceId` | Workspace ID | Required. |
| `projectId` | Project ID | Required. |
| `limit` | Max results |  |
| `name` | Task name | Required. |
| `notes` | Notes |  |
| `dueOn` | Due date |  |
| `taskId` | Task ID | Required. |

**Output.** main: one item per workspace, project, or task, or the saved task with _http.statusCode.

**Tips.**

- Create a personal access token in the Asana developer console.
- List workspaces first to get the workspaceId and projectId.

#### ClickUp

`app.clickup` · Integrations · Business

**What it does.** List, create, and update tasks and add comments in ClickUp.

**How it works.** Uses a personal API token as a bearer token. List tasks reads a list; create task adds a task to listId; update task changes name, description, assignees, or status; add comment posts a comment on a task.

**In the code.** shared/integrations/microsoft.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call ClickUp API v2 endpoints under list and task; create and update send JSON bodies and comments post to the task comment endpoint. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | ClickUp personal token | Find your personal token in ClickUp: Settings → Apps → API Token. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `listId` | List ID | Required. |
| `page` | Page |  |
| `archived` | Archived |  |
| `name` | Task name | Required. |
| `description` | Description |  |
| `assignees` | Assignees (JSON array of user IDs) |  |
| `taskId` | Task ID | Required. |
| `status` | New status |  |
| `comment` | Comment | Required. |

**Output.** main: one item per task, or the created/updated task or comment with _http.statusCode.

**Tips.**

- Find your token in ClickUp Settings then Apps.
- Get listId from the list URL or a list request.

#### Stripe

`app.stripe` · Integrations · Business

**What it does.** List customers, charges, and invoices, and create customers or payment intents in Stripe.

**How it works.** Uses your Stripe secret or restricted key as a bearer token against api.stripe.com/v1. Amounts are in the smallest currency unit, for example cents for USD. Create operations send form-encoded bodies when the operation defines contentType form; lists become one item per record.

**In the code.** shared/integrations/dev.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call Stripe v1 endpoints such as /customers, /charges, /payment_intents, and /invoices; the executor encodes form bodies when operation.contentType is form and uses resultKey shaping for list responses. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Stripe secret key | Use a restricted API key from dashboard.stripe.com/apikeys when possible. Never put a live key in an exported workflow. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `email` | Email |  |
| `limit` | Max results |  |
| `name` | Name |  |
| `amount` | Amount (smallest currency unit) | For example 1000 = $10.00 in USD. |
| `currency` | Currency |  |
| `description` | Description |  |

**Output.** main: one item per customer, charge, or invoice, or the created object with _http.statusCode.

**Tips.**

- Start with test-mode keys (sk_test_ or rk_test_).
- Use a restricted key with only the permissions the workflow needs.

#### Shopify

`app.shopify` · Integrations · Business

**What it does.** Read orders, list products, and create products in a Shopify store through the Admin API.

**How it works.** Uses header auth with a custom app Admin API access token. Set baseUrl to your store Admin API URL (the default shows the api version) and pass optional status, limit, orderId, or product fields. Product lists become one item per product.

**In the code.** shared/integrations/dev.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth kind is header and baseUrlField baseUrl sets your store host. Operations call Admin API endpoints under orders.json and products.json; JSON bodies create products and resultKey shapes product lists. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `baseUrl` | Admin API base URL | For example https://acme.myshopify.com/admin/api/2025-01. Leave blank to use the placeholder (requests fail until it matches your store). |
| `token` | Admin API access token | Create a custom app in Shopify admin → Settings → Apps and sales channels → Develop apps, then install it and copy the Admin API access token. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `status` | Status |  |
| `limit` | Max results |  |
| `orderId` | Order ID | Required. |
| `title` | Title | Required. |
| `description` | Description (HTML) |  |
| `vendor` | Vendor |  |
| `productType` | Product type |  |

**Output.** main: one item per order or product, or the created product with _http.statusCode.

**Tips.**

- Create a custom app in Shopify Admin and copy the Admin API access token.
- Update the API version in baseUrl when Shopify retires an old version.

#### HubSpot

`app.hubspot` · Integrations · Business

**What it does.** List, create, and update contacts and create deals in HubSpot CRM.

**How it works.** Uses a private app access token as a bearer token against api.hubapi.com. List contacts reads records; create contact adds email, names, and phone; update contact changes fields by contactId; create deal adds a deal with name, amount, stage, and close date.

**In the code.** shared/integrations/dev.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call HubSpot CRM v3 objects endpoints under /crm/v3/objects/contacts and /deals; list results come from resultKey shaping and write operations send a properties JSON object. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | HubSpot private app token | Create a private app in HubSpot: Settings → Integrations → Private apps, with crm.objects.contacts and deals scopes. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `limit` | Max results |  |
| `email` | Email | Required. |
| `firstName` | First name |  |
| `lastName` | Last name |  |
| `phone` | Phone |  |
| `contactId` | Contact ID | Required. |
| `dealName` | Deal name | Required. |
| `amount` | Amount |  |
| `stage` | Stage ID |  |
| `closeDate` | Close date |  |

**Output.** main: one item per contact, or the created or updated contact or deal with _http.statusCode.

**Tips.**

- Create a private app in HubSpot with crm.objects.contacts and crm.objects.deals scopes.
- Get contactId from a list request.

#### Salesforce

`app.salesforce` · Integrations · Business

**What it does.** Run SOQL queries and read, create, or update records in Salesforce.

**How it works.** Set instanceUrl to your Salesforce site URL and paste an OAuth access token. Query runs SOQL and returns records as items; get record reads one record; create and update accept a sobject name, recordId, and a JSON fields object. Tokens expire, so refresh the token when calls return 401.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The executor resolves instanceUrl through baseUrlField and calls REST endpoints under /services/data; query shapes the records array and create/update send JSON fields. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `instanceUrl` | Instance URL | Your Salesforce My Domain URL, for example https://acme.my.salesforce.com. Leave blank to use the placeholder (requests fail until it matches your org). |
| `token` | Salesforce access token | Get an access token from a connected app (OAuth 2.0) and pass it here. Tokens expire; refresh them in your OAuth flow. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `soql` | SOQL query | Required. |
| `sobject` | Object | API name, for example Lead, Account, Contact, or Opportunity. |
| `recordId` | Record ID | Required. |
| `fields` | Fields (JSON) |  |

**Output.** main: one item per record, or the record object with _http.statusCode.

**Tips.**

- Use a connected app or an OAuth flow to get the access token and instance URL.
- Grant only the scopes and object permissions the workflow needs.

#### Zendesk

`app.zendesk` · Integrations · Business

**What it does.** List, create, and update support tickets in Zendesk.

**How it works.** Uses basic auth with your agent email as username, an API token as password, and the subdomain for your Zendesk host. List tickets supports status filters; create and update tickets take subject, comment, and priority, with ticketId for updates.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth kind is basic and baseUrlFields maps subdomain into the host. Operations call Support API v2 endpoints under /api/v2/tickets; list results shape the tickets array. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `username` | Agent email | Use a Zendesk agent email and an API token from Admin Center → Apps and integrations → APIs → Zendesk API. Enable token access there first. |
| `password` | API token | Stored in the workflow config; exports strip secrets. |
| `subdomain` | Subdomain | The part before .zendesk.com in your Zendesk address. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `status` | Status |  |
| `subject` | Subject | Required. |
| `comment` | First comment | Required. |
| `priority` | Priority |  |
| `ticketId` | Ticket ID | Required. |

**Output.** main: one item per ticket, or the created or updated ticket with _http.statusCode.

**Tips.**

- Create an API token in the Zendesk Admin Center and keep token access enabled.
- Use the subdomain only, for example acme for acme.zendesk.com.

#### Dropbox

`app.dropbox` · Integrations · Business

**What it does.** List folders, create folders, and read file metadata in Dropbox.

**How it works.** Uses a Dropbox access token as a bearer token. List folder reads entries in a folder path, create folder adds a new folder, and get metadata reads info about a file or folder. Folder paths use Dropbox path format such as /Work. Folder lists become one item per entry.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call Dropbox API v2 endpoints such as files/list_folder, files/create_folder_v2, and files/get_metadata with JSON request bodies; results are shaped by resultKey. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Dropbox access token | Generate an access token in the Dropbox App Console for an app with the files.metadata.read / write scopes. Tokens expire unless you use refresh tokens. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `path` | Folder path |  |
| `recursive` | Include subfolders |  |

**Output.** main: one item per folder entry, or the folder or metadata object with _http.statusCode.

**Tips.**

- Generate an access token in the Dropbox App Console with files.metadata.read and files.content.write scopes.
- Short-lived tokens expire; generate a new one when calls fail with 401.

#### Zoom

`app.zoom` · Integrations · Business

**What it does.** List, create, read, and delete Zoom meetings.

**How it works.** Uses a Zoom access token as a bearer token against api.zoom.us/v2. List meetings reads meetings for the user; create meeting takes topic, start time, duration, timezone, and agenda; get and delete use meetingId.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call Zoom API v2 endpoints under /users/me/meetings and /meetings/{meetingId}; lists shape the meetings array and create sends a JSON body. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Zoom access token | Create a server-to-server OAuth app in the Zoom App Marketplace and request an access token for your account. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `type` | Type |  |
| `pageSize` | Max results |  |
| `topic` | Topic | Required. |
| `startTime` | Start time (ISO 8601) | Required. |
| `duration` | Duration (minutes) |  |
| `timezone` | Time zone |  |
| `agenda` | Agenda |  |
| `meetingId` | Meeting ID | Required. |

**Output.** main: one item per meeting, or the meeting object with _http.statusCode.

**Tips.**

- Create a Server-to-Server OAuth or general app in the Zoom App Marketplace to get tokens.
- Access tokens expire quickly; paste a fresh token for each run.

#### Calendly

`app.calendly` · Integrations · Business

**What it does.** Read your Calendly profile, scheduled events, and event invitees.

**How it works.** Uses a Calendly personal access token as a bearer token. Get current user returns your user and organization URIs; list events filters by user, status, and time range; list invitees reads the people on one event using eventUuid.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call Calendly API v2 endpoints under /users/me, /scheduled_events, and /scheduled_events/{uuid}/invitees; list results shape the collection array. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Calendly personal access token | Create a personal access token in Calendly: Integrations → API and webhooks → Personal access tokens. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `organization` | Organization URI | Starts with https://api.calendly.com/organizations/… |
| `user` | User URI | Starts with https://api.calendly.com/users/… |
| `status` | Status |  |
| `minStartTime` | Starts after |  |
| `maxStartTime` | Starts before |  |
| `count` | Max results |  |
| `eventUuid` | Event UUID | Required. |

**Output.** main: your user object or one item per scheduled event or invitee with _http.statusCode.

**Tips.**

- Create a personal access token under Integrations, API and webhooks.
- Copy the event UUID from a scheduled events list request.

### Developer tools

#### GitHub

`app.github` · Integrations · Developer tools

**What it does.** Read a repository, list issues and pull requests, create issues, and comment on issues on GitHub.

**How it works.** Uses a personal access token as a bearer token against api.github.com. Give owner and repo names. List operations accept state, labels, and perPage; create issue and comment post JSON. Issue and pull request lists become one item per record.

**In the code.** shared/integrations/dev.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call GitHub REST endpoints under /repos/{owner}/{repo}; list issues and pull requests use resultKey shaping, and writes send JSON bodies. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | GitHub token | Create a personal access token (classic or fine-grained) with repo or issues permission. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `owner` | Owner | Required. |
| `repo` | Repository | Required. |
| `state` | State |  |
| `labels` | Labels |  |
| `perPage` | Max results |  |
| `title` | Title | Required. |
| `body` | Description |  |
| `issueNumber` | Issue number | Required. |
| `comment` | Comment | Required. |

**Output.** main: one item per issue or pull request, or the repository, issue, or comment object with _http.statusCode.

**Tips.**

- Use a fine-grained token limited to the repos you need.
- For private repos grant contents or issues read and write access.

#### GitLab

`app.gitlab` · Integrations · Developer tools

**What it does.** List projects and issues, create issues, and list merge requests on GitLab.

**How it works.** GitLab uses a header token instead of a bearer header. Search lists projects you are a member of, project issues and merge requests read a project, and create issue posts a title and description.

**In the code.** shared/integrations/dev.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth kind is header, so the executor adds your token in GitLab's PRIVATE-TOKEN header. Operations call https://gitlab.com/api/v4 endpoints and list results shape one item per record. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | GitLab access token | Create a personal access token at gitlab.com/-/user_settings/personal_access_tokens with api scope. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `search` | Search text |  |
| `membership` | Only my projects |  |
| `perPage` | Max results |  |
| `projectId` | Project ID or path | Required. |
| `state` | State |  |
| `title` | Title | Required. |
| `description` | Description |  |

**Output.** main: one item per project, issue, or merge request, or the created issue with _http.statusCode.

**Tips.**

- Create a personal access token with the api or read_api scope.
- Use the numeric project id from the project page.

#### Linear

`app.linear` · Integrations · Developer tools

**What it does.** List recent issues and create issues in Linear.

**How it works.** Uses a Linear API key as a bearer token against the GraphQL endpoint at api.linear.app/graphql. The node builds GraphQL queries and mutations, passes first, teamId, title, and description, and returns issue nodes as items.

**In the code.** shared/integrations/dev.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations send GraphQL request bodies to /graphql; response resultKey extracts the issue list or created issue from the data object. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Linear API key | Create an API key in Linear: Settings → Account → Security & access → Personal API keys. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `first` | Max issues |  |
| `teamId` | Team ID | Required. |
| `title` | Title | Required. |
| `description` | Description |  |

**Output.** main: one item per issue, or the created issue object with _http.statusCode.

**Tips.**

- Create a personal API key under Settings, Security and Access.
- Get teamId from a team URL or the team settings.

#### Jira

`app.jira` · Integrations · Developer tools

**What it does.** Search issues with JQL, create issues, and add comments in Jira.

**How it works.** Uses basic auth with your Atlassian account email as username and an API token as password, plus a siteUrl such as https://your-domain.atlassian.net. Search issues runs JQL, create issue needs projectKey and issueType, and add comment posts a comment on issueKey.

**In the code.** shared/integrations/dev.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth kind is basic and baseUrlField siteUrl sets the tenant host. Operations call Jira REST API endpoints under /rest/api; search shapes the issues array into items. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `siteUrl` | Site URL | Your Jira Cloud address, for example https://acme.atlassian.net. Leave blank to use the field placeholder (requests fail until it matches your site). |
| `username` | Atlassian account email | Create an API token at id.atlassian.com/manage-profile/security/api-tokens. |
| `password` | API token | Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `jql` | JQL query | Change PROJ to your project key. |
| `maxResults` | Max results |  |
| `projectKey` | Project key | Required. |
| `issueType` | Issue type |  |
| `summary` | Summary | Required. |
| `description` | Description |  |
| `issueKey` | Issue key | Required. |
| `comment` | Comment | Required. |

**Output.** main: one item per issue, or the created issue or comment with _http.statusCode.

**Tips.**

- Create an API token at id.atlassian.com under Security, API tokens.
- Check the project key and issue type names in your Jira site.

### Communication

#### Telegram

`app.telegram` · Integrations · Communication

**What it does.** Send messages and photos, and read updates, through a Telegram bot.

**How it works.** Uses a bot token from BotFather in the API URL and no auth header. Send message posts text to a chatId with optional parse mode; send photo posts a photo URL and caption; get updates reads recent updates so you can find a chat id.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition keeps auth none and its baseUrl is https://api.telegram.org/bot{token}, so baseUrlFields fills the bot token into the URL. Operations call the Bot API methods sendMessage, sendPhoto, and getUpdates. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Bot token | Create a bot with @BotFather in Telegram and paste the token it gives you. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `chatId` | Chat ID | Your numeric user ID or a channel name such as @mychannel. Required. |
| `text` | Message | Required. |
| `parseMode` | Format |  |
| `photoUrl` | Photo URL | Required. |
| `caption` | Caption |  |
| `limit` | Max updates |  |

**Output.** main: one item per update or the sent message result with _http.statusCode.

**Tips.**

- Create a bot with BotFather and copy the token it gives you.
- Send your bot a message, then run Get recent updates to find chatId.

#### Twilio

`app.twilio` · Integrations · Communication

**What it does.** Send SMS messages and list recent messages with Twilio.

**How it works.** Uses basic auth with your Account SID as username and Auth Token as password. Send SMS takes a from number and to number plus message text; list messages returns recent messages, one item per message.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth kind is basic. Operations call the Twilio API 2010-04-01 endpoints under Accounts; send uses a form body and list results shape the messages array. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `username` | Account SID | Find the Account SID and Auth token on the Twilio console dashboard. |
| `password` | Auth token | Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `to` | To number | Required. |
| `from` | From number | Required. |
| `message` | Message | Required. |
| `pageSize` | Max results |  |

**Output.** main: one item per message, or the sent message object with _http.statusCode.

**Tips.**

- Verify the from number or sender in the Twilio console first.
- Trial accounts can only text verified numbers.

#### WhatsApp Business

`app.whatsapp` · Integrations · Communication

**What it does.** Send WhatsApp messages through the Meta WhatsApp Cloud API.

**How it works.** Uses a Meta access token as a bearer token plus your phoneNumberId. Send message posts text to the recipient to number. Business rules apply: replies within the 24-hour customer service window work with free-form text; outside it you need an approved template.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. Operations call https://graph.facebook.com/v21.0/{phoneNumberId}/messages with a JSON body that contains messaging_product, to, type, and text. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | WhatsApp Cloud API token | Use a temporary or system user access token from your Meta app with the whatsapp_business_messaging permission. Stored in the workflow config; exports strip secrets. |
| `phoneNumberId` | Phone number ID | The numeric ID of your WhatsApp Business phone number in the Meta app dashboard. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `to` | To number | Required. |
| `message` | Message | Required. |

**Output.** main: the message API response with _http.statusCode, including the message id.

**Tips.**

- Create a Meta app, add the WhatsApp product, and copy the phone number ID and token.
- Start with Meta test numbers before connecting a real business number.

### Search

#### Tavily Web Search

`app.tavily` · Integrations · Search

**What it does.** Search the web and get short results that AI steps can read.

**How it works.** Sends a POST to api.tavily.com/search with your API key as a bearer token. Search query, max results, search depth, and include answer become the JSON body. Each result in the results array becomes one item with title, url, content, and score, so you can pass it to AI Summarizer or AI Agent.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition uses bearer auth and one operation, Search the web, with a JSON body template from leaf() fields and resultKey results. Each result in the results array becomes one item. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `token` | Tavily API key | Create a free API key at tavily.com. The free plan includes 1,000 searches a month. Stored in the workflow config; exports strip secrets. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `query` | Search query | What to search for. Use {{ $json.field }} to search for a value from the item. Required. |
| `maxResults` | Max results | Use 1 to 20. |
| `searchDepth` | Search depth | Basic is faster and cheaper. Advanced reads more pages. |
| `includeAnswer` | Include a short AI answer | Adds an answer field to each result when the plan allows it. |

**Output.** main: one item per search result with _http.statusCode.

**Tips.**

- Create a free API key at tavily.com; the free plan includes 1,000 searches a month.
- Use a query like "{{ $json.topic }} news" to feed fresh facts to an AI step.
- Some plans allow include answer; turn it off if the API returns a plan error.

### No key needed

#### Open-Meteo Weather

`app.open-meteo` · Integrations · No key needed

**What it does.** Get current weather and hourly forecasts from Open-Meteo. No API key needed.

**How it works.** Pass latitude and longitude plus a forecast day count. Current weather returns temperature, wind, and conditions; hourly forecast returns hourly values. No auth or saved connection is required.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth kind is none and operations call https://api.open-meteo.com/v1/forecast with query parameters built from the latitude, longitude, and forecastDays fields. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `latitude` | Latitude |  |
| `longitude` | Longitude |  |
| `forecastDays` | Days |  |

**Output.** main: the weather response object with _http.statusCode.

**Tips.**

- Find coordinates from any map service or city page.
- Open-Meteo allows public non-commercial use; check its terms for heavy use.

#### Hacker News

`app.hackernews` · Integrations · No key needed

**What it does.** Read Hacker News top stories and item details from the free Firebase API. No API key needed.

**How it works.** Top story IDs returns a list of numeric IDs, cut to your limit. Get story or comment reads one item by itemId and returns its title, score, URL, and other fields. No auth is required.

**In the code.** shared/integrations/other.ts defines this service (base URL, auth, operations, fields). shared/integrations/index.ts builds the app.* catalog node from that definition. server/engine.ts default branch calls executeIntegration() in server/integrations.ts, which resolves expressions, applies auth from node settings or a saved connection (credentialHeaders), sends the request with integrationRequest() and shapes results with resultKey or emitArray. The definition auth kind is none. Operations call https://hacker-news.firebaseio.com/v0/topstories.json and /item/{itemId}.json; top stories can emit one item per ID. The browser edition runs the same executor from src/lib/browser/backend.ts, so requests go directly from the browser and the service must allow CORS.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `operation` | Operation | Pick what this step does. The settings below change with the operation. |
| `credentialId` | Saved connection (optional) | Server edition: use headers from a saved HTTP header connection instead of the token field above. |
| `limit` | Number of IDs |  |
| `itemId` | Item ID | Required. |

**Output.** main: one item per story ID, or the story or comment object with _http.statusCode.

**Tips.**

- Use Top story IDs with limit 3, then Get story or comment with {{ $json.value }} in a Code note or HTTP step.
- The API is public and free.

## Custom API

### Custom API node

`custom` · Custom API

**What it does.** Turn any HTTP API into a reusable node with your own fields, auth, and result shaping.

**How it works.** Build a definition on the Custom API page: method, URL, optional JSON headers, query, and body templates, auth, result key, and custom fields. Values in node settings fill {fieldKey} placeholders: URL values are URL-encoded, exact JSON string placeholders keep their type, and embedded placeholders become text. Expressions like {{ $json.name }} also work and resolve first. Auth options add token, username, or password fields to the node settings; secret-named fields, sensitive header/query rows, sensitive URL values, and detectable literal secrets in `customDef` templates are scrubbed from exports. Free-text template values and notes are exported as written, so keep literal secrets out of definitions, URLs, and bodies. A copy of the definition is embedded in each workflow node as customDef, so downloads, versions, and imports keep working even if the saved definition is renamed or deleted.

Custom API requests follow the same outbound guard as HTTP Request: http/https only, metadata/link-local always blocked, private and loopback targets blocked unless `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1`, server DNS and redirect re-checks (max 5), timeout covering the response body, and a 10 MB response cap. URL usernames, passwords, and query values are removed from error text.

**In the code.** shared/custom-nodes.ts validates definitions (normalizeCustomNodeInput) and builds the catalog node (customNodeTypeDef) with type custom.<id>. server/engine.ts default branch routes custom.* nodes to executeCustomNode() in server/custom-nodes.ts, which resolves fieldValues(), applies auth in applyAuth(), replaces {placeholders} with replaceUrlPlaceholders() and replaceTreePlaceholders(), sends requests via customRequest() through the outbound helper with a 30 second timeout, and shapes outputs with getDotted(resultKey). src/pages/CustomApi.tsx edits definitions and src/lib/browser/backend.ts stores them locally in the browser edition.

**Settings.**

| Key | Label | Notes |
| --- | --- | --- |
| `name` | Name | Required. |
| `id` | Node ID | Slug used in the node type custom.<id>. Required. |
| `description` | Description |  |
| `method` | Method | GET, POST, PUT, PATCH, or DELETE. |
| `url` | API URL | Supports {fieldKey} placeholders and {{ expressions }}. Required. |
| `auth` | Auth type | none, bearer token, API key header, or basic auth. |
| `authHeader` | Auth header name | Used when auth is header; defaults to X-API-Key. |
| `token` | API token | Added to node settings for bearer or header auth; stripped from exports. |
| `username` | Username | Added to node settings for basic auth. |
| `password` | Password | Added to node settings for basic auth; stripped from exports. |
| `headers` | Headers JSON |  |
| `query` | Query JSON |  |
| `body` | Body |  |
| `contentType` | Body type | json, form, or none. |
| `resultKey` | Result key | Dotted path in the JSON response; arrays become one item per entry. |
| `fields` | Fields | Custom settings fields shown in the inspector. |

**Output.** main: one item per record for array results, or the response object with _http.statusCode.

**Tips.**

- Keep API keys and passwords in node settings, not in the URL or body template. Exports scrub common secret names and rows, but free-text templates are exported as written.
- Use {itemId} in the URL for values from node settings and {{ $json.id }} for values from earlier steps.
- Test a new node in a small workflow before adding it to a large one.
- For local or LAN APIs, set `TERRESSAMATION_ALLOW_PRIVATE_NETWORK=1` on the server; cloud metadata addresses stay blocked.
