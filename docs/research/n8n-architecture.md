# How n8n hosts 400+ nodes

Research notes, January 2027. Sources: n8n public repository and package
structure, n8n documentation, and the node package conventions used by
community nodes. This is a design study only. Terressamation does not include
n8n code.

## The short answer

n8n does not ship one hand-written file per integration in its core package.
It uses four layers:

1. **One generic node class per node definition.** Most nodes extend
   `VersionedNodeType`, `INodeType`, or `ExecuteSingleNode`. Each node folder
   contains a description (`*.node.ts`) plus one execute file. The execute file
   usually calls a shared `execute()` helper or a generated operation map.
2. **Declarative routing for CRUD APIs.** `NodeOperationError`, `routing`, and
   `resource` + `operation` fields let one node describe 20 to 80 operations
   with a small table. The HTTP call, auth, pagination, and error mapping are
   shared code.
3. **A central node registry.** `packages/nodes-base/nodes` contains folders
   grouped by area (Action, Trigger, Core, etc.). A generated `package.json`
   `n8n` section and the loader scan compiled `.node.js` files. The editor gets
   node descriptions from `GET /types/nodes.json`. The list is data, not
   hand-maintained UI code.
4. **Credentials as a separate type.** `credentials/*.credentials.ts` declares
   fields, auth injection, and test logic. Nodes refer to a credential by name.
   The same credential serves many nodes (for example Google OAuth2 is shared
   by Gmail, Drive, Calendar, and Sheets).

## Why the count reaches 400+

- One integration folder can contain many nodes (for example Google has 15+
  nodes; Microsoft has 10+; each app has its own node).
- A single "HTTP Request" style node covers long-tail APIs without adding a
  named node.
- Triggers are separate nodes, so each app often contributes a regular node and
  a trigger node.
- Community nodes are installed packages. They are loaded by the same registry
  when the package exports a `nodes` entry.
- n8n counts each packaged node type, including AI sub-nodes (language models,
  memory, vector stores, tools, output parsers). These are small classes that
  share the same LLM or embedding implementation.

## How one node is described

A node description is plain data: name, display name, group, version, inputs,
outputs, properties (fields), credentials, and defaults. The editor renders the
form from that data. The node class only implements `execute()`.

This is the main reason the catalog can grow quickly: adding a node means
adding a description and a small execute function, not a new screen.

## How the count is split

| Area | Approximate share | What it covers |
| --- | --- | --- |
| App actions | Most of the 400+ | CRUD calls to SaaS APIs: create, read, update, delete, list, search |
| App triggers | Large | Webhooks and polling triggers per app |
| Core and data | Small | HTTP, Code, Set, IF, Merge, Wait, dates, files, crypto |
| AI sub-nodes | Growing | Chat models, embeddings, memory, tools, vector stores |
| Utility nodes | Small | XML, HTML, Markdown, CSV, compression, conversion |

## What this means for Terressamation

Terressamation already follows the same shape in a smaller form:

- `shared/catalog.ts` holds node descriptions as data.
- `shared/integrations/*` holds app definitions with operation tables.
- `server/engine.ts` has one `executeNode()` switch for core nodes.
- `src/lib/n8n.ts` maps n8n node types to Terressamation types.

To add many working nodes without half-built code, the useful path is:

1. **Core utility nodes with complete behavior.** Small, deterministic nodes
   (base64, JWT, query string, number, text, regex, HTML table, file, XML/HTML
   helpers) can be fully implemented and tested offline.
2. **HTTP-based app nodes with operation tables.** One integration definition
   can cover several operations when auth, URL, body, and error handling are
   shared. This is how n8n reaches high counts.
3. **Clear partial status where needed.** If an app node only supports a few
   operations, label it as partial instead of claiming full support.
4. **No fake catalog entries.** A node should only appear if it runs and has a
   test.

## Limits to copy carefully

- n8n's node count includes many thin wrappers around HTTP APIs. The count is
  not a quality measure.
- Generated nodes hide complexity in shared helpers. In Terressamation, shared
  helpers should be tested once and reused by nodes.
- Community nodes can execute arbitrary code. Terressamation should not load
  untrusted node packages in the browser or server without a trust model.
