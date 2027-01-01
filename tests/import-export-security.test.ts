import { describe, expect, it } from 'vitest';
import type { CustomNodeDef, Workflow, WorkflowNode } from '../shared/types';
import { normalizeCustomNodeInput } from '../shared/custom-nodes';
import { exportN8nJson, exportTerressamationJson, importWorkflowJson } from '../src/lib/n8n';

function node(id: string, type: string, name: string, config: Record<string, unknown> = {}, customDef?: CustomNodeDef): WorkflowNode {
  return {
    id,
    type,
    name,
    position: { x: 0, y: 0 },
    config,
    ...(customDef ? { customDef } : {}),
  };
}

function workflow(nodes: WorkflowNode[], edges: Workflow['edges'] = []): Workflow {
  return {
    id: 'wf_test',
    name: 'Security test',
    description: '',
    active: false,
    tags: [],
    settings: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes,
    edges,
  };
}

const SECRET_CUSTOM_DEF: CustomNodeDef = {
  id: 'secure-api',
  name: 'Secure API',
  description: 'Test custom node',
  method: 'POST',
  url: 'https://user:pass@api.example.com/items?api_key=URL_QUERY_SECRET_1&q={query}',
  headers: JSON.stringify({
    Authorization: 'Bearer LITERAL_HEADER_SECRET_1',
    'X-API-Key': 'HEADER_KEY_SECRET_2',
    'X-Trace': '{trace}',
  }),
  query: JSON.stringify({
    token: 'QUERY_TOKEN_SECRET_3',
    api_key: 'QUERY_API_SECRET_4',
    q: '{query}',
  }),
  body: JSON.stringify({
    title: '{title}',
    apiKey: 'BODY_API_SECRET_5',
    nested: { password: 'BODY_PASSWORD_SECRET_6' },
    note: 'Bearer BODY_BEARER_SECRET_1234567890',
  }),
  contentType: 'json',
  auth: 'bearer',
  resultKey: 'data',
  fields: [
    { key: 'query', label: 'Query', type: 'text' },
    { key: 'title', label: 'Title', type: 'text', defaultValue: 'hello' },
    { key: 'apiKey', label: 'API key', type: 'text', defaultValue: 'FIELD_DEFAULT_SECRET_7' },
    { key: 'secretKey', label: 'Secret key', type: 'text' },
  ],
};

function assertNoSecrets(text: string, secrets: string[]): void {
  for (const secret of secrets) {
    expect(text, `export leaked ${secret}`).not.toContain(secret);
  }
}

describe('workflow export secret scrubbing', () => {
  it('scrubs custom API node definitions in both Terressamation and n8n exports', () => {
    const flow = workflow([node('c1', 'custom.secure-api', 'Secure API', { token: 'CONFIG_TOKEN_SECRET_8', query: 'abc', title: 'Hello' }, SECRET_CUSTOM_DEF)]);
    const terr = exportTerressamationJson(flow);
    const n8n = exportN8nJson(flow);
    const secrets = [
      'LITERAL_HEADER_SECRET_1',
      'HEADER_KEY_SECRET_2',
      'QUERY_TOKEN_SECRET_3',
      'QUERY_API_SECRET_4',
      'BODY_API_SECRET_5',
      'BODY_PASSWORD_SECRET_6',
      'BODY_BEARER_SECRET_1234567890',
      'FIELD_DEFAULT_SECRET_7',
      'URL_QUERY_SECRET_1',
      'user:pass',
      'CONFIG_TOKEN_SECRET_8',
    ];
    assertNoSecrets(terr, secrets);
    assertNoSecrets(n8n, secrets);

    const parsed = JSON.parse(terr) as { workflow: { nodes: { customDef: CustomNodeDef; config: Record<string, unknown> }[] } };
    const exported = parsed.workflow.nodes[0];
    expect(exported.config.token).toBeUndefined();
    expect(exported.config.query).toBe('abc');
    expect(exported.config.title).toBe('Hello');
    expect(exported.customDef.url).toBe('https://api.example.com/items?api_key=[redacted]&q={query}');
    expect(JSON.parse(exported.customDef.headers!)).toEqual({ 'X-Trace': '{trace}' });
    expect(JSON.parse(exported.customDef.query!)).toEqual({ q: '{query}' });
    const body = JSON.parse(exported.customDef.body!) as Record<string, unknown>;
    expect(body.title).toBe('{title}');
    expect(body.apiKey).toBeUndefined();
    expect(body.nested).toEqual({});
    expect(body.note).toBe('Bearer [redacted]');
    expect(exported.customDef.fields.map((field) => field.key)).toEqual(['query', 'title']);
    expect(exported.customDef.fields[1].defaultValue).toBe('hello');

    // The scrubbed exports must still import cleanly.
    const fromTerr = importWorkflowJson(terr);
    expect(fromTerr.warnings).toEqual([]);
    expect(fromTerr.workflow.nodes?.[0].customDef?.id).toBe('secure-api');
    expect(fromTerr.workflow.nodes?.[0].config.token ?? '').toBe('');

    const fromN8n = importWorkflowJson(n8n);
    const custom = fromN8n.workflow.nodes?.find((entry) => entry.type === 'custom.secure-api');
    expect(custom).toBeTruthy();
    expect(custom?.customDef?.id).toBe('secure-api');
  });

  it('removes webhook URLs, URL credentials, and hidden secrets from configs in both formats', () => {
    const flow = workflow([
      node('http', 'core.http', 'Call API', {
        method: 'POST',
        url: 'https://user:pass@api.example.com/hook?api_key=URL_API_SECRET&token=URL_TOKEN_SECRET&code=URL_CODE_SECRET&signature=URL_SIG_SECRET&page=3',
        headers: [
          { name: 'X-Trace', value: 'keep-trace' },
          { name: 'X-Custom-Auth', value: 'CUSTOM_AUTH_SECRET' },
        ],
        query: [
          { name: 'key', value: 'KEY_QUERY_SECRET' },
          { name: 'pwd', value: 'PWD_QUERY_SECRET' },
          { name: 'page', value: '3' },
        ],
        body: JSON.stringify({ apiKey: 'BODY_KEY_SECRET', webhookSecret: 'BODY_WEBHOOK_SECRET', user: 'alice', message: 'hello' }),
        bodyType: 'json',
        apiKey: 'CONFIG_API_KEY_SECRET',
        secretKey: 'CONFIG_SECRET_KEY',
        webhookSecret: 'CONFIG_WEBHOOK_SECRET',
        accessToken: 'CONFIG_ACCESS_TOKEN',
        refreshToken: 'CONFIG_REFRESH_TOKEN',
        password: 'CONFIG_PASSWORD',
        pwd: 'CONFIG_PWD',
        credentialId: 'cred_should_not_leak',
        author: 'alice',
        limit: 5,
        resultKey: 'data',
      }),
      node('slack', 'action.slack', 'Slack', { webhookUrl: 'https://hooks.slack.com/services/T000/B000/SLACK_WEBHOOK_SECRET', message: 'Alert' }),
      node('discord', 'action.discord', 'Discord', { webhookUrl: 'https://discord.com/api/webhooks/123/DISCORD_WEBHOOK_SECRET', content: 'Alert' }),
    ]);

    const terr = exportTerressamationJson(flow);
    const n8n = exportN8nJson(flow);
    const secrets = [
      'URL_API_SECRET',
      'URL_TOKEN_SECRET',
      'URL_CODE_SECRET',
      'URL_SIG_SECRET',
      'user:pass',
      'CUSTOM_AUTH_SECRET',
      'KEY_QUERY_SECRET',
      'PWD_QUERY_SECRET',
      'BODY_KEY_SECRET',
      'BODY_WEBHOOK_SECRET',
      'CONFIG_API_KEY_SECRET',
      'CONFIG_SECRET_KEY',
      'CONFIG_WEBHOOK_SECRET',
      'CONFIG_ACCESS_TOKEN',
      'CONFIG_REFRESH_TOKEN',
      'CONFIG_PASSWORD',
      'CONFIG_PWD',
      'cred_should_not_leak',
      'SLACK_WEBHOOK_SECRET',
      'DISCORD_WEBHOOK_SECRET',
    ];
    for (const text of [terr, n8n]) {
      assertNoSecrets(text, secrets);
      expect(text).toContain('keep-trace');
      expect(text).toContain('alice');
      expect(text).toContain('Alert');
      expect(text).not.toMatch(/webhookUrl/i);
      expect(text).not.toMatch(/credentialId/i);
    }

    const parsed = JSON.parse(terr) as { workflow: { nodes: { config: Record<string, unknown> }[] } };
    const config = parsed.workflow.nodes[0].config;
    expect(config.url).toBe('https://api.example.com/hook?api_key=[redacted]&token=[redacted]&code=[redacted]&signature=[redacted]&page=3');
    expect(config.headers).toEqual([{ name: 'X-Trace', value: 'keep-trace' }]);
    expect(config.query).toEqual([{ name: 'page', value: '3' }]);
    expect(config.author).toBe('alice');
    expect(config.limit).toBe(5);
    expect(config.resultKey).toBe('data');
    expect(JSON.parse(String(config.body))).toEqual({ user: 'alice', message: 'hello' });

    const n8nParsed = JSON.parse(n8n) as { nodes: { type: string; parameters: Record<string, unknown> }[] };
    const httpNode = n8nParsed.nodes.find((entry) => entry.type === 'n8n-nodes-base.httpRequest')!;
    expect(httpNode.parameters.url).toContain('page=3');
    expect(httpNode.parameters.url).not.toContain('URL_API_SECRET');
    expect(JSON.parse(String(httpNode.parameters.jsonBody))).toEqual({ user: 'alice', message: 'hello' });
    const slackNode = n8nParsed.nodes.find((entry) => entry.type === 'n8n-nodes-base.slack')!;
    expect(slackNode.parameters.webhookUrl).toBeUndefined();
  });

  it('scrubs JWT secrets, tokens, payload secrets, and JWT-shaped pinned tokens', () => {
    const token =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    const flow = workflow([
      node('jwt-sign', 'core.jwt', 'Sign', {
        operation: 'sign',
        payload: '{"sub":"user-1","password":"JWT_PAYLOAD_PASSWORD_123"}',
        secret: 'JWT_SIGNING_SECRET_123',
        token: '{{ $json.token }}',
        expiresInSeconds: 3600,
        outputField: 'data',
      }),
      node('jwt-verify', 'core.jwt', 'Verify', {
        operation: 'verify',
        secret: 'JWT_SIGNING_SECRET_123',
        token,
        expiresInSeconds: 3600,
        outputField: 'data',
      }),
      node('jwt-pinned', 'core.jwt', 'Pinned', { operation: 'sign', secret: 'JWT_SIGNING_SECRET_123' }),
      node('url-build', 'core.url', 'Build URL', {
        operation: 'build',
        value: 'https://example.com/search',
        query: '{"q":"1","api_key":"URL_NODE_QUERY_SECRET_123"}',
      }),
    ]);
    flow.nodes[2].pinnedData = [{ json: { data: token } }];

    const terr = exportTerressamationJson(flow);
    const n8n = exportN8nJson(flow);
    const secrets = [
      'JWT_SIGNING_SECRET_123',
      'JWT_PAYLOAD_PASSWORD_123',
      'URL_NODE_QUERY_SECRET_123',
      token,
    ];
    for (const text of [terr, n8n]) {
      assertNoSecrets(text, secrets);
    }

    const exportedNodes = (
      JSON.parse(terr) as {
        workflow: { nodes: { config: Record<string, unknown>; pinnedData?: unknown }[] };
      }
    ).workflow.nodes;
    expect(exportedNodes[0].config.secret).toBeUndefined();
    expect(exportedNodes[0].config.token).toBeUndefined();
    expect(JSON.parse(String(exportedNodes[0].config.payload))).toEqual({ sub: 'user-1' });
    expect(exportedNodes[1].config.secret).toBeUndefined();
    expect(exportedNodes[1].config.token).toBeUndefined();
    expect(JSON.parse(String(exportedNodes[3].config.query))).toEqual({ q: '1' });
    expect(JSON.stringify(exportedNodes[2].pinnedData)).not.toContain(token);

    const fromN8n = importWorkflowJson(n8n);
    assertNoSecrets(JSON.stringify(fromN8n.workflow), secrets);
  });

  it('keeps harmless URLs and free text unchanged when no secret pattern matches', () => {
    const url = 'https://api.example.com/items?page=2&q=tools';
    const flow = workflow([node('http', 'core.http', 'Call API', { method: 'GET', url, prompt: 'Write a friendly note' })]);
    const parsed = JSON.parse(exportTerressamationJson(flow)) as { workflow: { nodes: { config: Record<string, unknown> }[] } };
    expect(parsed.workflow.nodes[0].config.url).toBe(url);
    expect(parsed.workflow.nodes[0].config.prompt).toBe('Write a friendly note');
  });

  it('drops dangerous keys and deeply nested export values without crashing', () => {
    let deep: Record<string, unknown> = { end: true };
    for (let index = 0; index < 60; index += 1) deep = { next: deep };
    const raw = JSON.parse(
      '{"id":"h","type":"core.http","name":"Call","position":{"x":0,"y":0},"config":{"method":"GET","url":"https://api.example.com","__proto__":{"polluted":"yes"},"nested":{"constructor":{"prototype":{"x":1}},"keep":true}}}',
    ) as WorkflowNode;
    const flow = workflow([raw, node('deep', 'core.set', 'Deep', { data: deep })]);
    const text = exportTerressamationJson(flow);
    expect(text).not.toContain('__proto__');
    expect(text).not.toContain('"constructor"');
    expect(text).toContain('[truncated]');
    expect(({} as { polluted?: string }).polluted).toBeUndefined();
  });
});

describe('workflow import hardening', () => {
  it('strips prototype-changing keys from imported configs and settings', () => {
    const raw = `{
      "format": "terressamation",
      "version": 1,
      "workflow": {
        "name": "Proto test",
        "description": "d",
        "nodes": [
          {
            "id": "n1",
            "type": "core.http",
            "name": "Call",
            "position": { "x": 0, "y": 0 },
            "config": {
              "method": "GET",
              "url": "https://api.example.com",
              "__proto__": { "polluted": "yes" },
              "nested": { "constructor": { "prototype": { "x": 1 } }, "keep": true, "__proto__": { "a": 1 } }
            },
            "settings": { "continueOnError": true, "__proto__": { "polluted": "yes" } }
          }
        ],
        "edges": []
      }
    }`;
    const imported = importWorkflowJson(raw);
    const config = imported.workflow.nodes![0].config;
    const serialized = JSON.stringify(imported.workflow);
    expect(serialized).not.toContain('__proto__');
    expect(serialized).not.toContain('"constructor"');
    expect(serialized).not.toContain('"prototype"');
    expect(config.url).toBe('https://api.example.com');
    expect((config.nested as Record<string, unknown>).keep).toBe(true);
    expect(Object.getOwnPropertyNames(config)).not.toContain('__proto__');
    expect(Object.getOwnPropertyNames(config.nested as object)).not.toContain('__proto__');
    expect(({} as { polluted?: string }).polluted).toBeUndefined();
  });

  it('rejects dangerous custom node field keys such as __proto__, constructor, and prototype', () => {
    const base = {
      name: 'Proto node',
      method: 'GET',
      url: 'https://api.example.com',
      fields: [{ key: 'safe', label: 'Safe', type: 'text' }],
    };
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      expect(() => normalizeCustomNodeInput({ ...base, fields: [{ key, label: key, type: 'text' }] })).toThrow(/reserved/);
    }
    expect(normalizeCustomNodeInput(base).fields.map((field) => field.key)).toEqual(['safe']);

    const raw = JSON.stringify({
      format: 'terressamation',
      version: 1,
      workflow: {
        name: 'Bad custom field',
        nodes: [
          { id: 'start', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} },
          {
            id: 'n1',
            type: 'custom.bad-field',
            name: 'Bad',
            position: { x: 0, y: 0 },
            config: {},
            customDef: {
              id: 'bad-field',
              name: 'Bad node',
              description: '',
              method: 'GET',
              url: 'https://api.example.com',
              fields: [
                { key: 'safe', label: 'Safe', type: 'text' },
                { key: '__proto__', label: 'Bad', type: 'text' },
              ],
            },
          },
        ],
        edges: [],
      },
    });
    const imported = importWorkflowJson(raw);
    expect(imported.warnings.join(' ')).toMatch(/skipped/);
    expect(imported.workflow.nodes).toHaveLength(1);
    expect(imported.workflow.nodes?.[0].type).toBe('trigger.manual');
  });

  it('rejects exports with too many nodes, too many edges, or oversized text', () => {
    const manyNodes = Array.from({ length: 201 }, (_, index) => ({
      id: `n${index}`,
      type: 'trigger.manual',
      name: `Node ${index}`,
      position: { x: 0, y: 0 },
      config: {},
    }));
    expect(() =>
      importWorkflowJson(JSON.stringify({ format: 'terressamation', version: 1, workflow: { name: 'Many', nodes: manyNodes, edges: [] } })),
    ).toThrow(/too many nodes/i);

    const manyEdges = Array.from({ length: 501 }, (_, index) => ({ id: `e${index}`, source: 'a', target: 'b' }));
    expect(() =>
      importWorkflowJson(
        JSON.stringify({
          format: 'terressamation',
          version: 1,
          workflow: {
            name: 'Many edges',
            nodes: [{ id: 'a', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} }],
            edges: manyEdges,
          },
        }),
      ),
    ).toThrow(/too many edges/i);

    const oneNode = [{ id: 'a', type: 'trigger.manual', name: 'Start', position: { x: 0, y: 0 }, config: {} }];
    const huge = JSON.stringify({ format: 'terressamation', version: 1, workflow: { name: 'Huge', nodes: oneNode, edges: [] } });
    expect(() => importWorkflowJson(`${huge}${' '.repeat(5 * 1024 * 1024)}`)).toThrow(/too large/i);
  });

  it('rejects very deeply nested JSON cleanly instead of overflowing the stack', () => {
    const nested = `${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}`;
    const raw = `{"format":"terressamation","version":1,"workflow":{"name":"Deep","description":${nested},"nodes":[{"id":"a","type":"trigger.manual","name":"Start","position":{"x":0,"y":0},"config":{}}],"edges":[]}}`;
    expect(() => importWorkflowJson(raw)).toThrow(/too deeply nested/i);
  });

  it('rejects oversized n8n node lists and connection lists', () => {
    const manyNodes = Array.from({ length: 201 }, (_, index) => ({
      parameters: {},
      id: `id${index}`,
      name: `Node ${index}`,
      type: 'n8n-nodes-base.manualTrigger',
      typeVersion: 1,
      position: [0, 0],
    }));
    expect(() =>
      importWorkflowJson(
        JSON.stringify({
          name: 'Many n8n',
          nodes: manyNodes,
          connections: {},
          settings: { executionOrder: 'v1' },
          pinData: {},
          active: false,
          meta: { templateCredsSetupCompleted: false },
        }),
      ),
    ).toThrow(/too many nodes/i);

    const nodeList = [{ parameters: {}, id: 'id0', name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0] }];
    const links = Array.from({ length: 501 }, () => ({ node: 'Start', type: 'main', index: 0 }));
    expect(() =>
      importWorkflowJson(
        JSON.stringify({
          name: 'Many links',
          nodes: nodeList,
          connections: { Start: { main: [links] } },
          settings: { executionOrder: 'v1' },
          pinData: {},
          active: false,
          meta: { templateCredsSetupCompleted: false },
        }),
      ),
    ).toThrow(/too many edges/i);
  });
});
