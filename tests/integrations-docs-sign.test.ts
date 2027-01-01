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
    id: 'wf_docs_sign',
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

function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

function stepOutput(execution: Awaited<ReturnType<typeof runWorkflow>>, nodeType: string) {
  const step = execution.steps.find((entry) => entry.nodeType === nodeType);
  if (!step) throw new Error(`Missing step for ${nodeType}`);
  return step;
}

function runIntegrationNode(
  type: string,
  config: Record<string, unknown>,
  fetchImpl: typeof fetch,
  triggerData: Record<string, unknown> = { name: 'Ada' },
) {
  const trigger = makeNode('trigger.manual', 'Start', { samplePayload: JSON.stringify(triggerData) });
  const action = makeNode(type, 'Action', config);
  const workflow = makeWorkflow('Integration test', [trigger, action], [link(trigger, action)]);
  return runWorkflow(workflow, { fetchImpl, triggerData });
}

describe('DocuSign integration', () => {
  it('lists envelopes with bearer auth, path encoding, and query filters', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ envelopes: [{ envelopeId: 'env-1' }, { envelopeId: 'env-2' }] }),
    );
    const execution = await runIntegrationNode(
      'app.docusign',
      {
        operation: 'listEnvelopes',
        token: 'ds-token',
        accountId: 'acc 1',
        status: 'completed',
        fromDate: '2026-01-01T00:00:00Z',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://demo.docusign.net/restapi/v2.1/accounts/acc%201/envelopes');
    expect(url.searchParams.get('status')).toBe('completed');
    expect(url.searchParams.get('from_date')).toBe('2026-01-01T00:00:00Z');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.authorization).toBe('Bearer ds-token');
    expect(stepOutput(execution, 'app.docusign').output.main.map((item) => item.json.envelopeId)).toEqual([
      'env-1',
      'env-2',
    ]);
  });

  it('gets an envelope and uses a custom base URL', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ envelopeId: 'env-9', status: 'sent' }));
    const execution = await runIntegrationNode(
      'app.docusign',
      {
        operation: 'getEnvelope',
        token: 'ds-token',
        baseUrl: 'https://na4.docusign.net/restapi',
        accountId: 'acc-1',
        envelopeId: 'env-9',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].url).toBe('https://na4.docusign.net/restapi/v2.1/accounts/acc-1/envelopes/env-9');
    expect(stepOutput(execution, 'app.docusign').output.main[0].json.status).toBe('sent');
  });

  it('creates an envelope with a JSON body and resolves expressions', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ envelopeId: 'env-new', status: 'sent' }));
    const execution = await runIntegrationNode(
      'app.docusign',
      {
        operation: 'createEnvelope',
        token: 'ds-token',
        accountId: 'acc-1',
        emailSubject: 'Please sign for {{ $json.name }}',
        status: 'sent',
        templateId: 'tpl-1',
        templateRoles: '[{"roleName":"Signer","email":"ada@example.com","name":"Ada"}]',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      emailSubject: 'Please sign for Ada',
      status: 'sent',
      templateId: 'tpl-1',
      templateRoles: [{ roleName: 'Signer', email: 'ada@example.com', name: 'Ada' }],
    });
    expect(stepOutput(execution, 'app.docusign').output.main[0].json.envelopeId).toBe('env-new');
  });
});

describe('Dropbox Sign integration', () => {
  it('lists signature requests', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse({ signature_requests: [{ signature_request_id: 'sr-1' }] }),
    );
    const execution = await runIntegrationNode(
      'app.dropbox-sign',
      { operation: 'listSignatureRequests', token: 'hs-token', page: 2, pageSize: 10 },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.hellosign.com/v3/signature_request/list');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('page_size')).toBe('10');
    expect(calls[0].headers.authorization).toBe('Bearer hs-token');
    expect(stepOutput(execution, 'app.dropbox-sign').output.main[0].json.signature_request_id).toBe('sr-1');
  });

  it('gets a signature request and account', async () => {
    const list = captureFetch(() => jsonResponse({ signature_request: { signature_request_id: 'sr-9' } }));
    const got = await runIntegrationNode(
      'app.dropbox-sign',
      { operation: 'getSignatureRequest', token: 'hs-token', signatureRequestId: 'sr-9' },
      list.fetchImpl,
    );
    expect(got.status).toBe('success');
    expect(list.calls[0].url).toBe('https://api.hellosign.com/v3/signature_request/sr-9');

    const acct = captureFetch(() => jsonResponse({ account: { account_id: 'acc-2' } }));
    const ran = await runIntegrationNode(
      'app.dropbox-sign',
      { operation: 'getAccount', token: 'hs-token' },
      acct.fetchImpl,
    );
    expect(ran.status).toBe('success');
    expect(acct.calls[0].url).toBe('https://api.hellosign.com/v3/account');
    expect(stepOutput(ran, 'app.dropbox-sign').output.main[0].json.account_id).toBe('acc-2');
  });
});

describe('PandaDoc integration', () => {
  it('sends API-Key auth header and lists documents with filters', async () => {
    const { calls, fetchImpl } = captureFetch(() => jsonResponse({ results: [{ id: 'doc-1' }, { id: 'doc-2' }] }));
    const execution = await runIntegrationNode(
      'app.pandadoc',
      {
        operation: 'listDocuments',
        token: 'API-Key pd-key',
        status: 'document.sent',
        query: 'nda',
        count: 10,
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.pandadoc.com/public/v1/documents');
    expect(url.searchParams.get('status')).toBe('document.sent');
    expect(url.searchParams.get('q')).toBe('nda');
    expect(url.searchParams.get('count')).toBe('10');
    expect(calls[0].headers.authorization).toBe('API-Key pd-key');
    expect(stepOutput(execution, 'app.pandadoc').output.main.map((item) => item.json.id)).toEqual(['doc-1', 'doc-2']);
  });

  it('gets a document and lists templates', async () => {
    const doc = captureFetch(() => jsonResponse({ id: 'doc-9', status: 'document.completed' }));
    const got = await runIntegrationNode(
      'app.pandadoc',
      { operation: 'getDocument', token: 'API-Key pd-key', documentId: 'doc-9' },
      doc.fetchImpl,
    );
    expect(got.status).toBe('success');
    expect(doc.calls[0].url).toBe('https://api.pandadoc.com/public/v1/documents/doc-9');

    const tpl = captureFetch(() => jsonResponse({ results: [{ id: 'tpl-1', name: 'NDA' }] }));
    const listed = await runIntegrationNode(
      'app.pandadoc',
      { operation: 'listTemplates', token: 'API-Key pd-key', query: 'nda', count: 5 },
      tpl.fetchImpl,
    );
    expect(listed.status).toBe('success');
    const url = new URL(tpl.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.pandadoc.com/public/v1/templates');
    expect(url.searchParams.get('q')).toBe('nda');
    expect(stepOutput(listed, 'app.pandadoc').output.main[0].json.name).toBe('NDA');
  });
});

describe('SignNow integration', () => {
  it('lists documents with the limit applied', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse([{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }]),
    );
    const execution = await runIntegrationNode(
      'app.signnow',
      { operation: 'listDocuments', token: 'sn-token', limit: 2, offset: 0 },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.signnow.com/user/documents');
    expect(url.searchParams.get('limit')).toBe('2');
    expect(calls[0].headers.authorization).toBe('Bearer sn-token');
    expect(stepOutput(execution, 'app.signnow').output.main.map((item) => item.json.id)).toEqual(['d1', 'd2']);
  });

  it('gets a document and invites a signer', async () => {
    const doc = captureFetch(() => jsonResponse({ id: 'doc-7', document_name: 'Contract' }));
    const got = await runIntegrationNode(
      'app.signnow',
      { operation: 'getDocument', token: 'sn-token', documentId: 'doc-7' },
      doc.fetchImpl,
    );
    expect(got.status).toBe('success');
    expect(doc.calls[0].url).toBe('https://api.signnow.com/document/doc-7');

    const inv = captureFetch(() => jsonResponse({ id: 'invite-1', status: 'success' }));
    const sent = await runIntegrationNode(
      'app.signnow',
      {
        operation: 'inviteToSign',
        token: 'sn-token',
        documentId: 'doc-7',
        to: 'signer@example.com',
        from: 'sender@example.com',
        subject: 'Sign {{ $json.name }}',
        message: 'Please sign.',
      },
      inv.fetchImpl,
    );
    expect(sent.status).toBe('success');
    expect(inv.calls[0].method).toBe('POST');
    expect(inv.calls[0].url).toBe('https://api.signnow.com/document/doc-7/invite');
    expect(JSON.parse(inv.calls[0].body ?? '{}')).toEqual({
      to: 'signer@example.com',
      from: 'sender@example.com',
      subject: 'Sign Ada',
      message: 'Please sign.',
    });
  });
});

describe('Box integration', () => {
  it('lists folder items, gets a file, and searches', async () => {
    const list = captureFetch(() => jsonResponse({ entries: [{ id: 'f1', type: 'file' }] }));
    const listed = await runIntegrationNode(
      'app.box',
      { operation: 'listFolderItems', token: 'box-token', folderId: '0', limit: 10 },
      list.fetchImpl,
    );
    expect(listed.status).toBe('success');
    const url = new URL(list.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.box.com/2.0/folders/0/items');
    expect(url.searchParams.get('limit')).toBe('10');
    expect(list.calls[0].headers.authorization).toBe('Bearer box-token');
    expect(stepOutput(listed, 'app.box').output.main[0].json.id).toBe('f1');

    const file = captureFetch(() => jsonResponse({ id: 'f9', name: 'Report.pdf' }));
    const got = await runIntegrationNode(
      'app.box',
      { operation: 'getFile', token: 'box-token', fileId: 'f9' },
      file.fetchImpl,
    );
    expect(got.status).toBe('success');
    expect(file.calls[0].url).toBe('https://api.box.com/2.0/files/f9');

    const search = captureFetch(() => jsonResponse({ entries: [{ id: 's1' }] }));
    const found = await runIntegrationNode(
      'app.box',
      { operation: 'search', token: 'box-token', query: 'report', limit: 5 },
      search.fetchImpl,
    );
    expect(found.status).toBe('success');
    const searchUrl = new URL(search.calls[0].url);
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.box.com/2.0/search');
    expect(searchUrl.searchParams.get('query')).toBe('report');
    expect(stepOutput(found, 'app.box').output.main[0].json.id).toBe('s1');
  });
});

describe('Egnyte integration', () => {
  it('searches files, lists users, and lists groups with a custom domain URL', async () => {
    const base = { token: 'eg-token', egnyteUrl: 'https://acme.egnyte.com' };

    const search = captureFetch(() => jsonResponse({ results: [{ id: 'e1' }] }));
    const found = await runIntegrationNode(
      'app.egnyte',
      { ...base, operation: 'search', query: 'invoice', offset: 0, count: 5 },
      search.fetchImpl,
    );
    expect(found.status).toBe('success');
    const url = new URL(search.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://acme.egnyte.com/pubapi/v2/search');
    expect(url.searchParams.get('query')).toBe('invoice');
    expect(url.searchParams.get('count')).toBe('5');
    expect(search.calls[0].headers.authorization).toBe('Bearer eg-token');
    expect(stepOutput(found, 'app.egnyte').output.main[0].json.id).toBe('e1');

    const users = captureFetch(() => jsonResponse({ resources: [{ id: 'u1' }] }));
    const listed = await runIntegrationNode(
      'app.egnyte',
      { ...base, operation: 'listUsers', offset: 0, count: 10 },
      users.fetchImpl,
    );
    expect(listed.status).toBe('success');
    expect(users.calls[0].url).toBe('https://acme.egnyte.com/pubapi/v2/users?offset=0&count=10');

    const groups = captureFetch(() => jsonResponse({ resources: [{ id: 'g1' }] }));
    const ran = await runIntegrationNode(
      'app.egnyte',
      { ...base, operation: 'listGroups', offset: 0, count: 10 },
      groups.fetchImpl,
    );
    expect(ran.status).toBe('success');
    expect(groups.calls[0].url).toBe('https://acme.egnyte.com/pubapi/v2/groups?offset=0&count=10');
    expect(stepOutput(ran, 'app.egnyte').output.main[0].json.id).toBe('g1');
  });
});

describe('PDFMonkey integration', () => {
  it('lists documents, gets one, and reads the current user', async () => {
    const list = captureFetch(() => jsonResponse({ document_cards: [{ id: 'dc-1' }] }));
    const listed = await runIntegrationNode(
      'app.pdfmonkey',
      { operation: 'listDocuments', token: 'pm-key', page: 2 },
      list.fetchImpl,
    );
    expect(listed.status).toBe('success');
    const url = new URL(list.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://api.pdfmonkey.io/api/v1/document_cards');
    expect(url.searchParams.get('page[number]')).toBe('2');
    expect(list.calls[0].headers.authorization).toBe('Bearer pm-key');
    expect(stepOutput(listed, 'app.pdfmonkey').output.main[0].json.id).toBe('dc-1');

    const doc = captureFetch(() => jsonResponse({ document_card: { id: 'dc-9', status: 'success' } }));
    const got = await runIntegrationNode(
      'app.pdfmonkey',
      { operation: 'getDocument', token: 'pm-key', documentId: 'dc-9' },
      doc.fetchImpl,
    );
    expect(got.status).toBe('success');
    expect(doc.calls[0].url).toBe('https://api.pdfmonkey.io/api/v1/document_cards/dc-9');
    expect(stepOutput(got, 'app.pdfmonkey').output.main[0].json.status).toBe('success');

    const user = captureFetch(() => jsonResponse({ user: { id: 'usr-1' } }));
    const ran = await runIntegrationNode(
      'app.pdfmonkey',
      { operation: 'getCurrentUser', token: 'pm-key' },
      user.fetchImpl,
    );
    expect(ran.status).toBe('success');
    expect(user.calls[0].url).toBe('https://api.pdfmonkey.io/api/v1/current_user');
    expect(stepOutput(ran, 'app.pdfmonkey').output.main[0].json.id).toBe('usr-1');
  });
});

describe('DocuSeal integration', () => {
  it('sends X-Auth-Token and lists templates and submissions', async () => {
    const base = { token: 'ds-key', serverUrl: 'https://sign.example.test' };

    const templates = captureFetch(() => jsonResponse({ data: [{ id: 1, name: 'NDA' }] }));
    const tpl = await runIntegrationNode(
      'app.docuseal',
      { ...base, operation: 'listTemplates', query: 'nda' },
      templates.fetchImpl,
    );
    expect(tpl.status).toBe('success');
    const url = new URL(templates.calls[0].url);
    expect(url.origin + url.pathname).toBe('https://sign.example.test/templates');
    expect(url.searchParams.get('q')).toBe('nda');
    expect(templates.calls[0].headers['x-auth-token']).toBe('ds-key');
    expect(stepOutput(tpl, 'app.docuseal').output.main[0].json.name).toBe('NDA');

    const submissions = captureFetch(() => jsonResponse({ data: [{ id: 7, status: 'pending' }] }));
    const subs = await runIntegrationNode(
      'app.docuseal',
      { ...base, operation: 'listSubmissions', status: 'pending', query: 'ada' },
      submissions.fetchImpl,
    );
    expect(subs.status).toBe('success');
    const subUrl = new URL(submissions.calls[0].url);
    expect(subUrl.origin + subUrl.pathname).toBe('https://sign.example.test/submissions');
    expect(subUrl.searchParams.get('status')).toBe('pending');
    expect(subUrl.searchParams.get('q')).toBe('ada');
    expect(stepOutput(subs, 'app.docuseal').output.main[0].json.status).toBe('pending');
  });

  it('creates a submission with numeric template ID and JSON submitters', async () => {
    const { calls, fetchImpl } = captureFetch(() =>
      jsonResponse([{ id: 11, status: 'pending', submitters: [{ email: 'ada@example.com' }] }]),
    );
    const execution = await runIntegrationNode(
      'app.docuseal',
      {
        operation: 'createSubmission',
        token: 'ds-key',
        serverUrl: 'https://sign.example.test',
        templateId: '1000001',
        submitters: '[{"role":"First Party","email":"ada@example.com"}]',
        sendEmail: 'true',
      },
      fetchImpl,
    );
    expect(execution.status).toBe('success');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://sign.example.test/submissions');
    expect(calls[0].headers['x-auth-token']).toBe('ds-key');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({
      template_id: 1000001,
      send_email: true,
      submitters: [{ role: 'First Party', email: 'ada@example.com' }],
    });
    const created = stepOutput(execution, 'app.docuseal').output.main[0].json as { data: { id: number }[] };
    expect(created.data[0].id).toBe(11);
  });
});
