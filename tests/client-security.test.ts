import { describe, expect, it } from 'vitest';
import { BrowserBackend, BrowserRequestError } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { safeExternalUrl } from '../src/lib/sponsors';
import { isPublicPath } from '../src/lib/publicPaths';
import type { Execution, Workflow, WorkflowNode } from '../shared/types';

function makeBackend() {
  const storage = memoryStorage();
  return { storage, backend: new BrowserBackend(storage) };
}

async function createActiveWorkflow(
  backend: BrowserBackend,
  name: string,
  nodes: WorkflowNode[],
  edges: Workflow['edges'] = [],
): Promise<Workflow> {
  const created = (await backend.request('POST', '/api/workflows', {
    name,
    workflow: { nodes, edges },
  })) as { workflow: Workflow };
  const saved = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, { active: true })) as {
    workflow: Workflow;
  };
  return saved.workflow;
}

async function rejection(promise: Promise<unknown>): Promise<BrowserRequestError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof BrowserRequestError) return err;
    throw err;
  }
  throw new Error('Expected the request to fail.');
}

function failingCode(secret: string): WorkflowNode {
  return {
    id: 'code',
    type: 'core.code',
    name: 'Fail',
    position: { x: 240, y: 0 },
    config: { code: `throw new Error(${JSON.stringify(secret)});` },
  };
}

describe('browser local trigger redaction and public error safety', () => {
  it('redacts secret-looking webhook query values before saving the run', async () => {
    const { backend } = makeBackend();
    await createActiveWorkflow(
      backend,
      'Query hook',
      [
        {
          id: 'hook',
          type: 'trigger.webhook',
          name: 'Hook',
          position: { x: 0, y: 0 },
          config: { path: 'query-hook', method: 'GET', auth: 'none' },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Mark',
          position: { x: 240, y: 0 },
          config: { fields: [{ name: 'seen', value: 'yes' }] },
        },
      ],
      [{ id: 'e1', source: 'hook', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
    );

    const response = (await backend.request(
      'GET',
      '/api/webhooks/query-hook?source=newsletter&key=AIzaSySECRET123&access_key=AKSECRET&api_key=OTHER456&signature=sigsecret&pwd=pw123&passwd=pass123&code=authcode&token=tok789',
    )) as { ok: boolean; executionId: string };
    expect(response.ok).toBe(true);

    const detail = (await backend.request('GET', `/api/executions/${response.executionId}`)) as { execution: Execution };
    const query = detail.execution.steps[0]?.output?.main?.[0]?.json as { query?: Record<string, string> };
    expect(query.query).toEqual({
      source: 'newsletter',
      key: '[redacted]',
      access_key: '[redacted]',
      api_key: '[redacted]',
      signature: '[redacted]',
      pwd: '[redacted]',
      passwd: '[redacted]',
      code: '[redacted]',
      token: '[redacted]',
    });
    const saved = JSON.stringify(detail.execution);
    for (const secret of ['AIzaSySECRET123', 'AKSECRET', 'OTHER456', 'sigsecret', 'pw123', 'pass123', 'authcode', 'tok789']) {
      expect(saved).not.toContain(secret);
    }
  });

  it('redacts secret-looking form query values before saving the run', async () => {
    const { backend } = makeBackend();
    await createActiveWorkflow(
      backend,
      'Query form',
      [
        {
          id: 'form',
          type: 'trigger.form',
          name: 'Form',
          position: { x: 0, y: 0 },
          config: {
            path: 'query-form',
            title: 'Query form',
            fields: [{ name: 'email', label: 'Email', type: 'email', required: true }],
          },
        },
        {
          id: 'set',
          type: 'core.set',
          name: 'Save',
          position: { x: 240, y: 0 },
          config: { fields: [{ name: 'saved', value: 'yes' }] },
        },
      ],
      [{ id: 'e1', source: 'form', sourceHandle: 'main', target: 'set', targetHandle: 'main' }],
    );

    const submitted = (await backend.request(
      'POST',
      '/api/forms/query-form?key=FORMSECRET&credential=credsecret&source=page',
      { email: 'a@example.com' },
    )) as { ok: boolean; executionId: string };
    expect(submitted.ok).toBe(true);

    const detail = (await backend.request('GET', `/api/executions/${submitted.executionId}`)) as { execution: Execution };
    const query = detail.execution.steps[0]?.output?.main?.[0]?.json as { query?: Record<string, string> };
    expect(query.query).toEqual({ key: '[redacted]', credential: '[redacted]', source: 'page' });
    const saved = JSON.stringify(detail.execution);
    expect(saved).not.toContain('FORMSECRET');
    expect(saved).not.toContain('credsecret');
  });

  it('returns generic errors with an execution id for failed webhook, form, and chat runs', async () => {
    const { backend } = makeBackend();
    const webhookSecret = 'INTERNAL_WEBHOOK_SECRET tok_live_hook';
    const formSecret = 'INTERNAL_FORM_SECRET tok_live_form';
    const chatSecret = 'INTERNAL_CHAT_SECRET tok_live_chat';

    await createActiveWorkflow(
      backend,
      'Leaky hook',
      [
        { id: 'hook', type: 'trigger.webhook', name: 'Hook', position: { x: 0, y: 0 }, config: { path: 'leak-hook', method: 'POST', auth: 'none' } },
        failingCode(webhookSecret),
      ],
      [{ id: 'e1', source: 'hook', target: 'code' }],
    );
    await createActiveWorkflow(
      backend,
      'Leaky form',
      [
        {
          id: 'form',
          type: 'trigger.form',
          name: 'Form',
          position: { x: 0, y: 0 },
          config: {
            path: 'leak-form',
            title: 'Leak form',
            fields: [{ name: 'message', label: 'Message', type: 'text', required: true }],
          },
        },
        failingCode(formSecret),
      ],
      [{ id: 'e1', source: 'form', target: 'code' }],
    );
    await createActiveWorkflow(
      backend,
      'Leaky chat',
      [
        { id: 'chat', type: 'trigger.chat', name: 'Chat', position: { x: 0, y: 0 }, config: { path: 'leak-chat', title: 'Leak chat', greeting: 'Hi' } },
        failingCode(chatSecret),
      ],
      [{ id: 'e1', source: 'chat', target: 'code' }],
    );

    const hookErr = await rejection(backend.request('POST', '/api/webhooks/leak-hook', { ping: true }));
    expect(hookErr.status).toBe(500);
    expect(hookErr.message).toBe('The webhook workflow failed.');
    expect(hookErr.message).not.toContain('INTERNAL_WEBHOOK_SECRET');
    expect(hookErr.executionId).toBeTruthy();
    const hookRun = (await backend.request('GET', `/api/executions/${hookErr.executionId}`)) as { execution: Execution };
    expect(hookRun.execution.status).toBe('error');
    expect(JSON.stringify(hookRun.execution)).toContain('INTERNAL_WEBHOOK_SECRET');

    const formErr = await rejection(backend.request('POST', '/api/forms/leak-form', { message: 'hello' }));
    expect(formErr.status).toBe(500);
    expect(formErr.message).toBe('The form could not be processed.');
    expect(formErr.message).not.toContain('INTERNAL_FORM_SECRET');
    expect(formErr.executionId).toBeTruthy();
    const formRun = (await backend.request('GET', `/api/executions/${formErr.executionId}`)) as { execution: Execution };
    expect(formRun.execution.status).toBe('error');
    expect(JSON.stringify(formRun.execution)).toContain('INTERNAL_FORM_SECRET');

    const chatErr = await rejection(backend.request('POST', '/api/chat/leak-chat', { message: 'hello' }));
    expect(chatErr.status).toBe(500);
    expect(chatErr.message).toBe('The chat workflow failed.');
    expect(chatErr.message).not.toContain('INTERNAL_CHAT_SECRET');
    expect(chatErr.executionId).toBeTruthy();
    const chatRun = (await backend.request('GET', `/api/executions/${chatErr.executionId}`)) as { execution: Execution };
    expect(chatRun.execution.status).toBe('error');
    expect(JSON.stringify(chatRun.execution)).toContain('INTERNAL_CHAT_SECRET');
  });
});

describe('public routes on a locked server', () => {
  it('keeps legal, sponsors, form, and chat pages public and locks the studio', () => {
    for (const route of ['/privacy', '/terms', '/cookies', '/accessibility', '/licenses', '/sponsors']) {
      expect(isPublicPath(route), route).toBe(true);
      expect(isPublicPath(`${route}/`), `${route}/`).toBe(true);
    }
    expect(isPublicPath('/forms/contact')).toBe(true);
    expect(isPublicPath('/chat/helper')).toBe(true);
    for (const route of ['/', '/templates', '/connections', '/developers', '/workflows/wf_1', '/privacyx', '/api/workflows']) {
      expect(isPublicPath(route), route).toBe(false);
    }
  });
});

describe('safeExternalUrl sponsor link guard', () => {
  it('accepts http and https links and trims whitespace', () => {
    expect(safeExternalUrl('https://acme.example/sponsor')).toBe('https://acme.example/sponsor');
    expect(safeExternalUrl('  http://acme.example  ')).toBe('http://acme.example');
  });

  it('rejects script, data, credential, and malformed links', () => {
    for (const bad of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      '//evil.example/path',
      'https://user:pass@evil.example/',
      'not a url',
      '',
      '   ',
      null,
      undefined,
    ]) {
      expect(safeExternalUrl(bad)).toBeUndefined();
    }
  });
});
