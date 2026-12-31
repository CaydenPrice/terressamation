import { describe, expect, it } from 'vitest';
import type { CustomNodeDef, Workflow } from '../shared/types';
import { exportN8nJson, exportTerressamationJson, importWorkflowJson } from '../src/lib/n8n';

const customDef: CustomNodeDef = {
  id: 'zz-roundtrip-api',
  name: 'Roundtrip API',
  description: 'Test custom node',
  method: 'POST',
  url: 'https://api.example.com/items/{itemId}',
  headers: '{"X-Trace":"{trace}"}',
  query: '{"q":"{query}"}',
  body: '{"title":"{title}"}',
  contentType: 'json',
  auth: 'bearer',
  resultKey: 'data.items',
  fields: [
    { key: 'itemId', label: 'Item ID', type: 'text', required: true },
    { key: 'trace', label: 'Trace', type: 'text' },
  ],
};

function sampleWorkflow(): Workflow {
  return {
    id: 'wf_roundtrip',
    name: 'Custom roundtrip',
    description: '',
    active: false,
    tags: [],
    settings: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes: [
      {
        id: 'trigger_1',
        type: 'trigger.manual',
        name: 'Manual',
        position: { x: 0, y: 0 },
        config: {},
      },
      {
        id: 'custom_1',
        type: `custom.${customDef.id}`,
        name: customDef.name,
        position: { x: 300, y: 0 },
        config: { token: 'secret-token', itemId: 'abc', title: 'Hello' },
        customDef,
      },
    ],
    edges: [{ id: 'edge_1', source: 'trigger_1', sourceHandle: 'main', target: 'custom_1', targetHandle: 'main' }],
  };
}

describe('custom API node export and import', () => {
  it('keeps the embedded definition and strips tokens in Terressamation JSON', () => {
    const text = exportTerressamationJson(sampleWorkflow());
    const parsed = JSON.parse(text) as { workflow: { nodes: { type: string; config: Record<string, unknown>; customDef?: CustomNodeDef }[] } };
    const exported = parsed.workflow.nodes.find((node) => node.type === `custom.${customDef.id}`);
    expect(exported?.customDef).toMatchObject({ id: customDef.id, method: 'POST', url: customDef.url, resultKey: 'data.items' });
    expect(exported?.config.token ?? '').toBe('');

    const imported = importWorkflowJson(text);
    expect(imported.warnings).toEqual([]);
    const node = imported.workflow.nodes?.find((entry) => entry.type === `custom.${customDef.id}`);
    expect(node).toBeTruthy();
    expect(node?.customDef).toMatchObject({ id: customDef.id, name: customDef.name, method: 'POST' });
    expect(node?.config.itemId).toBe('abc');
    expect(node?.config.token ?? '').toBe('');
    expect(imported.workflow.edges?.length).toBe(1);
  });

  it('round-trips a custom node through n8n JSON using the embedded definition', () => {
    const text = exportN8nJson(sampleWorkflow());
    const imported = importWorkflowJson(text);
    expect(imported.source).toBe('n8n');
    const node = imported.workflow.nodes?.find((entry) => entry.type === `custom.${customDef.id}`);
    expect(node).toBeTruthy();
    expect(node?.customDef).toMatchObject({ id: customDef.id, name: customDef.name, method: 'POST' });
    expect(node?.config.itemId).toBe('abc');
    expect(node?.config.token ?? '').toBe('');
    expect(imported.workflow.edges?.length).toBe(1);
  });
});
