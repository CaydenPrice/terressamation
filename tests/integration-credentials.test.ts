import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { INTEGRATIONS } from '../shared/integrations/index';
import { isSecretIntegrationKey } from '../shared/integrations/base';
import { exportN8nJson, exportTerressamationJson } from '../src/lib/n8n';

function workflow(nodes: WorkflowNode[]): Workflow {
  return {
    id: 'wf_credentials',
    name: 'Credential safety',
    description: '',
    nodes,
    edges: [],
    active: false,
    tags: [],
    settings: { errorMode: 'stop' },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

function integrationNode(type: string, config: Record<string, unknown>, index = 0): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
  return {
    id: `n${index}`,
    type,
    name: `Step ${index}`,
    position: { x: 0, y: index * 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

describe('integration credential fields', () => {
  it('marks auth tokens, basic-auth usernames, passwords, and secret-named fields as secret', () => {
    for (const integration of INTEGRATIONS) {
      const def = getNodeType(`app.${integration.id}`);
      expect(def, integration.id).toBeDefined();
      const fields = new Map((def?.fields ?? []).map((field) => [field.key, field]));
      if (integration.auth.kind === 'bearer' || integration.auth.kind === 'header') {
        expect(fields.get('token')?.secret, `${integration.id} token`).toBe(true);
      }
      if (integration.auth.kind === 'basic') {
        expect(fields.get('username')?.secret, `${integration.id} username`).toBe(true);
        expect(fields.get('password')?.secret, `${integration.id} password`).toBe(true);
      }
      for (const field of def?.fields ?? []) {
        if (isSecretIntegrationKey(field.key)) {
          expect(field.secret, `${integration.id}.${field.key}`).toBe(true);
        }
      }
      expect(fields.get('operation')?.secret, `${integration.id} operation`).toBeUndefined();
      expect(fields.get('credentialId')?.secret, `${integration.id} credentialId`).toBeUndefined();
    }
  });

  it('keeps every marked secret out of Terressamation and n8n exports for all integrations', () => {
    const nodes: WorkflowNode[] = [];
    const secrets: string[] = [];
    INTEGRATIONS.forEach((integration, index) => {
      const type = `app.${integration.id}`;
      const def = getNodeType(type);
      if (!def) throw new Error(`Unknown node type ${type}`);
      const config: Record<string, unknown> = {};
      for (const field of def.fields) {
        if (!field.secret) continue;
        const marker = `EXPORT_SECRET_${index}_${field.key}_${integration.id.replace(/[^a-z0-9]/gi, '')}`;
        config[field.key] = marker;
        secrets.push(marker);
      }
      nodes.push(integrationNode(type, config, index));
    });
    expect(secrets.length).toBeGreaterThanOrEqual(INTEGRATIONS.filter((entry) => entry.auth.kind !== 'none').length);

    const flow = workflow(nodes);
    const terressamation = exportTerressamationJson(flow);
    const n8n = exportN8nJson(flow);
    for (const secret of secrets) {
      expect(terressamation, `Terressamation export leaked ${secret}`).not.toContain(secret);
      expect(n8n, `n8n export leaked ${secret}`).not.toContain(secret);
    }
  });

  it('omits literal secret query values from n8n HTTP Request exports but keeps other fields', () => {
    const serp = integrationNode('app.serpapi', {
      operation: 'googleSearch',
      token: 'SERPAPI_LITERAL_SECRET_123',
      query: 'automation news',
      location: 'Austin',
      num: 3,
    });
    const flow = workflow([serp]);
    const n8n = exportN8nJson(flow);
    expect(n8n).not.toContain('SERPAPI_LITERAL_SECRET_123');
    const parsed = JSON.parse(n8n) as {
      nodes: { parameters: { queryParameters?: { parameters: { name: string; value: string }[] } } }[];
    };
    const names = parsed.nodes[0].parameters.queryParameters?.parameters.map((entry) => entry.name) ?? [];
    expect(names).toContain('q');
    expect(names).not.toContain('api_key');
    expect(JSON.stringify(parsed.nodes[0].parameters.queryParameters)).toContain('automation news');
    expect(exportTerressamationJson(flow)).not.toContain('SERPAPI_LITERAL_SECRET_123');
  });

  it('removes basic-auth API keys stored as usernames while keeping public settings', () => {
    const freshdesk = integrationNode('app.freshdesk', {
      operation: 'listTickets',
      domainUrl: 'acme-help',
      username: 'FRESHDESK_API_KEY_SECRET_456',
      password: 'x',
      perPage: 10,
    });
    const flow = workflow([freshdesk]);
    const terressamation = exportTerressamationJson(flow);
    const n8n = exportN8nJson(flow);
    expect(terressamation).not.toContain('FRESHDESK_API_KEY_SECRET_456');
    expect(n8n).not.toContain('FRESHDESK_API_KEY_SECRET_456');
    expect(terressamation).toContain('acme-help');
    expect(exportTerressamationJson(flow)).not.toContain('"password"');
    expect(terressamation).not.toMatch(/"username"/);
  });

  it('strips shared secret fields such as Trello key and token from both exports', () => {
    const trello = integrationNode('app.trello', {
      operation: 'listBoards',
      apiKey: 'TRELLO_API_KEY_SECRET_789',
      token: 'TRELLO_TOKEN_SECRET_789',
    });
    const flow = workflow([trello]);
    for (const text of [exportTerressamationJson(flow), exportN8nJson(flow)]) {
      expect(text).not.toContain('TRELLO_API_KEY_SECRET_789');
      expect(text).not.toContain('TRELLO_TOKEN_SECRET_789');
    }
  });

  it('keeps expression-based secret query values because they contain no literal credential', () => {
    const serp = integrationNode('app.serpapi', {
      operation: 'googleSearch',
      token: '{{ $vars.SERP_KEY }}',
      query: 'automation news',
    });
    const n8n = exportN8nJson(workflow([serp]));
    expect(n8n).toContain('$vars.SERP_KEY');
  });
});
