# Workflow CLI test runner

Run and test exported Terressamation or n8n workflows from a terminal. The CLI uses the same workflow engine as the app, keeps everything in memory, and does not create a data folder.

```bash
npm run workflow -- --help
npm run workflow -- run my-workflow.json --input '{"name":"Ada"}'
npm run workflow -- test my-workflow.json --cases my-workflow.cases.json
```

For clean JSON output in scripts, add `--json` and use `npm run --silent` so npm does not print its own banner:

```bash
npm run --silent workflow -- run my-workflow.json --expect '{"ok":true}' --offline --json
```

## Commands

| Command | What it does |
| --- | --- |
| `run <file>` | Run one workflow JSON file exported from Terressamation or n8n. |
| `run --template <id\|name>` | Run a built-in template. Use `templates` to list them. |
| `test <file> --cases <cases.json>` | Run each case in a cases file against the workflow. |
| `test --template <id\|name> --cases <cases.json>` | Run cases against a built-in template. |
| `templates` | List built-in template ids and names. |
| `--help`, `--version` | Show help or the CLI version. |

## Run options

| Option | Meaning |
| --- | --- |
| `--input <json>` | Trigger payload as a JSON object. Manual triggers receive it as `$json`. |
| `--input-file <path>` | Read the trigger payload from a JSON file. |
| `--expect <json>` | Expected result. An object matches the first output item as a subset. An array must match every output item. |
| `--expect-file <path>` | Read the expected result from a JSON file. |
| `--expect-status <success\|error>` | Expected workflow status. Default is `success`. |
| `--expect-error <text>` | Expected substring in the workflow or step error. Infer `--expect-status error` when no status is given. |
| `--offline` | Block all network requests, including DNS lookups in the CLI. Demo AI and pure nodes still run. |
| `--template <id\|name>` | Use a built-in template instead of a file. |
| `--name <text>` | Override the workflow name for this run. |
| `--json` | Print only machine-readable JSON to standard output. Warnings go inside the JSON result. |

Files are limited to 2 MB. Invalid files, bad options, and missing files exit with code `2`.

## How output is matched

Output items are compared by their `json` value, not the `{ "json": ... }` wrapper.

- **Objects match as a subset.** Every key in `--expect` must exist and match. Extra keys in the output are allowed.
- **Nested objects match as subsets too.** Arrays must have the same length and each item must match.
- **Primitives must be equal.** Missing keys are reported by path, such as `$.greeting` or `$[0].id`.

Example: if the workflow outputs `{ "greeting": "Hi Ada (12)", "score": 12, "source": "manual" }`, then `--expect '{"greeting":"Hi Ada (12)"}'` passes.

For workflows that return several items, pass an array:

```bash
npm run workflow -- run split.json --expect '[{"id":1},{"id":2}]'
```

Use `--expect-status error --expect-error "Offline mode"` to check that a workflow fails with a specific error.

## Cases file

A cases file is JSON with a `cases` array (a top-level array is also accepted):

```json
{
  "cases": [
    {
      "name": "Greets Ada",
      "input": { "name": "Ada", "score": 12 },
      "expect": { "greeting": "Hi Ada (12)" }
    },
    {
      "name": "Rejects a blocked host",
      "input": { "url": "http://127.0.0.1/secret" },
      "expectStatus": "error",
      "expectErrorIncludes": "Blocked outbound"
    }
  ]
}
```

Each case supports:

| Field | Meaning |
| --- | --- |
| `name` | Optional label shown in the results. |
| `input` | Optional trigger payload object. |
| `expect` | Optional expected output (object subset or array of objects). |
| `expectStatus` | Optional `success` or `error`. A case with `expect` defaults to `success`. |
| `expectErrorIncludes` | Optional substring that must appear in the error. |

A run passes when the workflow status matches the expected status and all expectations match. Up to 200 cases are allowed per file.

Human output marks each case `PASS` or `FAIL` and lists mismatches:

```text
FAIL  Greets Ada (success, 4 ms)
  - $.greeting: expected "Hello", got "Hi Ada (12)"
Summary: 1 passed, 1 failed (2 total)
```

With `--json`, `test` prints:

```json
{
  "ok": false,
  "workflow": "Greeting flow",
  "source": "terressamation",
  "offline": true,
  "total": 2,
  "passed": 1,
  "failed": 1,
  "results": [
    { "name": "Greets Ada", "ok": true, "status": "success", "expectedStatus": "success", "durationMs": 4, "mismatches": [] }
  ],
  "warnings": []
}
```

## JSON result from `run --json`

`run --json` prints an object with these fields:

| Field | Meaning |
| --- | --- |
| `ok` | `true` when the status and expectations matched. |
| `workflow` | Workflow name. |
| `source` | `terressamation`, `n8n`, `unknown`, or `template`. |
| `status` | `success` or `error`. |
| `expectedStatus` | The status required by the options. |
| `durationMs` | Run time in milliseconds. |
| `steps` | Each step's name, type, status, duration, error, and retry count. |
| `output` | Final output items in `{ "json": ... }` shape. |
| `mismatches` | Expectation mismatches, if any. |
| `error` | Workflow error text, when the run failed. |
| `warnings` | Skipped nodes or import warnings. |
| `offline` | Whether `--offline` was active. |

## Built-in templates

```bash
npm run workflow -- templates
npm run workflow -- run --template lead-qualifier --offline --input '{"name":"Ada","email":"ada@example.com"}'
```

Template ids are listed by the `templates` command. Template runs use Demo AI by default, so `--offline` is enough for AI steps.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Workflow succeeded and matched, or every case passed. |
| `1` | Workflow failed, an expectation did not match, or at least one case failed. |
| `2` | Invalid command, option, or file. |

## Limits and safety

- **No saved data.** The CLI does not load connections, REST API keys, folders, runs, or workspace variables. `{{ $vars.NAME }}` evaluates to an empty value. Select a connection in an HTTP or AI node and the run fails with a clear "Connection not found" message.
- **Demo AI works offline.** Ollama, OpenAI-compatible, AI Horde, integrations, and HTTP nodes need network access. Without `--offline` they make real requests through the same outbound URL guard as the server, which blocks private and local addresses.
- **Manual mode only.** The run starts at the first trigger (or the first node if the workflow has no trigger) with execution mode `manual`. Webhook routes, schedules, public forms, and chat pages are not started.
- **Sub-workflows need a lookup.** The CLI has no workflow library, so Sub-workflow steps cannot resolve other workflows.
- **Code nodes run locally.** Code steps run JavaScript in the CLI process. Only run workflow files you trust.
- **No secrets on the command line.** Do not put real tokens in `--input` or workflow files. Use the app's Connections page for real credentials.
- **Stdin is not read.** Pass payloads with `--input` or `--input-file`.
