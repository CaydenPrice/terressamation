import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InputError, Store } from '../server/store';
import { instantiateTemplate, getTemplate, blankWorkflow } from '../shared/templates';
import type { Execution, ExecutionMode } from '../shared/types';

let dir: string;
let store: Store;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-store-'));
  store = new Store(dir);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function makeExecution(
  id: string,
  overrides: { workflowId?: string; status?: 'success' | 'error'; mode?: ExecutionMode; startedAt?: string } = {},
): Execution {
  const startedAt = overrides.startedAt ?? '2026-12-31T10:00:00.000Z';
  return {
    id,
    workflowId: overrides.workflowId ?? 'wf_a',
    workflowName: 'Test workflow',
    mode: overrides.mode ?? 'manual',
    status: overrides.status ?? 'success',
    startedAt,
    finishedAt: startedAt,
    durationMs: 12,
    steps: [
      {
        nodeId: 'n1',
        nodeName: 'Set greeting',
        nodeType: 'core.set',
        status: 'success',
        startedAt,
        finishedAt: startedAt,
        durationMs: 4,
        input: [{ json: { message: 'hello world' } }],
        output: { main: [{ json: { message: 'hello world', greeting: 'Hi there' } }] },
      },
    ],
    output: [{ json: { greeting: 'Hi there', status: 'qualified' } }],
    triggerNodeId: 'n0',
  };
}

describe('workflow storage', () => {
  it('creates, saves, persists, duplicates and deletes workflows', () => {
    const created = store.createWorkflow(blankWorkflow('wf_test'));
    expect(created.id).toBe('wf_test');
    expect(created.nodes).toHaveLength(1);
    expect(created.nodes[0].type).toBe('trigger.manual');
    expect(created.active).toBe(false);
    expect(store.listWorkflows()).toHaveLength(1);

    const saved = store.saveWorkflow('wf_test', {
      name: 'Renamed flow',
      description: 'A test',
      active: true,
      settings: { errorMode: 'continue' },
    });
    expect(saved?.name).toBe('Renamed flow');
    expect(saved?.active).toBe(true);
    expect(saved?.settings.errorMode).toBe('continue');
    expect(saved!.updatedAt > created.updatedAt).toBe(true);

    // A fresh Store instance reads the same data from disk.
    const reopened = new Store(dir);
    expect(reopened.getWorkflow('wf_test')?.name).toBe('Renamed flow');

    const duplicate = store.duplicateWorkflow('wf_test')!;
    expect(duplicate.id).not.toBe('wf_test');
    expect(duplicate.name).toBe('Renamed flow copy');
    expect(duplicate.active).toBe(false);
    expect(duplicate.nodes[0].id).not.toBe(created.nodes[0].id);
    if (duplicate.edges[0]) expect(duplicate.edges[0].source).toBe(duplicate.nodes[0].id);
    expect(store.listWorkflows()).toHaveLength(2);

    expect(store.deleteWorkflow('wf_test')).toBe(true);
    expect(store.getWorkflow('wf_test')).toBeUndefined();
    expect(store.deleteWorkflow('wf_test')).toBe(false);
  });

  it('does not reuse an existing workflow id', () => {
    store.createWorkflow(blankWorkflow('wf_same'));
    const second = store.createWorkflow(blankWorkflow('wf_same'));
    expect(second.id).not.toBe('wf_same');
    expect(store.listWorkflows()).toHaveLength(2);
  });

  it('normalizes nodes, merges defaults and repairs handles', () => {
    const created = store.createWorkflow({
      id: 'wf_norm',
      name: 'Normalize me',
      nodes: [
        { id: 'a', type: 'trigger.manual', name: 'Start', position: { x: 10, y: 20 }, config: {} },
        { id: 'b', type: 'core.merge', name: 'Join', position: { x: 310, y: 20 }, config: {} },
        { id: 'c', type: 'core.set', name: 'Set', position: { x: 610, y: 20 }, config: {} },
        { id: 'a', type: 'core.noop.not.real', name: 'Dup', position: { x: 0, y: 0 }, config: {} },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b', sourceHandle: 'nope', targetHandle: 'nope' },
        { id: 'e2', source: 'a', target: 'b', sourceHandle: 'main', targetHandle: 'input2' },
        { id: 'e3', source: 'a', target: 'missing' },
        { id: 'e4', source: 'b', target: 'b' },
      ],
    });
    expect(created.nodes).toHaveLength(4);
    expect(new Set(created.nodes.map((n) => n.id)).size).toBe(4);
    expect(created.nodes[0].config.samplePayload).toContain('Hello Terressamation');
    expect(created.edges).toHaveLength(2);
    expect(created.edges[0].sourceHandle).toBe('main');
    expect(created.edges[0].targetHandle).toBe('input1');
    expect(created.edges[1].targetHandle).toBe('input2');
    expect(created.settings.errorMode).toBe('stop');
    expect(created.tags).toEqual([]);
  });

  it('creates workflows from templates with their nodes and edges', () => {
    const template = getTemplate('support-triage')!;
    const workflow = store.createWorkflow(instantiateTemplate(template, 'wf_support'));
    expect(workflow.name).toBe('Support Ticket Triage');
    expect(workflow.nodes).toHaveLength(template.nodes.length);
    expect(workflow.edges).toHaveLength(template.edges.length);
    const switchNode = workflow.nodes.find((n) => n.type === 'logic.switch')!;
    expect(switchNode.config.case1).toBe('urgent');
    expect(workflow.edges.filter((e) => e.source === switchNode.id).map((e) => e.sourceHandle).sort()).toEqual([
      'case1',
      'case2',
      'case3',
      'fallback',
    ]);
  });
});

describe('credential vault', () => {
  it('encrypts secrets, returns metadata only, and decrypts after reload', () => {
    const meta = store.addCredential({
      name: '  Work OpenAI  ',
      type: 'ai-openai',
      data: { apiKey: 'sk-super-secret-1234', baseUrl: 'https://api.example.com/v1/' },
    });
    expect(meta.name).toBe('Work OpenAI');
    expect(meta.hint).toBe('••••1234');
    expect(meta.type).toBe('ai-openai');
    expect(JSON.stringify(meta)).not.toContain('sk-super-secret');

    const rawFile = fs.readFileSync(path.join(dir, 'credentials.json'), 'utf8');
    expect(rawFile).not.toContain('sk-super-secret-1234');

    expect(store.listCredentials()).toHaveLength(1);
    expect(JSON.stringify(store.listCredentials())).not.toContain('sk-super-secret');

    const reopened = new Store(dir);
    const secret = reopened.getCredentialSecret(meta.id)!;
    expect(secret.data.apiKey).toBe('sk-super-secret-1234');
    expect(secret.data.baseUrl).toBe('https://api.example.com/v1');
    expect(reopened.getCredentialSecrets()[meta.id].data.apiKey).toBe('sk-super-secret-1234');
    expect(fs.existsSync(path.join(dir, 'secret.key'))).toBe(true);
  });

  it('validates credential input', () => {
    expect(() => store.addCredential({ name: '', type: 'ai-openai', data: { apiKey: 'x' } })).toThrow(InputError);
    expect(() => store.addCredential({ name: 'Bad', type: 'nope', data: {} })).toThrow(InputError);
    expect(() => store.addCredential({ name: 'No key', type: 'ai-openai', data: {} })).toThrow(/API key/);
    expect(() =>
      store.addCredential({ name: 'Bad url', type: 'ai-openai', data: { apiKey: 'x', baseUrl: 'ftp://x' } }),
    ).toThrow(/Base URL/);
    expect(() => store.addCredential({ name: 'No headers', type: 'http', data: { headers: {} } })).toThrow(
      /at least one header/,
    );
    expect(() =>
      store.addCredential({ name: 'Bad header', type: 'http', data: { headers: { 'X-Test': 5 } } }),
    ).toThrow(/text value/);
  });

  it('stores ollama and http credentials with safe hints', () => {
    const ollama = store.addCredential({
      name: 'Local Ollama',
      type: 'ai-ollama',
      data: { baseUrl: 'http://127.0.0.1:11434/' },
    });
    expect(ollama.hint).toBe('http://127.0.0.1:11434');
    const plain = store.addCredential({ name: 'Default Ollama', type: 'ai-ollama', data: {} });
    expect(plain.hint).toBe('http://127.0.0.1:11434');

    const http = store.addCredential({
      name: 'API token',
      type: 'http',
      data: { headers: { Authorization: 'Bearer top-secret-token', 'X-Env': 'test' } },
    });
    expect(http.hint).toBe('2 headers');
    expect(store.getCredentialSecret(http.id)?.data.headers?.Authorization).toBe('Bearer top-secret-token');
    expect(fs.readFileSync(path.join(dir, 'credentials.json'), 'utf8')).not.toContain('top-secret-token');

    expect(store.deleteCredential(http.id)).toBe(true);
    expect(store.deleteCredential(http.id)).toBe(false);
    expect(store.listCredentials()).toHaveLength(2);
  });
});

describe('execution history', () => {
  it('stores executions and filters by workflow, status, mode, search and limit', () => {
    store.addExecution(makeExecution('exec_1', { workflowId: 'wf_a', startedAt: '2026-12-31T10:00:00.000Z' }));
    store.addExecution(
      makeExecution('exec_2', {
        workflowId: 'wf_b',
        status: 'error',
        mode: 'webhook',
        startedAt: '2026-12-31T11:00:00.000Z',
      }),
    );
    store.addExecution(
      makeExecution('exec_3', {
        workflowId: 'wf_a',
        mode: 'schedule',
        startedAt: '2026-12-31T12:00:00.000Z',
      }),
    );
    // Give exec_2 a unique error payload for search.
    const second = store.getExecution('exec_2')!;
    second.error = 'Boom: unique-needle-message';
    second.steps[0].nodeName = 'Special Step';
    store.addExecution(second);

    const all = store.listExecutions();
    expect(all.map((e) => e.id)).toEqual(['exec_3', 'exec_2', 'exec_1']);
    expect(all[0]).not.toHaveProperty('steps');
    expect(all[0].stepCount).toBe(1);

    expect(store.listExecutions({ workflowId: 'wf_a' }).map((e) => e.id)).toEqual(['exec_3', 'exec_1']);
    expect(store.listExecutions({ status: 'error' }).map((e) => e.id)).toEqual(['exec_2']);
    expect(store.listExecutions({ mode: 'schedule' }).map((e) => e.id)).toEqual(['exec_3']);
    expect(store.listExecutions({ q: 'unique-needle' }).map((e) => e.id)).toEqual(['exec_2']);
    expect(store.listExecutions({ q: 'special step' }).map((e) => e.id)).toEqual(['exec_2']);
    expect(store.listExecutions({ q: 'HI THERE' }).map((e) => e.id)).toEqual(['exec_3', 'exec_2', 'exec_1']);
    expect(store.listExecutions({ limit: 1 })).toHaveLength(1);

    const reopened = new Store(dir);
    expect(reopened.getExecution('exec_2')?.error).toBe('Boom: unique-needle-message');

    // Deleting a workflow clears its executions only.
    store.createWorkflow(blankWorkflow('wf_a'));
    store.deleteWorkflow('wf_a');
    expect(store.listExecutions().map((e) => e.id)).toEqual(['exec_2']);

    store.clearExecutions('wf_b');
    expect(store.listExecutions()).toHaveLength(0);
  });

  it('caps stored executions at 500 and persists schedule state', () => {
    for (let i = 0; i < 505; i += 1) {
      store.addExecution(makeExecution(`exec_${i}`, { startedAt: new Date(1_700_000_000_000 + i * 1000).toISOString() }));
    }
    expect(store.listExecutions({ limit: 200 })).toHaveLength(200);
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'executions.json'), 'utf8')) as {
      executions: Execution[];
    };
    expect(raw.executions).toHaveLength(500);

    store.setScheduleState({ 'wf:node': '2026-12-31T10:00:00.000Z' });
    const reopened = new Store(dir);
    expect(reopened.getScheduleState()).toEqual({ 'wf:node': '2026-12-31T10:00:00.000Z' });
  });
});
