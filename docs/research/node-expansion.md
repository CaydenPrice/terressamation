# Node expansion: implementation notes

## Scope

This expansion adds working utility nodes. Every node has:

- a shared helper with no external dependency,
- an engine case used by both browser and server editions,
- a catalog entry shown in the palette and Inspector,
- a node reference entry,
- tests.

## New node types

| Type | Helper | Notes |
| --- | --- | --- |
| `core.base64` | `shared/encoding.ts` | Text or JSON, standard or URL-safe Base64 |
| `core.jwt` | `shared/jwt.ts` | HS256 sign and verify with expiry |
| `core.url` | `shared/url-tools.ts` | Parse URL parts or build a URL with query |
| `core.text` | `shared/text-tools.ts` | Case, trim, replace, split, join, find, count, length, wrap |
| `core.regex` | `shared/regex-tools.ts` | Test, match, extract all, replace |
| `core.number` | `shared/number-tools.ts` | Sum, average, min, max, count, round, format |
| `core.list` | `shared/list-tools.ts` | First, last, pick, slice, chunk, reverse, flatten, unique, sort, join |
| `core.htmlTable` | `shared/html-table.ts` | Extract rows from the first HTML table into items |
| `core.textTable` | `shared/text-table.ts` | Delimited text to items; items to CSV text |
| `core.file` | `shared/file-tools.ts`, `server/file-node.ts` | Server edition read, write, list under `<dataDir>/files`; browser edition returns a clear error |
| `core.gzip` | `shared/compress.ts` | gzip to Base64 and Base64 to text with Compression Streams |
| `core.rss` | `shared/feed.ts` | Parse RSS 2.0 and Atom text |

## Not added

- Live network fetching inside the RSS node. Use HTTP Request with the outbound guard first, then pass the response body text to RSS. This keeps one network path and one security review.
- Email (SMTP). SMTP needs a connection and socket code; it is a separate project.
- Database and file binary nodes. They need storage and binary data models that do not exist yet.

## Installed skills

No skills were installed for this round. The nodes use only the project's
existing TypeScript code and standard Web APIs.
