# Making the priority nodes work in Terressamation

Research notes, January 2027. This is the implementation plan used for the
node expansion.

## Existing shape

Terressamation already has the same three parts as n8n:

- **Descriptions:** `shared/catalog.ts` exports `CORE_NODES` entries with
  fields, defaults, aliases, and output hints. The palette, Inspector, and
  docs are generated from this data.
- **Logic:** each node type has a `shared/<feature>.ts` helper with small,
  dependency-free functions. The helpers are tested directly.
- **Execution:** `server/engine.ts` `executeNode()` resolves expressions per
  item, calls the helper, and writes the result into the item.

This means a new node is safe to add when the helper is pure and complete.
The engine case is then a thin adapter.

## What was added in this round

All of these nodes run in both editions because their logic is shared
JavaScript with no Node-only modules:

| Node type | Shared helper | What it does |
| --- | --- | --- |
| `core.base64` | `shared/encoding.ts` | Encode or decode text or JSON as Base64 or URL-safe Base64 |
| `core.jwt` | `shared/jwt.ts` | Sign and verify HS256 JWT tokens, with expiry check |
| `core.url` | `shared/url-tools.ts` | Parse a URL or build a URL with query parameters |
| `core.text` | `shared/text-tools.ts` | Upper, lower, trim, replace, split, join, find, count |
| `core.regex` | `shared/regex-tools.ts` | Match, test, extract groups, or replace with a safe pattern cap |
| `core.number` | `shared/number-tools.ts` | Sum, average, min, max, round, format a field or list |
| `core.list` | `shared/list-tools.ts` | Pick, chunk, reverse, flatten, unique, join lists |
| `core.htmlTable` | `shared/html-table.ts` | Extract rows from an HTML table into items |
| `core.textTable` | `shared/text-table.ts` | Convert delimited text to items or items to text |
| `core.file` | `shared/file-tools.ts` + server fs | Read or write a file on the server edition |
| `core.gzip` | `shared/compress.ts` | Compress or decompress text with gzip through the browser `CompressionStream` API |
| `core.rss` | `shared/feed.ts` | Parse RSS 2.0 and Atom feeds into items |

## Boundaries that keep nodes honest

- **Server-only file node.** File read and write need Node's `fs`. The node
  is marked server-only in its help text, and the browser edition returns a
  clear error instead of pretending to work. It reads and writes only inside
  `TERRESSAMATION_DATA_DIR/files` and rejects path traversal.
- **Compression through standard APIs.** gzip uses the browser and Node
  `CompressionStream` and `DecompressionStream` globals. Where those are not
  available, the node returns a clear error; it does not fake success.
- **Network nodes keep the outbound guard.** RSS can be configured with a URL
  and a fetch option. When it fetches, it uses the same outbound guard as HTTP
  Request. It can also parse text passed in by a previous node, which works
  offline.
- **No eval for user patterns.** Regex uses `RegExp` with a 500-character
  pattern cap and a simple input cap. It does not run JavaScript.
- **Base64 and URL encoding are byte-safe only for UTF-8 text.** Binary file
  handling stays out of scope until binary data exists.

## Why not add 100 app nodes now

App nodes need real API contracts, auth type, pagination rules, and live
testing. A thin wrapper with no tests would be a half-working node. The
priority list instead fills the gaps that block common projects today:

1. Utilities that every project needs (encoding, text, lists, numbers, URL,
   regex, tables, feeds).
2. Server file access for local automation on a self-hosted instance.
3. Clear docs for each node.

## How to add the next node

1. Write a pure helper in `shared/<name>.ts` and a test file.
2. Add an entry to `CORE_NODES` in `shared/catalog.ts`.
3. Add a `case` in `server/engine.ts` that calls the helper per item.
4. Add a reference entry in `shared/node-docs.ts` and `docs/NODES.md`.
5. Map the n8n equivalent in `src/lib/n8n.ts` if one exists.
6. Run `npm run typecheck` and the focused test file.
