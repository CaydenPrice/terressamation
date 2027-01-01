import { describe, expect, it } from 'vitest';
import { NODE_TYPES, createNode, getNodeType } from '../shared/catalog';
import { getTemplate, instantiateTemplate } from '../shared/templates';
import type { Workflow, WorkflowEdge, WorkflowNode } from '../shared/types';
import {
  conditionToN8n,
  conditionsFromN8n,
  exportN8nJson,
  exportTerressamationJson,
  importWorkflowJson,
  toN8nWorkflow,
} from '../src/lib/n8n';

function node(
  id: string,
  type: string,
  name: string,
  position: { x: number; y: number },
  config: Record<string, unknown> = {},
): WorkflowNode {
  return createNode(type, position, { id, name, config });
}

function edge(
  id: string,
  source: string,
  target: string,
  sourceHandle: string | null = 'main',
  targetHandle = 'main',
): WorkflowEdge {
  return { id, source, target, sourceHandle, targetHandle };
}

function makeWorkflow(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[] = [],
  name = 'Test workflow',
): Workflow {
  return {
    id: 'wf_test',
    name,
    description: 'A workflow used in tests.',
    nodes,
    edges,
    active: false,
    tags: ['Test'],
    settings: { errorMode: 'stop' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('Terressamation export', () => {
  it('wraps the workflow in a versioned format marker', () => {
    const workflow = makeWorkflow(
      [
        node('a', 'trigger.manual', 'Start', { x: 10, y: 20 }),
        node('b', 'ai.agent', 'Writer', { x: 300, y: 20 }, { prompt: 'Hi {{ $json.name }}' }),
      ],
      [edge('e1', 'a', 'b')],
      'My flow',
    );

    const parsed = JSON.parse(exportTerressamationJson(workflow));
    expect(parsed.format).toBe('terressamation');
    expect(parsed.version).toBe(1);
    expect(typeof parsed.exportedAt).toBe('string');
    expect(parsed.workflow.name).toBe('My flow');
    expect(parsed.workflow.nodes).toHaveLength(2);
    expect(parsed.workflow.edges).toHaveLength(1);
    expect(parsed.workflow.active).toBeUndefined();
    expect(parsed.credentials).toBeUndefined();
  });

  it('strips secret-looking config keys before writing Terressamation JSON', () => {
    const workflow = makeWorkflow([
      node('a', 'core.http', 'Call API', { x: 0, y: 0 }, {
        method: 'GET',
        url: 'https://api.example.com',
        apiKey: 'super-secret-api-key',
        password: 'hunter2',
        headers: [{ name: 'X-Trace', value: 'demo' }],
        nested: { accessToken: 'super-secret-token', keep: 'yes' },
      }),
    ]);

    const text = exportTerressamationJson(workflow);
    expect(text).not.toContain('super-secret-api-key');
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('super-secret-token');
    expect(text).not.toContain('apiKey');
    expect(text).toContain('X-Trace');

    const parsed = JSON.parse(text);
    expect(parsed.workflow.nodes[0].config.nested.keep).toBe('yes');
    expect(parsed.workflow.nodes[0].config.nested.accessToken).toBeUndefined();
  });

  it('strips Authorization, API-key, and cookie rows from HTTP headers and query in both export formats', () => {
    const workflow = makeWorkflow([
      node('a', 'core.http', 'Call API', { x: 0, y: 0 }, {
        method: 'GET',
        url: 'https://api.example.com/items',
        headers: [
          { name: 'Authorization', value: 'Bearer terressamation-header-secret' },
          { name: 'X-API-Key', value: 'terressamation-api-key-secret' },
          { name: 'Cookie', value: 'session=terressamation-cookie-secret' },
          { name: 'X-Trace', value: 'demo-trace' },
        ],
        query: [
          { name: 'api_key', value: 'terressamation-query-secret' },
          { name: 'page', value: '2' },
        ],
      }),
    ]);

    const terressamationText = exportTerressamationJson(workflow);
    const n8nText = exportN8nJson(workflow);
    for (const text of [terressamationText, n8nText]) {
      expect(text).not.toContain('terressamation-header-secret');
      expect(text).not.toContain('terressamation-api-key-secret');
      expect(text).not.toContain('terressamation-cookie-secret');
      expect(text).not.toContain('terressamation-query-secret');
      expect(text).not.toContain('Authorization');
      expect(text).not.toContain('X-API-Key');
      expect(text).not.toContain('api_key');
      expect(text).toContain('X-Trace');
      expect(text).toContain('demo-trace');
      expect(text).toContain('page');
    }

    const terressamationParsed = JSON.parse(terressamationText);
    const config = terressamationParsed.workflow.nodes[0].config;
    expect(config.headers).toEqual([{ name: 'X-Trace', value: 'demo-trace' }]);
    expect(config.query).toEqual([{ name: 'page', value: '2' }]);

    // Round-trip metadata must not revive the stripped rows.
    const imported = importWorkflowJson(n8nText);
    const restored = imported.workflow.nodes![0].config;
    expect(JSON.stringify(restored)).not.toContain('terressamation-header-secret');
    expect(JSON.stringify(restored)).not.toContain('terressamation-api-key-secret');
    expect(JSON.stringify(restored)).not.toContain('terressamation-query-secret');
  });
});

describe('Terressamation round trip', () => {
  it('imports a Terressamation export with fresh ids, preserved ports, and draft state', () => {
    const template = getTemplate('support-triage')!;
    const original = instantiateTemplate(template, 'wf_original');
    const text = exportTerressamationJson({ ...original, active: true });

    const imported = importWorkflowJson(text);
    expect(imported.source).toBe('terressamation');
    expect(imported.warnings).toEqual([]);
    expect(imported.workflow.name).toBe('Support Ticket Triage');
    expect(imported.workflow.active).toBe(false);
    expect(imported.workflow.nodes).toHaveLength(original.nodes.length);
    expect(imported.workflow.edges).toHaveLength(original.edges.length);

    const oldIds = new Set(original.nodes.map((n) => n.id));
    for (const importedNode of imported.workflow.nodes!) {
      expect(oldIds.has(importedNode.id)).toBe(false);
      const originalNode = original.nodes.find((n) => n.name === importedNode.name)!;
      expect(importedNode.type).toBe(originalNode.type);
      expect(importedNode.position).toEqual(originalNode.position);
    }

    const classify = imported.workflow.nodes!.find((n) => n.type === 'ai.classify')!;
    expect(classify.config.categories).toBe('urgent, billing, general');
    expect(classify.config.text).toBe('{{ $json.body.message }}');

    const switchNode = imported.workflow.nodes!.find((n) => n.type === 'logic.switch')!;
    const agent = imported.workflow.nodes!.find((n) => n.type === 'ai.agent')!;
    const urgentEdge = imported.workflow.edges!.find(
      (e) => e.source === switchNode.id && e.target === agent.id,
    );
    expect(urgentEdge?.sourceHandle).toBe('case1');

    const trigger = imported.workflow.nodes!.find((n) => n.type === 'trigger.webhook')!;
    const classifyNode = imported.workflow.nodes!.find((n) => n.type === 'ai.classify')!;
    expect(
      imported.workflow.edges!.some((e) => e.source === trigger.id && e.target === classifyNode.id),
    ).toBe(true);
  });

  it('imports raw Terressamation workflow JSON and accepts a name override', () => {
    const raw = {
      name: 'Raw flow',
      description: 'No wrapper here',
      nodes: [node('start', 'trigger.manual', 'Start', { x: 5, y: 6 })],
      edges: [],
      tags: ['raw'],
      settings: { errorMode: 'continue' },
    };

    const imported = importWorkflowJson(JSON.stringify(raw));
    expect(imported.source).toBe('terressamation');
    expect(imported.workflow.name).toBe('Raw flow');
    expect(imported.workflow.settings).toEqual({ errorMode: 'continue' });
    expect(imported.workflow.tags).toEqual(['raw']);
    expect(imported.workflow.nodes).toHaveLength(1);

    const renamed = importWorkflowJson(JSON.stringify(raw), { name: 'Renamed copy' });
    expect(renamed.workflow.name).toBe('Renamed copy');
  });

  it('skips unknown Terressamation node types and their connections with warnings', () => {
    const raw = {
      format: 'terressamation',
      version: 1,
      workflow: {
        name: 'With unknown',
        nodes: [
          node('a', 'trigger.manual', 'Start', { x: 0, y: 0 }),
          { id: 'b', type: 'future.magic', name: 'Magic', position: { x: 200, y: 0 }, config: {} },
          node('c', 'core.set', 'Set', { x: 400, y: 0 }),
        ],
        edges: [
          { id: 'e1', source: 'a', target: 'b', sourceHandle: 'main', targetHandle: 'main' },
          { id: 'e2', source: 'b', target: 'c', sourceHandle: 'main', targetHandle: 'main' },
        ],
      },
    };

    const imported = importWorkflowJson(JSON.stringify(raw));
    expect(imported.workflow.nodes).toHaveLength(2);
    expect(imported.workflow.edges).toHaveLength(0);
    expect(imported.warnings.some((w) => w.includes('Magic') && w.includes('future.magic'))).toBe(true);
    expect(imported.warnings.some((w) => w.toLowerCase().includes('connection'))).toBe(true);
  });
});

describe('n8n export', () => {
  it('exports n8n workflow shape with branch order and merge input indexes', () => {
    const workflow = makeWorkflow(
      [
        node('hook', 'trigger.webhook', 'Hook', { x: 10, y: 20 }, { path: 'incoming', method: 'ANY' }),
        node('check', 'logic.if', 'Check', { x: 300, y: 20 }, {
          conditions: [{ left: '{{ $json.score }}', operator: 'gte', right: '70' }],
          combinator: 'AND',
        }),
        node('yes', 'core.set', 'Qualified', { x: 600, y: 0 }, {
          fields: [{ name: 'status', value: 'qualified' }],
          includeOtherFields: true,
        }),
        node('no', 'core.http', 'Nurture', { x: 600, y: 200 }, {
          method: 'POST',
          url: 'https://api.example.com/nurture',
          headers: [{ name: 'X-Trace', value: 'abc' }],
          query: [{ name: 'source', value: 'terressamation' }],
          bodyType: 'json',
          body: '{"email":"{{ $json.email }}"}',
        }),
        node('join', 'core.merge', 'Join', { x: 900, y: 80 }, { mode: 'combineByPosition' }),
      ],
      [
        edge('e1', 'hook', 'check'),
        edge('e2', 'check', 'yes', 'true'),
        edge('e3', 'check', 'no', 'false'),
        edge('e4', 'yes', 'join', 'main', 'input1'),
        edge('e5', 'no', 'join', 'main', 'input2'),
      ],
      'Branchy flow',
    );

    const n8n = toN8nWorkflow(workflow);
    expect(n8n.name).toBe('Branchy flow');
    expect(n8n.active).toBe(false);
    expect(n8n.pinData).toEqual({});
    expect(n8n.settings.executionOrder).toBe('v1');
    expect(n8n.meta.templateCredsSetupCompleted).toBe(true);
    expect(n8n.nodes).toHaveLength(5);

    const byName = Object.fromEntries(n8n.nodes.map((n) => [n.name, n]));
    expect(byName.Hook.type).toBe('n8n-nodes-base.webhook');
    expect(byName.Hook.position).toEqual([10, 20]);
    expect(byName.Hook.parameters.path).toBe('incoming');
    expect(byName.Hook.parameters.httpMethod).toBe('POST');
    expect(byName.Check.type).toBe('n8n-nodes-base.if');
    expect(byName.Qualified.type).toBe('n8n-nodes-base.set');
    expect(byName.Nurture.type).toBe('n8n-nodes-base.httpRequest');
    expect(byName.Join.type).toBe('n8n-nodes-base.merge');
    expect(byName.Join.parameters.mode).toBe('combine');
    expect(byName.Join.parameters.combineBy).toBe('combineByPosition');

    const httpParams = byName.Nurture.parameters;
    expect(httpParams.method).toBe('post');
    expect(httpParams.url).toBe('https://api.example.com/nurture');
    expect(httpParams.sendHeaders).toBe(true);
    expect(httpParams.headerParameters).toEqual({ parameters: [{ name: 'X-Trace', value: 'abc' }] });
    expect(httpParams.queryParameters).toEqual({ parameters: [{ name: 'source', value: 'terressamation' }] });
    expect(httpParams.contentType).toBe('json');
    expect(httpParams.jsonBody).toBe('={"email":"{{ $json.email }}"}');

    const ifParams = byName.Check.parameters.conditions as Record<string, unknown>;
    expect(ifParams.combinator).toBe('and');
    const cond = (ifParams.conditions as Array<Record<string, unknown>>)[0];
    expect(cond.leftValue).toBe('={{ $json.score }}');
    expect(cond.rightValue).toBe('70');
    expect(cond.operator).toEqual({ type: 'number', operation: 'gte' });

    const setParams = byName.Qualified.parameters;
    expect(setParams.includeOtherFields).toBe(true);
    const assignment = ((setParams.assignments as Record<string, unknown>).assignments as Array<Record<string, unknown>>)[0];
    expect(assignment.name).toBe('status');
    expect(assignment.value).toBe('qualified');

    expect(n8n.connections.Hook.main).toEqual([[{ node: 'Check', type: 'main', index: 0 }]]);
    expect(n8n.connections.Check.main).toEqual([
      [{ node: 'Qualified', type: 'main', index: 0 }],
      [{ node: 'Nurture', type: 'main', index: 0 }],
    ]);
    expect(n8n.connections.Qualified.main).toEqual([[{ node: 'Join', type: 'main', index: 0 }]]);
    expect(n8n.connections.Nurture.main).toEqual([[{ node: 'Join', type: 'main', index: 1 }]]);
  });

  it('keeps duplicate node names distinct in connection keys', () => {
    const workflow = makeWorkflow(
      [
        node('a', 'trigger.manual', 'Start', { x: 0, y: 0 }),
        node('b', 'core.set', 'Same', { x: 200, y: 0 }),
        node('c', 'core.set', 'Same', { x: 200, y: 150 }),
        node('d', 'core.wait', 'Wait', { x: 400, y: 0 }),
      ],
      [edge('e1', 'b', 'd'), edge('e2', 'c', 'd')],
    );

    const n8n = toN8nWorkflow(workflow);
    const names = n8n.nodes.map((n) => n.name);
    expect(names).toEqual(['Start', 'Same', 'Same 2', 'Wait']);
    expect(n8n.connections['Same'].main![0][0].node).toBe('Wait');
    expect(n8n.connections['Same 2'].main![0][0].node).toBe('Wait');
  });

  it('maps every catalog node type, with hints only for documented placeholders', () => {
    const placeholderTypes = new Set([
      'trigger.form',
      'trigger.chat',
      'core.dateTime',
      'core.crypto',
      'core.csv',
      'core.subworkflow',
      'core.respond',
      'core.base64',
      'core.jwt',
      'core.url',
      'core.text',
      'core.regex',
      'core.number',
      'core.list',
      'core.htmlTable',
      'core.textTable',
      'core.file',
      'core.gzip',
      'core.rss',
      'logic.noop',
      'logic.chance',
      'ai.knowledge',
      'ai.safety',
      'core.webReader',
      'core.template',
    ]);
    const nodes = NODE_TYPES.map((def, index) =>
      node(`n${index}`, def.type, def.label, { x: index * 20, y: index * 10 }),
    );
    const workflow = makeWorkflow(nodes);
    const n8n = toN8nWorkflow(workflow);

    expect(n8n.nodes).toHaveLength(NODE_TYPES.length);
    NODE_TYPES.forEach((def, index) => {
      const exported = n8n.nodes[index];
      expect(exported.type.length).toBeGreaterThan(0);
      if (placeholderTypes.has(def.type)) {
        expect(exported.type, def.type).toBe('n8n-nodes-base.noOp');
        expect(String(exported.notes), def.type).toContain('Terressamation');
      } else {
        expect(exported.type, def.type).not.toBe('n8n-nodes-base.noOp');
      }
    });
    const exportedByCatalogLabel = new Map(n8n.nodes.map((n) => [n.name, n.type]));
    expect(exportedByCatalogLabel.get('Slack')).toBe('n8n-nodes-base.slack');
    expect(exportedByCatalogLabel.get('Discord')).toBe('n8n-nodes-base.discord');
    expect(exportedByCatalogLabel.get('AI Agent')).toBe('@n8n/n8n-nodes-langchain.chainLlm');
    expect(exportedByCatalogLabel.get('Remove Duplicates')).toBe('n8n-nodes-base.removeDuplicates');
    expect(exportedByCatalogLabel.get('JSON')).toBe('n8n-nodes-base.code');
  });

  it('never exports credential references or config secrets to n8n JSON', () => {
    const workflow = makeWorkflow([
      node('a', 'ai.agent', 'Writer', { x: 0, y: 0 }, {
        provider: 'openai',
        credentialId: 'cred_should_not_leak',
        apiKey: 'fake-secret-value',
        model: 'gpt-test',
      }),
    ]);

    const text = exportN8nJson(workflow);
    expect(text).not.toContain('cred_should_not_leak');
    expect(text).not.toContain('fake-secret-value');
    expect(text).not.toContain('credentialId');
    expect(JSON.parse(text).nodes[0].type).toBe('@n8n/n8n-nodes-langchain.chainLlm');
  });

  it('strips tokens and passwords from integration nodes and exports them as HTTP Request nodes to n8n', () => {
    const workflow = makeWorkflow([
      node('a', 'app.google-calendar', 'Calendar', { x: 0, y: 0 }, { operation: 'listEvents', token: 'secret-google-token', calendarId: 'primary' }),
      node('b', 'app.twilio', 'SMS', { x: 0, y: 0 }, {
        operation: 'sendSms',
        username: 'AC123',
        password: 'secret-auth-token',
        to: '+1555',
        from: '+1666',
        message: 'hi',
      }),
    ]);
    const terressamation = exportTerressamationJson(workflow);
    expect(terressamation).not.toContain('secret-google-token');
    expect(terressamation).not.toContain('secret-auth-token');
    expect(terressamation).toContain('listEvents');
    const text = exportN8nJson(workflow);
    expect(text).not.toContain('secret-google-token');
    expect(text).not.toContain('secret-auth-token');
    expect((JSON.parse(text).nodes as { type: string }[]).map((entry) => entry.type)).toEqual([
      'n8n-nodes-base.httpRequest',
      'n8n-nodes-base.httpRequest',
    ]);
  });
});

describe('n8n import', () => {
  const fixture = {
    name: 'Lead intake (n8n)',
    nodes: [
      {
        parameters: { path: 'lead-intake', httpMethod: 'POST', options: {} },
        id: 'uuid-1',
        name: 'Lead webhook',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [100, 200],
        webhookId: 'abc',
      },
      {
        parameters: {
          method: 'POST',
          url: '=https://api.example.com/leads',
          sendHeaders: true,
          headerParameters: { parameters: [{ name: 'X-Source', value: 'n8n' }] },
          sendQuery: true,
          queryParameters: { parameters: [{ name: 'version', value: '2' }] },
          sendBody: true,
          contentType: 'json',
          specifyBody: 'json',
          jsonBody: '={"email":"{{ $json.body.email }}"}',
          options: { timeout: 10000 },
        },
        id: 'uuid-2',
        name: 'Enrich lead',
        type: 'n8n-nodes-base.httpRequest',
        typeVersion: 4.2,
        position: [340, 200],
        credentials: { httpHeaderAuth: { id: 'secret-id', name: 'CRM key' } },
      },
      {
        parameters: {
          conditions: {
            options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
            conditions: [
              {
                id: 'c1',
                leftValue: '={{ $json.score }}',
                rightValue: '70',
                operator: { type: 'number', operation: 'gt' },
              },
              {
                id: 'c2',
                leftValue: '={{ $json.email }}',
                rightValue: 'example.com',
                operator: { type: 'string', operation: 'contains' },
              },
            ],
            combinator: 'and',
          },
        },
        id: 'uuid-3',
        name: 'Good fit?',
        type: 'n8n-nodes-base.if',
        typeVersion: 2.2,
        position: [580, 200],
      },
      {
        parameters: {
          assignments: {
            assignments: [
              { id: 'a1', name: 'status', value: 'qualified', type: 'string' },
              { id: 'a2', name: 'greeting', value: '=Hi {{ $json.name }}', type: 'string' },
            ],
          },
          includeOtherFields: true,
          options: {},
        },
        id: 'uuid-4',
        name: 'Mark qualified',
        type: 'n8n-nodes-base.set',
        typeVersion: 3.4,
        position: [820, 80],
      },
      {
        parameters: {
          keepOnlySet: true,
          values: {
            string: [{ name: 'status', value: 'nurture' }],
            number: [{ name: 'touches', value: 3 }],
          },
        },
        id: 'uuid-5',
        name: 'Nurture',
        type: 'n8n-nodes-base.set',
        typeVersion: 2,
        position: [820, 320],
        disabled: true,
        notes: 'Keep warm',
      },
      {
        parameters: { resource: 'record', operation: 'create' },
        id: 'uuid-6',
        name: 'Old CRM',
        type: 'n8n-nodes-base.airtable',
        typeVersion: 2,
        position: [1100, 200],
      },
      {
        parameters: { content: 'Some note' },
        id: 'uuid-7',
        name: 'Sticky Note',
        type: 'n8n-nodes-base.stickyNote',
        typeVersion: 1,
        position: [50, 50],
      },
    ],
    connections: {
      'Lead webhook': { main: [[{ node: 'Enrich lead', type: 'main', index: 0 }]] },
      'Enrich lead': { main: [[{ node: 'Good fit?', type: 'main', index: 0 }]] },
      'Good fit?': {
        main: [
          [{ node: 'Mark qualified', type: 'main', index: 0 }],
          [{ node: 'Nurture', type: 'main', index: 0 }],
        ],
      },
      'Mark qualified': { main: [[{ node: 'Old CRM', type: 'main', index: 0 }]] },
    },
    settings: { executionOrder: 'v1' },
    pinData: {},
  };

  it('maps a real-world n8n workflow, preserves branches, and warns about skips', () => {
    const imported = importWorkflowJson(JSON.stringify(fixture));
    expect(imported.source).toBe('n8n');
    expect(imported.workflow.name).toBe('Lead intake (n8n)');
    expect(imported.workflow.active).toBe(false);
    expect(imported.workflow.nodes).toHaveLength(6);
    expect(imported.workflow.edges).toHaveLength(4);

    const byName = new Map(imported.workflow.nodes!.map((n) => [n.name, n]));
    const webhook = byName.get('Lead webhook')!;
    expect(webhook.type).toBe('trigger.webhook');
    expect(webhook.config.path).toBe('lead-intake');
    expect(webhook.config.method).toBe('POST');
    expect(webhook.position).toEqual({ x: 100, y: 200 });

    const http = byName.get('Enrich lead')!;
    expect(http.type).toBe('core.http');
    expect(http.config.method).toBe('POST');
    expect(http.config.url).toBe('https://api.example.com/leads');
    expect(http.config.headers).toEqual([{ name: 'X-Source', value: 'n8n' }]);
    expect(http.config.query).toEqual([{ name: 'version', value: '2' }]);
    expect(http.config.bodyType).toBe('json');
    expect(http.config.body).toBe('{"email":"{{ $json.body.email }}"}');
    expect(http.config.timeout).toBe(10);
    expect(http.notes).toBeUndefined();

    const ifNode = byName.get('Good fit?')!;
    expect(ifNode.type).toBe('logic.if');
    expect(ifNode.config.combinator).toBe('AND');
    expect(ifNode.config.conditions).toEqual([
      { left: '{{ $json.score }}', operator: 'gt', right: '70' },
      { left: '{{ $json.email }}', operator: 'contains', right: 'example.com' },
    ]);

    const qualified = byName.get('Mark qualified')!;
    expect(qualified.type).toBe('core.set');
    expect(qualified.config.fields).toEqual([
      { name: 'status', value: 'qualified' },
      { name: 'greeting', value: 'Hi {{ $json.name }}' },
    ]);
    expect(qualified.config.includeOtherFields).toBe(true);

    const nurture = byName.get('Nurture')!;
    expect(nurture.type).toBe('core.set');
    expect(nurture.disabled).toBe(true);
    expect(nurture.notes).toBe('Keep warm');
    expect(nurture.config.includeOtherFields).toBe(false);
    expect(nurture.config.fields).toEqual([
      { name: 'status', value: 'nurture' },
      { name: 'touches', value: '3' },
    ]);

    const qualifiedNode = byName.get('Mark qualified')!;
    const nurtureNode = byName.get('Nurture')!;
    const trueEdge = imported.workflow.edges!.find(
      (e) => e.source === ifNode.id && e.target === qualifiedNode.id,
    );
    const falseEdge = imported.workflow.edges!.find(
      (e) => e.source === ifNode.id && e.target === nurtureNode.id,
    );
    expect(trueEdge?.sourceHandle).toBe('true');
    expect(falseEdge?.sourceHandle).toBe('false');
    expect(
      imported.workflow.edges!.some((e) => e.source === webhook.id && e.target === http.id),
    ).toBe(true);

    const sticky = byName.get('Sticky Note')!;
    expect(sticky.type).toBe('core.note');
    expect(sticky.config.text).toBe('Some note');

    expect(imported.warnings.some((w) => w.includes('Old CRM') && w.includes('airtable'))).toBe(true);
    expect(imported.warnings.some((w) => w.includes('Sticky Note'))).toBe(false);
    expect(imported.warnings.some((w) => w.includes('Credentials for "Enrich lead"'))).toBe(true);
    expect(imported.warnings.some((w) => w.includes('missing node "Old CRM"'))).toBe(true);
  });

  it('maps schedules, switch rules, merge inputs, code, data nodes, Discord, and LangChain', () => {
    const workflow = {
      name: 'Many mappings',
      nodes: [
        {
          name: 'Schedule',
          type: 'n8n-nodes-base.scheduleTrigger',
          typeVersion: 1.2,
          position: [0, 0],
          parameters: { rule: { interval: [{ field: 'hours', hoursInterval: 4 }] } },
        },
        {
          name: 'Code',
          type: 'n8n-nodes-base.code',
          typeVersion: 2,
          position: [200, 0],
          parameters: { mode: 'runOnceForEachItem', jsCode: '=return { json: { ok: true } };' },
        },
        {
          name: 'Split',
          type: 'n8n-nodes-base.splitOut',
          typeVersion: 1,
          position: [400, 0],
          parameters: { fieldToSplitOut: 'items' },
        },
        {
          name: 'Limit',
          type: 'n8n-nodes-base.limit',
          typeVersion: 1,
          position: [600, 0],
          parameters: { maxItems: 3, keep: 'lastItems' },
        },
        {
          name: 'Sort',
          type: 'n8n-nodes-base.sort',
          typeVersion: 1,
          position: [800, 0],
          parameters: { sortFieldsUi: { sortField: [{ fieldName: 'score', order: 'ascending' }] } },
        },
        {
          name: 'Unique',
          type: 'n8n-nodes-base.removeDuplicates',
          typeVersion: 2,
          position: [1000, 0],
          parameters: { compareItems: 'selectedFields', fieldsToCompare: 'email' },
        },
        {
          name: 'Collect',
          type: 'n8n-nodes-base.aggregate',
          typeVersion: 1,
          position: [1200, 0],
          parameters: { aggregate: 'aggregateAllItemData', destinationField: 'rows' },
        },
        {
          name: 'Switch',
          type: 'n8n-nodes-base.switch',
          typeVersion: 3.2,
          position: [1400, 0],
          parameters: {
            mode: 'rules',
            rules: {
              values: [
                { outputKey: 'urgent', conditions: { combinator: 'and', conditions: [{ leftValue: '={{ $json.category }}', rightValue: 'urgent', operator: { type: 'string', operation: 'equals' } }] } },
                { outputKey: 'billing', conditions: { combinator: 'and', conditions: [{ leftValue: '={{ $json.category }}', rightValue: 'billing', operator: { type: 'string', operation: 'equals' } }] } },
                { outputKey: 'general', conditions: { combinator: 'and', conditions: [{ leftValue: '={{ $json.category }}', rightValue: 'general', operator: { type: 'string', operation: 'equals' } }] } },
              ],
              options: { fallbackOutput: 'extra' },
            },
          },
        },
        {
          name: 'Merge',
          type: 'n8n-nodes-base.merge',
          typeVersion: 3,
          position: [1600, 0],
          parameters: { mode: 'combine', combineBy: 'combineByPosition' },
        },
        {
          name: 'Wait',
          type: 'n8n-nodes-base.wait',
          typeVersion: 1.1,
          position: [1800, 0],
          parameters: { amount: 2, unit: 'minutes' },
        },
        {
          name: 'Notify',
          type: 'n8n-nodes-base.discord',
          typeVersion: 2,
          position: [2000, 0],
          parameters: { content: '=New lead: {{ $json.name }}', username: 'Terressamation bot' },
        },
        {
          name: 'LLM',
          type: '@n8n/n8n-nodes-langchain.chainLlm',
          typeVersion: 1.7,
          position: [2200, 0],
          parameters: { text: '=Write a poem about {{ $json.topic }}' },
        },
        {
          name: 'Model',
          type: '@n8n/n8n-nodes-langchain.lmChatOpenAi',
          typeVersion: 1,
          position: [2200, 200],
          parameters: { model: 'gpt-4o-mini' },
        },
      ],
      connections: {
        Schedule: { main: [[{ node: 'Code', type: 'main', index: 0 }]] },
        Model: { ai_languageModel: [[{ node: 'LLM', type: 'ai_languageModel', index: 0 }]] },
        Switch: {
          main: [
            [{ node: 'Merge', type: 'main', index: 0 }],
            [{ node: 'Merge', type: 'main', index: 1 }],
            [{ node: 'Wait', type: 'main', index: 0 }],
            [{ node: 'Notify', type: 'main', index: 0 }],
          ],
        },
      },
    };

    const imported = importWorkflowJson(JSON.stringify(workflow));
    expect(imported.source).toBe('n8n');
    expect(imported.workflow.nodes).toHaveLength(13);
    const byName = new Map(imported.workflow.nodes!.map((n) => [n.name, n]));

    expect(byName.get('Schedule')!.type).toBe('trigger.schedule');
    expect(byName.get('Schedule')!.config).toMatchObject({ frequency: 'hours', interval: 4 });

    expect(byName.get('Code')!.config).toMatchObject({ mode: 'each', code: 'return { json: { ok: true } };' });
    expect(byName.get('Split')!.config.field).toBe('{{ $json.items }}');
    expect(byName.get('Limit')!.config).toMatchObject({ max: 3, from: 'last' });
    expect(byName.get('Sort')!.config).toMatchObject({ field: '{{ $json.score }}', order: 'asc' });
    expect(byName.get('Unique')!.config.field).toBe('{{ $json.email }}');
    expect(byName.get('Collect')!.config).toMatchObject({ mode: 'collect', outputField: 'rows' });
    expect(byName.get('Switch')!.config).toMatchObject({
      value: '{{ $json.category }}',
      case1: 'urgent',
      case2: 'billing',
      case3: 'general',
    });
    expect(byName.get('Merge')!.config.mode).toBe('combineByPosition');
    expect(byName.get('Wait')!.config.seconds).toBe(60);
    expect(byName.get('Notify')!.type).toBe('action.discord');
    expect(byName.get('Notify')!.config).toMatchObject({
      content: 'New lead: {{ $json.name }}',
      username: 'Terressamation bot',
    });
    expect(byName.get('LLM')!.type).toBe('ai.agent');
    expect(byName.get('LLM')!.config.prompt).toBe('Write a poem about {{ $json.topic }}');
    expect(byName.get('Model')!.type).toBe('ai.agent');

    const switchNode = byName.get('Switch')!;
    const mergeNode = byName.get('Merge')!;
    const waitNode = byName.get('Wait')!;
    const notifyNode = byName.get('Notify')!;
    const edges = imported.workflow.edges!;
    expect(
      edges.some((e) => e.source === switchNode.id && e.target === mergeNode.id && e.sourceHandle === 'case1' && e.targetHandle === 'input1'),
    ).toBe(true);
    expect(
      edges.some((e) => e.source === switchNode.id && e.target === mergeNode.id && e.sourceHandle === 'case2' && e.targetHandle === 'input2'),
    ).toBe(true);
    expect(
      edges.some((e) => e.source === switchNode.id && e.target === waitNode.id && e.sourceHandle === 'case3'),
    ).toBe(true);
    expect(
      edges.some((e) => e.source === switchNode.id && e.target === notifyNode.id && e.sourceHandle === 'fallback'),
    ).toBe(true);
    expect(imported.warnings.some((w) => w.includes('AI sub-node connections'))).toBe(true);
  });

  it('imports legacy IF condition lists and old HTTP key/value bodies', () => {
    const legacy = {
      name: 'Legacy flow',
      nodes: [
        {
          name: 'IF',
          type: 'n8n-nodes-base.if',
          position: [0, 0],
          parameters: {
            conditions: {
              number: [{ value1: '={{ $json.total }}', operation: 'largerEqual', value2: 100 }],
              string: [{ value1: '={{ $json.country }}', operation: 'equal', value2: 'US' }],
            },
          },
        },
        {
          name: 'HTTP',
          type: 'n8n-nodes-base.httpRequest',
          position: [200, 0],
          parameters: {
            method: 'POST',
            url: 'https://api.example.com/form',
            contentType: 'form-urlencoded',
            bodyParameters: { parameters: [{ name: 'name', value: '= {{ $json.name }}' }] },
          },
        },
      ],
      connections: {},
    };

    const imported = importWorkflowJson(JSON.stringify(legacy));
    const byName = new Map(imported.workflow.nodes!.map((n) => [n.name, n]));
    expect(byName.get('IF')!.config.conditions).toEqual([
      { left: '{{ $json.total }}', operator: 'gte', right: '100' },
      { left: '{{ $json.country }}', operator: 'equals', right: 'US' },
    ]);
    expect(byName.get('HTTP')!.config.bodyType).toBe('form');
    expect(JSON.parse(String(byName.get('HTTP')!.config.body))).toEqual({ name: '{{ $json.name }}' });
  });

  it('uses a name override and throws for unusable files', () => {
    const minimal = {
      name: 'Original',
      nodes: [{ name: 'Start', type: 'n8n-nodes-base.manualTrigger', position: [0, 0], parameters: {} }],
      connections: {},
    };
    expect(importWorkflowJson(JSON.stringify(minimal), { name: 'Custom' }).workflow.name).toBe('Custom');

    expect(() => importWorkflowJson('{not json')).toThrow('That file is not valid JSON.');
    expect(() => importWorkflowJson('[]')).toThrow('That file does not contain a workflow.');
    expect(() => importWorkflowJson(JSON.stringify({ name: 'Empty' }))).toThrow(
      'That file does not contain a Terressamation or n8n workflow.',
    );
    expect(() =>
      importWorkflowJson(
        JSON.stringify({
          name: 'Unknown only',
          nodes: [{ name: 'X', type: 'n8n-nodes-base.airtable', parameters: {} }],
          connections: {},
        }),
      ),
    ).toThrow('No supported nodes were found in that n8n workflow.');
  });
});

describe('condition conversion helpers', () => {
  it('round-trips every operator through n8n form', () => {
    const operators = [
      'equals',
      'notEquals',
      'contains',
      'notContains',
      'gt',
      'gte',
      'lt',
      'lte',
      'exists',
      'notExists',
      'regex',
      'isEmpty',
      'isNotEmpty',
    ] as const;

    for (const operator of operators) {
      const exported = conditionToN8n({
        left: '{{ $json.value }}',
        operator,
        right: operator === 'equals' ? '42' : 'x',
      });
      const parsed = conditionsFromN8n({
        combinator: 'or',
        conditions: [exported],
      });
      expect(parsed?.combinator).toBe('OR');
      expect(parsed?.conditions).toHaveLength(1);
      expect(parsed?.conditions[0].operator).toBe(operator);
      expect(parsed?.conditions[0].left).toBe('{{ $json.value }}');
      if (!['exists', 'notExists', 'isEmpty', 'isNotEmpty'].includes(operator)) {
        expect(parsed?.conditions[0].right).toBe(operator === 'equals' ? '42' : 'x');
      }
    }
  });

  it('normalizes string operator names from hand-written n8n files', () => {
    const parsed = conditionsFromN8n({
      conditions: [
        { leftValue: '={{ $json.a }}', operator: 'notContains', rightValue: 'test' },
        { leftValue: '={{ $json.b }}', operator: 'isEmpty' },
      ],
    });
    expect(parsed?.conditions).toEqual([
      { left: '{{ $json.a }}', operator: 'notContains', right: 'test' },
      { left: '{{ $json.b }}', operator: 'isEmpty', right: '' },
    ]);
  });
});

describe('n8n round-trip', () => {
  it('restores Terressamation node types, prompts, and branch handles from exported n8n JSON', () => {
    const original = instantiateTemplate(getTemplate('lead-qualifier')!);
    const imported = importWorkflowJson(exportN8nJson(original));
    const nodes = imported.workflow.nodes ?? [];
    const edges = imported.workflow.edges ?? [];

    expect(imported.source).toBe('n8n');
    expect(imported.warnings).toEqual([]);
    expect(nodes.map((n) => `${n.type}:${n.name}`)).toEqual(
      original.nodes.map((n) => `${n.type}:${n.name}`),
    );
    expect(new Set(nodes.map((n) => n.type))).toEqual(
      new Set(['trigger.manual', 'ai.extract', 'logic.if', 'ai.agent', 'core.set']),
    );
    expect(edges).toHaveLength(original.edges.length);

    const trigger = nodes.find((n) => n.name === 'New lead')!;
    expect(JSON.parse(String(trigger.config.samplePayload)).message).toContain('Maya Chen');

    const extract = nodes.find((n) => n.name === 'Read the lead')!;
    expect(extract.type).toBe('ai.extract');
    expect(extract.config.outputField).toBe('data');
    expect(extract.config.schema).toBe('name, email, company, budget, timeline, need');

    const ifNode = nodes.find((n) => n.name === 'Big enough?')!;
    const outgoing = edges.filter((e) => e.source === ifNode.id);
    expect(outgoing.map((e) => e.sourceHandle).sort()).toEqual(['false', 'true']);

    // A second export/import cycle stays stable.
    const again = importWorkflowJson(exportN8nJson({ ...original, ...imported.workflow } as Workflow));
    expect(again.warnings).toEqual([]);
    expect(again.workflow.nodes?.map((n) => n.type)).toEqual(nodes.map((n) => n.type));
  });

  it('never revives secrets or workspace credential ids from round-trip metadata', () => {
    const workflow = makeWorkflow([
      node('a', 'ai.agent', 'Writer', { x: 0, y: 0 }, {
        provider: 'openai',
        credentialId: 'cred_should_not_leak',
        apiKey: 'fake-secret-value',
        model: 'gpt-test',
        prompt: 'Write a note',
      }),
    ]);
    const text = exportN8nJson(workflow);
    expect(text).not.toContain('cred_should_not_leak');
    expect(text).not.toContain('fake-secret-value');
    const imported = importWorkflowJson(text);
    const restored = imported.workflow.nodes![0];
    expect(restored.type).toBe('ai.agent');
    expect(restored.config.credentialId).toBe('');
    expect(restored.config.prompt).toBe('Write a note');
  });
});
