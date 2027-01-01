# Most useful nodes for projects

Research notes, January 2027. This list ranks nodes by how often real
automation projects need them. It focuses on nodes Terressamation can run
fully in both editions or with a small, clear server-only boundary.

## Tier 1: must-have in almost every project

| Node | Why it matters | Terressamation status |
| --- | --- | --- |
| HTTP Request | Calls any REST API; covers the long tail | Shipped |
| Webhook trigger | Starts a workflow from another app | Shipped |
| Schedule trigger | Daily, hourly, and cron jobs | Shipped |
| IF / Filter / Switch | Branching on data | Shipped |
| Set / Edit Fields | Reshape data for the next step | Shipped |
| Merge | Join two branches | Shipped |
| Split Out / Aggregate | Turn lists into items and back | Shipped |
| Code | Custom JavaScript logic | Shipped (unsandboxed) |
| Wait | Pause between steps | Shipped (short) |
| Email (SMTP) | Send alerts, reports, and receipts | **New** |
| RSS / Atom feed | React to news, blogs, and status feeds | **New** |
| JSON / XML / HTML / CSV | Parse and build common formats | Shipped |
| Date & Time | Format and shift dates | Shipped |
| Crypto | Hash, HMAC, UUID | Shipped |

## Tier 2: high value for common projects

| Node | Typical project | Terressamation status |
| --- | --- | --- |
| Base64 | Encode or decode tokens, files, and API payloads | **New** |
| JWT | Sign or verify JSON Web Tokens | **New** |
| URL and query string | Build or read API links | **New** |
| Text and regex | Clean, find, replace, and format text | **New** |
| Number | Sum, average, round, min/max lists | **New** |
| List | Pick, chunk, reverse, flatten lists | **New** |
| Hash / checksum | File or payload checksums | **New** (see Crypto) |
| Compression | Zip or gzip data before sending | **New** |
| File | Read or write local files | **New** (server) |
| HTML Table | Turn HTML tables into items | **New** |
| Text file | Read, parse, or convert delimited text | **New** |
| Stop and Error | Stop a run with a clear message | Shipped |
| Respond to Webhook | Send a custom reply | Shipped |
| Sub-workflow | Reuse another workflow | Shipped |
| GraphQL Request | Call GraphQL APIs | Shipped |
| Markdown | Convert Markdown and HTML | Shipped |
| Slack / Discord | Post messages to chat | Shipped |
| Forms and Chat | Collect input without a separate tool | Shipped |

## Tier 3: useful for AI-heavy and team projects

| Node | Typical project | Terressamation status |
| --- | --- | --- |
| AI Agent | Draft, classify, summarize, extract, translate | Shipped |
| Provider model discovery | Pick a local or hosted model | Shipped |
| Vector store and embeddings | Search documents | Planned |
| Google / Microsoft / Dev app nodes | CRUD in popular SaaS apps | Shipped (operation tables) |
| Error workflow | Alert when a run fails | Shipped |
| Pin data and test cases | Repeatable tests before live runs | Shipped |
| Audit log and webhook log | Debug and review activity | Shipped |

## Tier 4: nice to have later

- Database nodes (Postgres, SQLite, MySQL).
- Email receive (IMAP) and mailbox nodes.
- Google Calendar, Sheets, Drive, and Gmail triggers.
- GitHub, Notion, Airtable, and Telegram nodes with full operation tables.
- Binary data with object storage.
- Code runners in a separate sandboxed process.
- MCP client and server nodes.
- AI memory, tools, and output parsers.

## Selection rule

A node ships only when:

1. It has a catalog entry with fields and defaults.
2. It runs in the shared engine for both browser and server editions when it
   does not need Node-only APIs.
3. It has tests with normal input, empty input, and invalid input.
4. It has a node reference entry in `shared/node-docs.ts` and `docs/NODES.md`.
5. It never bypasses the outbound URL guard for network calls.
