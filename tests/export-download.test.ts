import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowNode } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { prepareWorkflowExport } from '../src/lib/exportDownload';
import { prepareWorkflowExport as prepareFromDownloadFacade } from '../src/lib/download';

function node(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Unknown node type ${type}`);
  return {
    id: `n_${name.replace(/\W+/g, '_')}`,
    type,
    name,
    position: { x: 0, y: 0 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function workflow(name: string, nodes: WorkflowNode[]): Workflow {
  return {
    id: 'wf_download',
    name,
    description: '',
    active: false,
    tags: [],
    settings: {},
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    nodes,
    edges: [],
  };
}

describe('prepareWorkflowExport', () => {
  it('warns for a literal secret left in a Code step in both formats', () => {
    const flow = workflow('Secret Flow', [
      node('trigger.manual', 'Start', { samplePayload: '{}' }),
      node('core.code', 'Code', { mode: 'all', code: 'const apiKey = "CODE_DOWNLOAD_SECRET";\nreturn $input.all();' }),
    ]);

    const terr = prepareWorkflowExport(flow, 'terressamation');
    expect(terr.filename).toBe('secret-flow.terressamation.json');
    expect(terr.json).toContain('CODE_DOWNLOAD_SECRET');
    expect(terr.warnings).toEqual([{ where: 'Step “Code” · code', kinds: ['inline secret'] }]);
    expect(JSON.stringify(terr.warnings)).not.toContain('CODE_DOWNLOAD_SECRET');

    const n8n = prepareWorkflowExport(flow, 'n8n');
    expect(n8n.filename).toBe('secret-flow.n8n.json');
    expect(n8n.json).toContain('n8n-nodes-base');
    expect(n8n.warnings).toEqual([{ where: 'Step “Code” · jsCode', kinds: ['inline secret'] }]);

    // The Studio card download uses the same prepared result and its own file name convention.
    const card = prepareWorkflowExport(flow, 'terressamation', { filenameStyle: 'card' });
    expect(card.filename).toBe('secret-flow.json');
    expect(card.warnings).toEqual(terr.warnings);
  });

  it('cleans inline prompt secrets and still warns for a literal secret in Code', () => {
    const flow = workflow('Prompt Flow', [
      node('trigger.manual', 'Start', { samplePayload: '{}' }),
      node('core.set', 'Draft', {
        fields: [{ name: 'note', value: 'Use token=TOKEN_DOWNLOAD_SECRET and api_key=API_DOWNLOAD_SECRET when calling the API' }],
      }),
      node('core.code', 'Leaky Code', { mode: 'all', code: 'const password = "PROMPT_CODE_SECRET";\nreturn $input.all();' }),
    ]);

    const prepared = prepareWorkflowExport(flow, 'terressamation', { filenameStyle: 'card' });
    expect(prepared.filename).toBe('prompt-flow.json');
    expect(prepared.json).not.toContain('TOKEN_DOWNLOAD_SECRET');
    expect(prepared.json).not.toContain('API_DOWNLOAD_SECRET');
    expect(prepared.warnings.some((warning) => warning.where === 'Step “Leaky Code” · code')).toBe(true);
    expect(JSON.stringify(prepared.warnings)).not.toContain('PROMPT_CODE_SECRET');
  });

  it('returns no warnings for a clean workflow and keeps the file name conventions', () => {
    const flow = workflow('My Clean Workflow: Draft #2', [
      node('trigger.manual', 'Start', { samplePayload: '{"message":"Hello"}' }),
      node('core.set', 'Greet', { fields: [{ name: 'greeting', value: 'Hello {{ $json.message }}' }] }),
    ]);

    const terr = prepareWorkflowExport(flow, 'terressamation');
    expect(terr.warnings).toEqual([]);
    expect(terr.filename).toBe('my-clean-workflow-draft-2.terressamation.json');

    const n8n = prepareWorkflowExport(flow, 'n8n');
    expect(n8n.warnings).toEqual([]);
    expect(n8n.filename).toBe('my-clean-workflow-draft-2.n8n.json');

    const card = prepareWorkflowExport(flow, 'terressamation', { filenameStyle: 'card' });
    expect(card.warnings).toEqual([]);
    expect(card.filename).toBe('my-clean-workflow-draft-2.json');
    expect(prepareFromDownloadFacade).toBe(prepareWorkflowExport);
  });
});
