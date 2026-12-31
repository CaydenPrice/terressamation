import { createHash as nodeCreateHash, createHmac as nodeCreateHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createHash, createHmac, randomUUID } from '../src/lib/browser/crypto';
import { BrowserBackend, BROWSER_EDITION_VERSION } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import type {
  ApiKeyCreated,
  ApiKeyMeta,
  CredentialMeta,
  Execution,
  ExecutionSummary,
  Variable,
  Workflow,
  WorkflowVersionSummary,
} from '../shared/types';

describe('browser crypto stand-in', () => {
  const samples = ['', 'hello', 'Terressamation — free AI automations', 'a'.repeat(1000), 'ünïcødé ✓', '<tag>&"quote"'];
  const algorithms = ['md5', 'sha1', 'sha256', 'sha512'] as const;

  for (const algorithm of algorithms) {
    it(`${algorithm} hashes match node:crypto`, () => {
      for (const sample of samples) {
        for (const encoding of ['hex', 'base64'] as const) {
          expect(createHash(algorithm).update(sample).digest(encoding)).toBe(
            nodeCreateHash(algorithm).update(sample).digest(encoding),
          );
        }
      }
    });

    it(`${algorithm} HMAC matches node:crypto`, () => {
      for (const sample of samples) {
        expect(createHmac(algorithm, 'secret-key').update(sample).digest('hex')).toBe(
          nodeCreateHmac(algorithm, 'secret-key').update(sample).digest('hex'),
        );
      }
      expect(createHmac(algorithm, 'k'.repeat(200)).update('long key').digest('base64')).toBe(
        nodeCreateHmac(algorithm, 'k'.repeat(200)).update('long key').digest('base64'),
      );
    });
  }

  it('builds UUIDs', () => {
    const id = randomUUID();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('browser backend', () => {
  function makeBackend() {
    const storage = memoryStorage();
    return { storage, backend: new BrowserBackend(storage) };
  }

  it('reports health and an unlocked session without a server', async () => {
    const { backend } = makeBackend();
    await expect(backend.request('GET', '/api/health')).resolves.toMatchObject({
      ok: true,
      service: 'terressamation',
      version: BROWSER_EDITION_VERSION,
    });
    await expect(backend.request('GET', '/api/session')).resolves.toEqual({ locked: false, unlocked: true });
  });

  it('seeds example workflows and real Demo AI runs on first load', async () => {
    const { backend } = makeBackend();
    const { workflows } = (await backend.request('GET', '/api/workflows')) as { workflows: Workflow[] };
    expect(workflows.map((w) => w.name).sort()).toEqual(['AI Lead Qualifier', 'Daily Signal', 'Support Ticket Triage']);
    const { executions } = (await backend.request('GET', '/api/executions')) as { executions: ExecutionSummary[] };
    expect(executions.length).toBeGreaterThanOrEqual(2);
    expect(executions.every((e) => e.status === 'success')).toBe(true);
    const detail = (await backend.request('GET', `/api/executions/${executions[0].id}`)) as { execution: Execution };
    expect(detail.execution.steps.length).toBeGreaterThan(0);
  });

  it('creates a workflow from a template, runs it, and stores version history', async () => {
    const { backend } = makeBackend();
    const created = (await backend.request('POST', '/api/workflows', { templateId: 'review-responder' })) as {
      workflow: Workflow;
    };
    expect(created.workflow.nodes.length).toBeGreaterThan(2);

    const run = (await backend.request('POST', `/api/workflows/${created.workflow.id}/run`, {})) as {
      execution: Execution;
    };
    expect(run.execution.status).toBe('success');
    expect(run.execution.steps.some((s) => s.status === 'success')).toBe(true);
    expect(run.execution.steps.every((s) => s.status !== 'error')).toBe(true);
    expect(run.execution.output.length).toBeGreaterThan(0);

    const saved = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, {
      description: 'Edited in the browser edition',
    })) as { workflow: Workflow };
    expect(saved.workflow.description).toBe('Edited in the browser edition');

    const versions = (await backend.request('GET', `/api/workflows/${created.workflow.id}/versions`)) as {
      versions: WorkflowVersionSummary[];
    };
    expect(versions.versions.length).toBeGreaterThanOrEqual(1);

    const restored = (await backend.request(
      'POST',
      `/api/workflows/${created.workflow.id}/versions/${versions.versions[0].id}/restore`,
      {},
    )) as { workflow: Workflow };
    expect(restored.workflow.description).toBe(created.workflow.description);
  });

  it('retries a run and deletes a workflow with its runs', async () => {
    const { backend } = makeBackend();
    const created = (await backend.request('POST', '/api/workflows', { templateId: 'lead-qualifier' })) as {
      workflow: Workflow;
    };
    const run = (await backend.request('POST', `/api/workflows/${created.workflow.id}/run`, {})) as {
      execution: Execution;
    };
    const retried = (await backend.request('POST', `/api/executions/${run.execution.id}/retry`, {})) as {
      execution: Execution;
    };
    expect(retried.execution.retriedFrom).toBe(run.execution.id);
    await backend.request('DELETE', `/api/workflows/${created.workflow.id}`);
    const { executions } = (await backend.request('GET', `/api/executions?workflowId=${created.workflow.id}`)) as {
      executions: ExecutionSummary[];
    };
    expect(executions).toEqual([]);
  });

  it('stores variables and rejects invalid names', async () => {
    const { backend } = makeBackend();
    const saved = (await backend.request('POST', '/api/variables', { name: 'COMPANY_NAME', value: 'Terressa' })) as {
      variable: Variable;
    };
    expect(saved.variable.name).toBe('COMPANY_NAME');
    const updated = (await backend.request('PUT', `/api/variables/${saved.variable.id}`, {
      name: 'COMPANY_NAME',
      value: 'Terressamation',
    })) as { variable: Variable };
    expect(updated.variable.value).toBe('Terressamation');
    await expect(backend.request('POST', '/api/variables', { name: '9bad', value: 'x' })).rejects.toMatchObject({
      status: 400,
    });
    const { variables } = (await backend.request('GET', '/api/variables')) as { variables: Variable[] };
    expect(variables).toHaveLength(1);
    await backend.request('DELETE', `/api/variables/${saved.variable.id}`);
    const after = (await backend.request('GET', '/api/variables')) as { variables: Variable[] };
    expect(after.variables).toHaveLength(0);
  });

  it('keeps saved connections and local API keys in this browser only', async () => {
    const { storage, backend } = makeBackend();
    await expect(backend.request('GET', '/api/credentials')).resolves.toEqual({ credentials: [] });
    const created = (await backend.request('POST', '/api/credentials', {
      name: 'Model key',
      type: 'ai-openai',
      data: { apiKey: 'sk-local-secret-1234' },
    })) as { credential: CredentialMeta };
    expect(created.credential.hint).toBe('••••1234');
    const listed = (await backend.request('GET', '/api/credentials')) as { credentials: CredentialMeta[] };
    expect(listed.credentials).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain('sk-local-secret');
    expect(storage.getItem('terressamation.browser.v1') ?? '').toContain('Model key');
    await expect(
      backend.request('POST', '/api/credentials', { name: 'Bad', type: 'ai-openai', data: {} }),
    ).rejects.toMatchObject({ status: 400 });

    const key = (await backend.request('POST', '/api/api-keys', { name: 'Local script' })) as ApiKeyCreated;
    expect(key.key).toMatch(/^trm_/);
    expect(storage.getItem('terressamation.browser.v1') ?? '').not.toContain(key.key);
    const keys = (await backend.request('GET', '/api/api-keys')) as { keys: ApiKeyMeta[] };
    expect(keys.keys.map((item) => item.name)).toEqual(['Local script']);
    await backend.request('DELETE', `/api/api-keys/${key.meta.id}`);
    expect(((await backend.request('GET', '/api/api-keys')) as { keys: ApiKeyMeta[] }).keys).toEqual([]);
  });

  it('persists data in storage between loads', async () => {
    const { storage, backend } = makeBackend();
    const created = (await backend.request('POST', '/api/workflows', { name: 'Saved flow' })) as { workflow: Workflow };
    const second = new BrowserBackend(storage);
    const fetched = (await second.request('GET', `/api/workflows/${created.workflow.id}`)) as { workflow: Workflow };
    expect(fetched.workflow.name).toBe('Saved flow');
  });

  it('serves published forms from the local store', async () => {
    const { backend } = makeBackend();
    // Seed data has no form workflow, so add one from a template and publish it.
    const created = (await backend.request('POST', '/api/workflows', { templateId: 'feedback-intake' })) as {
      workflow: Workflow;
    };
    expect(created.workflow.id).toBeTruthy();
    await backend.request('PUT', `/api/workflows/${created.workflow.id}`, { active: true });
    const formNode = created.workflow.nodes.find((n) => n.type === 'trigger.form');
    expect(formNode).toBeTruthy();
    const path = String(formNode?.config.path ?? '').trim();
    if (path) {
      const form = (await backend.request('GET', `/api/forms/${encodeURIComponent(path)}`)) as {
        form: { workflowName: string; fields: unknown[] };
      };
      expect(form.form.workflowName).toBe(created.workflow.name);
      expect(form.form.fields.length).toBeGreaterThan(0);
    }
  });
});
