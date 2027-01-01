import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const spec = read('public/openapi.yaml');
const docs = read('docs/API.md');
const documentation = read('src/pages/Documentation.tsx');

const OPERATION_IDS = [
  'getApiIndex',
  'listWorkflows',
  'createWorkflow',
  'getWorkflow',
  'updateWorkflow',
  'deleteWorkflow',
  'activateWorkflow',
  'deactivateWorkflow',
  'runWorkflow',
  'listExecutions',
  'getExecution',
  'retryExecution',
  'listTemplates',
  'listNodes',
];

const REQUIRED_PATHS = [
  '/api/v1',
  '/api/v1/workflows',
  '/api/v1/workflows/{id}',
  '/api/v1/workflows/{id}/activate',
  '/api/v1/workflows/{id}/deactivate',
  '/api/v1/workflows/{id}/run',
  '/api/v1/executions',
  '/api/v1/executions/{id}',
  '/api/v1/executions/{id}/retry',
  '/api/v1/templates',
  '/api/v1/nodes',
];

describe('OpenAPI 3.1 specification for REST API v1', () => {
  it('is an OpenAPI 3.1 document with servers, tags, and security schemes', () => {
    expect(spec).toMatch(/^openapi: 3\.1\.0$/m);
    expect(spec).toMatch(/^info:\n {2}title: Terressamation API$/m);
    expect(spec).toMatch(/^ {2}version: \d+\.\d+\.\d+$/m);
    expect(spec).toMatch(/^servers:\n {2}- url: http:\/\/localhost:3000$/m);
    expect(spec).toMatch(/^security:\n {2}- bearerAuth: \[\]\n {2}- apiKeyAuth: \[\]$/m);
    expect(spec).toContain('bearerAuth:');
    expect(spec).toContain('scheme: bearer');
    expect(spec).toContain('apiKeyAuth:');
    expect(spec).toContain('in: header');
    expect(spec).toContain('name: X-API-Key');
    for (const tag of ['API', 'Workflows', 'Executions', 'Catalog']) {
      expect(spec).toContain(`  - name: ${tag}`);
    }
  });

  it('documents every v1 path and every operation with an operationId', () => {
    for (const route of REQUIRED_PATHS) {
      expect(spec, route).toMatch(new RegExp(`^ {2}${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:$`, 'm'));
    }
    const ids = [...spec.matchAll(/^ {6}operationId: (\w+)$/gm)].map((match) => match[1]);
    expect(ids.sort()).toEqual([...OPERATION_IDS].sort());
    expect(new Set(ids).size).toBe(ids.length);
    // All public v1 methods from server/app.ts and the browser backend.
    const methodLines = [...spec.matchAll(/^ {4}(get|post|put|delete|patch):$/gm)].map((match) => match[1]);
    expect(methodLines.filter((method) => method === 'patch')).toEqual([]);
    expect(methodLines.filter((method) => method === 'get').length).toBe(7);
    expect(methodLines.filter((method) => method === 'post').length).toBe(5);
    expect(methodLines.filter((method) => method === 'put').length).toBe(1);
    expect(methodLines.filter((method) => method === 'delete').length).toBe(1);
  });

  it('documents scopes, expired keys, and 401/403/429 responses on every operation', () => {
    for (const scope of ['read', 'run', 'write']) {
      expect(spec).toContain(`\`${scope}\``);
    }
    expect(spec).toContain('Required scope: `read`.');
    expect(spec).toContain('Required scope: `write`.');
    expect(spec).toContain('Required scope: `run`.');
    expect(spec).toContain('This API key has expired.');
    expect(spec).toContain('Missing or invalid API key. Create a key under Developers.');
    expect(spec).toContain('does not have the');
    expect(spec).toContain('API v1 is rate limited to 300 requests per minute');
    expect(spec).toContain('Retry-After');

    const opCount = OPERATION_IDS.length;
    for (const response of ['Unauthorized', 'Forbidden', 'RateLimited']) {
      const refs = spec.split(`$ref: '#/components/responses/${response}'`).length - 1;
      expect(refs, response).toBeGreaterThanOrEqual(opCount);
    }
    expect(spec).toMatch(/^ {8}'401':$/m);
    expect(spec).toMatch(/^ {8}'403':$/m);
    expect(spec).toMatch(/^ {8}'429':$/m);
    expect(spec).toMatch(/^ {4}BadRequest:$/m);
    expect(spec).toMatch(/^ {4}Unauthorized:$/m);
    expect(spec).toMatch(/^ {4}Forbidden:$/m);
    expect(spec).toMatch(/^ {4}NotFound:$/m);
    expect(spec).toMatch(/^ {4}PayloadTooLarge:$/m);
    expect(spec).toMatch(/^ {4}RateLimited:$/m);
  });

  it('keeps all local $ref targets defined', () => {
    const sections: Record<string, Set<string>> = {
      schemas: new Set<string>(),
      responses: new Set<string>(),
      parameters: new Set<string>(),
      securitySchemes: new Set<string>(),
    };
    let current = '';
    let inComponents = false;
    for (const line of spec.split('\n')) {
      if (line === 'components:') {
        inComponents = true;
        continue;
      }
      if (inComponents) {
        const sectionMatch = /^ {2}(\w+):$/.exec(line);
        if (sectionMatch) {
          current = sectionMatch[1];
          continue;
        }
        const nameMatch = /^ {4}([A-Za-z0-9_]+):$/.exec(line);
        if (nameMatch && sections[current]) sections[current].add(nameMatch[1]);
      }
    }
    expect(sections.schemas.size).toBeGreaterThanOrEqual(15);
    for (const match of spec.matchAll(/\$ref: '#\/components\/(schemas|responses|parameters)\/([A-Za-z0-9_]+)'/g)) {
      const [, section, name] = match;
      expect(sections[section]?.has(name), `${section}/${name}`).toBe(true);
    }
  });

  it('defines request, response, and execution schemas accurately', () => {
    for (const schema of [
      'Workflow',
      'WorkflowNode',
      'WorkflowEdge',
      'WorkflowSettings',
      'CreateWorkflowRequest',
      'UpdateWorkflowRequest',
      'RunWorkflowRequest',
      'Execution',
      'ExecutionStep',
      'ExecutionSummary',
      'ExecutionEnvelope',
      'ExecutionListEnvelope',
      'ExecutionMode',
      'Template',
      'NodeTypeDefinition',
      'ErrorResponse',
    ]) {
      expect(spec, schema).toMatch(new RegExp(`^ {4}${schema}:$`, 'm'));
    }
    // Run request uses triggerData only, matching the public v1 handler.
    expect(spec).toContain('triggerData:');
    const runSchema = spec.slice(spec.indexOf('    RunWorkflowRequest:'), spec.indexOf('    Item:'));
    expect(runSchema).toContain('triggerData:');
    expect(runSchema).not.toMatch(/startNodeId|triggerNodeId/);
    // Execution status is success/error and failures still return HTTP 200.
    expect(spec).toContain('A failed workflow run still returns `200`');
    // Public trigger and admin routes are outside this spec.
    expect(spec).toContain('Studio and admin routes');
    expect(spec).not.toMatch(/^ {2}\/api\/api-keys:/m);
    expect(spec).not.toMatch(/^ {2}\/api\/workflows:/m);
  });

  it('has clean YAML formatting (two-space indentation, no tabs) and parses when a YAML parser is installed', () => {
    expect(spec).not.toContain('\t');
    for (const [index, line] of spec.split('\n').entries()) {
      if (!line.trim()) continue;
      const indent = line.length - line.trimStart().length;
      expect(indent % 2, `line ${index + 1} indentation`).toBe(0);
    }
    const parsed = spawnSync(
      'python3',
      ['-c', 'import yaml, sys; data = yaml.safe_load(open(sys.argv[1], encoding="utf-8")); assert data["openapi"] == "3.1.0"', path.join(root, 'public/openapi.yaml')],
      { encoding: 'utf8' },
    );
    if (parsed.error) return; // Python not available: static checks above still run.
    if (parsed.status !== 0) {
      if (/No module named ['"]?yaml/.test(parsed.stderr)) return; // PyYAML not installed.
      throw new Error(`OpenAPI YAML failed to parse: ${parsed.stderr}`);
    }
  });
});

describe('OpenAPI docs and in-app documentation link', () => {
  it('links the live and self-hosted spec from docs/API.md', () => {
    expect(docs).toContain('## OpenAPI specification');
    expect(docs).toContain('https://caydenwolfe.github.io/terressamation/openapi.yaml');
    expect(docs).toContain('/openapi.yaml');
    expect(docs).toContain('OpenAPI 3.1');
    expect(docs).toContain('public/openapi.yaml');
  });

  it('documents API key scopes, expiry, and auth errors', () => {
    expect(docs).toContain('Each key has one or more **scopes**');
    expect(docs).toContain('| `read` | Every `GET` endpoint on `/api/v1`');
    expect(docs).toContain('POST /api/v1/workflows/:id/run');
    expect(docs).toContain('This API key has expired.');
    expect(docs).toMatch(/does not have the .* scope/);
    expect(docs).toContain('`403`');
    expect(docs).toContain('expiresInDays');
    expect(docs).toContain('expiresAt');
    expect(docs).toContain('| Method | Path | Required scope | Purpose |');
    // The v1 run route only accepts triggerData; note the Studio-only fields correctly.
    expect(docs).toContain('The public v1 run route accepts only `triggerData`.');
  });

  it('adds an OpenAPI resource card to the in-app Documentation tab', () => {
    expect(documentation).toContain('OpenAPI specification');
    expect(documentation).toContain('href="./openapi.yaml"');
    expect(documentation).toContain('OpenAPI 3.1 document for REST API v1');
    // Existing docs structure and links stay intact.
    expect(documentation).toContain('Setup guides and links');
    expect(documentation).toContain('Guides in the repository');
    expect(documentation).toContain('NODE_DOCS');
  });
});
