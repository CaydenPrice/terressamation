import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowEdge, WorkflowNode, WorkflowSettings } from '../shared/types';
import { getNodeType } from '../shared/catalog';
import { runWorkflow } from '../server/engine';

let sequence = 0;

function makeNode(type: string, name: string, config: Record<string, unknown> = {}): WorkflowNode {
  const def = getNodeType(type);
  if (!def) throw new Error(`Test helper: unknown node type ${type}`);
  sequence += 1;
  return {
    id: `n${sequence}`,
    type,
    name,
    position: { x: sequence * 260, y: 80 },
    config: { ...structuredClone(def.defaults), ...config },
  };
}

function link(source: WorkflowNode, target: WorkflowNode): WorkflowEdge {
  sequence += 1;
  return { id: `e${sequence}`, source: source.id, target: target.id, sourceHandle: 'main', targetHandle: 'main' };
}

function makeWorkflow(name: string, nodes: WorkflowNode[], edges: WorkflowEdge[], settings: WorkflowSettings = {}): Workflow {
  return {
    id: 'wf_design_forms',
    name,
    description: '',
    nodes,
    edges,
    active: false,
    tags: [],
    settings: { errorMode: 'stop', ...settings },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

interface CapturedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function captureFetch(handler: (call: CapturedCall) => Response | Promise<Response>) {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const raw = init.headers as Record<string, string>;
      for (const [key, value] of Object.entries(raw)) headers[key.toLowerCase()] = value;
    }
    const call: CapturedCall = {
      url: String(input),
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

function runIntegrationNode(type: string, config: Record<string, unknown>, fetchImpl: typeof fetch) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify({ name: 'Ada' }) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData: { name: 'Ada' } });
}

describe('design and form integrations', () => {
  it('Canva lists designs, gets one design, and lists folder items', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ items: [{ id: 'D1', title: 'Launch poster' }] }));

    const list = await runIntegrationNode('app.canva', { operation: 'listDesigns', token: 'canva-tok' }, fetchImpl);
    expect(list.status).toBe('success');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('https://api.canva.com/rest/v1/designs');
    expect(calls[0].headers.authorization).toBe('Bearer canva-tok');
    expect(stepOutput(list, 'app.canva').output.main?.[0].json.id).toBe('D1');

    const got = await runIntegrationNode('app.canva', { operation: 'getDesign', token: 'canva-tok', designId: 'D1' }, fetchImpl);
    expect(got.status).toBe('success');
    expect(calls[1].url).toBe('https://api.canva.com/rest/v1/designs/D1');

    const folder = await runIntegrationNode(
      'app.canva',
      { operation: 'listFolderItems', token: 'canva-tok', folderId: 'F1', continuation: 'next-page' },
      fetchImpl,
    );
    expect(folder.status).toBe('success');
    const folderUrl = new URL(calls[2].url);
    expect(folderUrl.origin + folderUrl.pathname).toBe('https://api.canva.com/rest/v1/folders/F1/items');
    expect(folderUrl.searchParams.get('continuation')).toBe('next-page');
  });

  it('Typeform lists forms, gets a form, and lists responses with query filters', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/responses')) return jsonResponse({ items: [{ token: 'r1', submitted_at: '2026-01-02T00:00:00Z' }] });
      if (call.url.includes('/forms/')) return jsonResponse({ id: 'f1', title: 'Intake' });
      return jsonResponse({ items: [{ id: 'f1', title: 'Intake' }] });
    });

    const list = await runIntegrationNode(
      'app.typeform',
      { operation: 'listForms', token: 'tf-tok', pageSize: 10, search: 'intake' },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.typeform.com/forms');
    expect(listUrl.searchParams.get('page_size')).toBe('10');
    expect(listUrl.searchParams.get('search')).toBe('intake');
    expect(calls[0].headers.authorization).toBe('Bearer tf-tok');
    expect(stepOutput(list, 'app.typeform').output.main?.[0].json.title).toBe('Intake');

    const got = await runIntegrationNode('app.typeform', { operation: 'getForm', token: 'tf-tok', formId: 'f1' }, fetchImpl);
    expect(got.status).toBe('success');
    expect(calls[1].url).toBe('https://api.typeform.com/forms/f1');

    const responses = await runIntegrationNode(
      'app.typeform',
      { operation: 'listResponses', token: 'tf-tok', formId: 'f1', pageSize: 5, since: '2026-01-01T00:00:00Z' },
      fetchImpl,
    );
    expect(responses.status).toBe('success');
    const responsesUrl = new URL(calls[2].url);
    expect(responsesUrl.pathname).toBe('/forms/f1/responses');
    expect(responsesUrl.searchParams.get('page_size')).toBe('5');
    expect(responsesUrl.searchParams.get('since')).toBe('2026-01-01T00:00:00Z');
    expect(stepOutput(responses, 'app.typeform').output.main?.[0].json.token).toBe('r1');
  });

  it('Jotform sends the APIKEY header for forms and submissions', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ content: [{ id: '123', title: 'Contact' }] }));

    const list = await runIntegrationNode('app.jotform', { operation: 'listForms', token: 'jf-key', limit: 5 }, fetchImpl);
    expect(list.status).toBe('success');
    expect(calls[0].headers.apikey).toBe('jf-key');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.jotform.com/user/forms');
    expect(listUrl.searchParams.get('limit')).toBe('5');
    expect(stepOutput(list, 'app.jotform').output.main?.[0].json.id).toBe('123');

    const got = await runIntegrationNode('app.jotform', { operation: 'getForm', token: 'jf-key', formId: '123' }, fetchImpl);
    expect(got.status).toBe('success');
    expect(calls[1].url).toBe('https://api.jotform.com/form/123');

    const subs = await runIntegrationNode(
      'app.jotform',
      { operation: 'listSubmissions', token: 'jf-key', formId: '123', limit: 10, offset: 20 },
      fetchImpl,
    );
    expect(subs.status).toBe('success');
    const subsUrl = new URL(calls[2].url);
    expect(subsUrl.pathname).toBe('/form/123/submissions');
    expect(subsUrl.searchParams.get('limit')).toBe('10');
    expect(subsUrl.searchParams.get('offset')).toBe('20');
  });

  it('Tally lists forms, gets a form, and lists submissions', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/submissions')) return jsonResponse({ submissions: [{ id: 's1', isCompleted: true }] });
      if (call.url.includes('/forms/')) return jsonResponse({ id: 'f1', name: 'Feedback' });
      return jsonResponse({ forms: [{ id: 'f1', name: 'Feedback' }], page: 1 });
    });

    const list = await runIntegrationNode('app.tally', { operation: 'listForms', token: 'tally-tok', page: 2, limit: 20 }, fetchImpl);
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.tally.so/forms');
    expect(listUrl.searchParams.get('page')).toBe('2');
    expect(listUrl.searchParams.get('limit')).toBe('20');
    expect(calls[0].headers.authorization).toBe('Bearer tally-tok');
    const tallyBody = stepOutput(list, 'app.tally').output.main?.[0].json as { forms?: Array<{ id?: string }> };
    expect(tallyBody.forms?.[0].id).toBe('f1');

    const got = await runIntegrationNode('app.tally', { operation: 'getForm', token: 'tally-tok', formId: 'f1' }, fetchImpl);
    expect(got.status).toBe('success');
    expect(calls[1].url).toBe('https://api.tally.so/forms/f1');

    const subs = await runIntegrationNode(
      'app.tally',
      { operation: 'listSubmissions', token: 'tally-tok', formId: 'f1', page: 1, limit: 15, filter: 'completed' },
      fetchImpl,
    );
    expect(subs.status).toBe('success');
    const subsUrl = new URL(calls[2].url);
    expect(subsUrl.pathname).toBe('/forms/f1/submissions');
    expect(subsUrl.searchParams.get('filter')).toBe('completed');
    expect(stepOutput(subs, 'app.tally').output.main?.[0].json.id).toBe('s1');
  });

  it('Formspree lists forms, gets a form, and lists submissions with bearer auth', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/submissions')) return jsonResponse({ submissions: [{ email: 'ada@example.com', message: 'Hi' }] });
      if (call.url.includes('/forms/')) return jsonResponse({ id: 'abc12345', name: 'Contact' });
      return jsonResponse({ forms: [{ hashid: 'abc12345' }] });
    });

    const list = await runIntegrationNode('app.formspree', { operation: 'listForms', token: 'fp-key' }, fetchImpl);
    expect(list.status).toBe('success');
    expect(calls[0].url).toBe('https://formspree.io/api/0/forms');
    expect(calls[0].headers.authorization).toBe('Bearer fp-key');

    const got = await runIntegrationNode('app.formspree', { operation: 'getForm', token: 'fp-key', formId: 'abc12345' }, fetchImpl);
    expect(got.status).toBe('success');
    expect(calls[1].url).toBe('https://formspree.io/api/0/forms/abc12345');

    const subs = await runIntegrationNode(
      'app.formspree',
      { operation: 'listSubmissions', token: 'fp-key', formId: 'abc12345', limit: 50, offset: 10, since: '2026-01-01' },
      fetchImpl,
    );
    expect(subs.status).toBe('success');
    const subsUrl = new URL(calls[2].url);
    expect(subsUrl.origin + subsUrl.pathname).toBe('https://formspree.io/api/0/forms/abc12345/submissions');
    expect(subsUrl.searchParams.get('limit')).toBe('50');
    expect(subsUrl.searchParams.get('offset')).toBe('10');
    expect(subsUrl.searchParams.get('since')).toBe('2026-01-01');
    expect(stepOutput(subs, 'app.formspree').output.main?.[0].json.email).toBe('ada@example.com');
  });

  it('Webflow lists sites, collections, and collection items', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.includes('/collections/')) return jsonResponse({ items: [{ id: 'i1', name: 'Post' }] });
      if (call.url.includes('/collections')) return jsonResponse({ collections: [{ id: 'c1', displayName: 'Blog' }] });
      return jsonResponse({ sites: [{ id: 's1', displayName: 'Main' }] });
    });

    const sites = await runIntegrationNode('app.webflow', { operation: 'listSites', token: 'wf-tok' }, fetchImpl);
    expect(sites.status).toBe('success');
    expect(calls[0].url).toBe('https://api.webflow.com/v2/sites');
    expect(calls[0].headers.authorization).toBe('Bearer wf-tok');
    expect(stepOutput(sites, 'app.webflow').output.main?.[0].json.id).toBe('s1');

    const collections = await runIntegrationNode('app.webflow', { operation: 'listCollections', token: 'wf-tok', siteId: 's1' }, fetchImpl);
    expect(collections.status).toBe('success');
    expect(calls[1].url).toBe('https://api.webflow.com/v2/sites/s1/collections');
    expect(stepOutput(collections, 'app.webflow').output.main?.[0].json.id).toBe('c1');

    const items = await runIntegrationNode(
      'app.webflow',
      { operation: 'listItems', token: 'wf-tok', collectionId: 'c1', limit: 25, offset: 5 },
      fetchImpl,
    );
    expect(items.status).toBe('success');
    const itemsUrl = new URL(calls[2].url);
    expect(itemsUrl.origin + itemsUrl.pathname).toBe('https://api.webflow.com/v2/collections/c1/items');
    expect(itemsUrl.searchParams.get('limit')).toBe('25');
    expect(itemsUrl.searchParams.get('offset')).toBe('5');
    expect(stepOutput(items, 'app.webflow').output.main?.[0].json.id).toBe('i1');
  });

  it('Postman sends X-Api-Key for collections, environments, and workspaces', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.url.endsWith('/collections')) return jsonResponse({ collections: [{ id: 'c1', name: 'API' }] });
      if (call.url.endsWith('/environments')) return jsonResponse({ environments: [{ id: 'e1', name: 'Prod' }] });
      return jsonResponse({ workspaces: [{ id: 'w1', name: 'Team' }] });
    });

    const collections = await runIntegrationNode('app.postman', { operation: 'listCollections', token: 'pm-key' }, fetchImpl);
    expect(collections.status).toBe('success');
    expect(calls[0].url).toBe('https://api.getpostman.com/collections');
    expect(calls[0].headers['x-api-key']).toBe('pm-key');
    expect(stepOutput(collections, 'app.postman').output.main?.[0].json.id).toBe('c1');

    const envs = await runIntegrationNode('app.postman', { operation: 'listEnvironments', token: 'pm-key' }, fetchImpl);
    expect(envs.status).toBe('success');
    expect(calls[1].url).toBe('https://api.getpostman.com/environments');
    expect(stepOutput(envs, 'app.postman').output.main?.[0].json.id).toBe('e1');

    const workspaces = await runIntegrationNode('app.postman', { operation: 'listWorkspaces', token: 'pm-key' }, fetchImpl);
    expect(workspaces.status).toBe('success');
    expect(calls[2].url).toBe('https://api.getpostman.com/workspaces');
    expect(stepOutput(workspaces, 'app.postman').output.main?.[0].json.id).toBe('w1');
  });

  it('Bubble lists, gets, and creates things through the app Data API', async () => {
    const { calls, fetchImpl } = captureFetch((call) => {
      if (call.method === 'POST') return jsonResponse({ status: 'success', id: 't-new' });
      if (call.url.includes('/obj/user/')) return jsonResponse({ response: { _id: 'u1', name: 'Ada' } });
      return jsonResponse({ response: { results: [{ _id: 'u1', name: 'Ada' }], cursor: 0, count: 1, remaining: 0 } });
    });

    const list = await runIntegrationNode(
      'app.bubble',
      { operation: 'listThings', token: 'bubble-tok', appUrl: 'https://myapp.bubbleapps.io', typename: 'user', limit: 25 },
      fetchImpl,
    );
    expect(list.status).toBe('success');
    const listUrl = new URL(calls[0].url);
    expect(listUrl.origin + listUrl.pathname).toBe('https://myapp.bubbleapps.io/api/1.1/obj/user');
    expect(listUrl.searchParams.get('limit')).toBe('25');
    expect(calls[0].headers.authorization).toBe('Bearer bubble-tok');
    expect(stepOutput(list, 'app.bubble').output.main?.[0].json._id).toBe('u1');

    const got = await runIntegrationNode(
      'app.bubble',
      { operation: 'getThing', token: 'bubble-tok', appUrl: 'https://myapp.bubbleapps.io', typename: 'user', thingId: 'u1' },
      fetchImpl,
    );
    expect(got.status).toBe('success');
    expect(calls[1].url).toBe('https://myapp.bubbleapps.io/api/1.1/obj/user/u1');
    expect(stepOutput(got, 'app.bubble').output.main?.[0].json.name).toBe('Ada');

    const created = await runIntegrationNode(
      'app.bubble',
      {
        operation: 'createThing',
        token: 'bubble-tok',
        appUrl: 'https://myapp.bubbleapps.io',
        typename: 'user',
        fields: '{"name":"{{ $json.name }}","role":"member"}',
      },
      fetchImpl,
    );
    expect(created.status).toBe('success');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].url).toBe('https://myapp.bubbleapps.io/api/1.1/obj/user');
    expect(JSON.parse(calls[2].body ?? '{}')).toEqual({ name: 'Ada', role: 'member' });
    expect(stepOutput(created, 'app.bubble').output.main?.[0].json.id).toBe('t-new');
  });

  it('reports a clear error when a token is missing', async () => {
    const { fetchImpl } = captureFetch(() => jsonResponse({}));
    const execution = await runIntegrationNode('app.canva', { operation: 'listDesigns', token: '' }, fetchImpl);
    expect(execution.status).toBe('error');
    expect(execution.error).toMatch(/Canva needs Canva access token/);
  });
});
