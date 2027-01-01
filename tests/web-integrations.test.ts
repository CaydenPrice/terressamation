import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserBackend } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import { INTEGRATIONS, getIntegrationDef } from '../shared/integrations/index';
import { getNodeType } from '../shared/catalog';
import type { Execution, Workflow, WorkflowNode } from '../shared/types';

/**
 * These tests run every app integration through the browser edition backend,
 * the same code path the static web app uses. Outbound fetch is stubbed so no
 * real network calls happen.
 */

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function sampleValue(key: string): string {
  if (/(?:^id$|Id$|_id$)/.test(key)) return '1';
  if (/url$/i.test(key)) return 'https://example.test';
  if (/token|key|secret/i.test(key)) return 'test-token';
  if (/username/i.test(key)) return 'user';
  if (/password/i.test(key)) return 'pass';
  return 'sample';
}

describe('browser edition app integrations', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs every integration operation through the browser backend', async () => {
    const calls: string[] = [];
    const mockFetch = (async (input: unknown) => {
      calls.push(String(input));
      return jsonResponse({ ok: true, data: [], results: [], items: [], records: [] });
    }) as typeof fetch;
    vi.stubGlobal('fetch', mockFetch);

    const backend = new BrowserBackend(memoryStorage());
    const failures: string[] = [];

    for (const integration of INTEGRATIONS) {
      // iCloud Calendar uses CalDAV XML discovery, which needs its own multi-step
      // server responses; it has dedicated tests in tests/integrations.test.ts.
      if (integration.id === 'icloud-calendar') continue;
      const def = getNodeType(`app.${integration.id}`);
      if (!def) {
        failures.push(`${integration.id}: missing catalog node`);
        continue;
      }
      for (const operation of integration.operations) {
        const config: Record<string, unknown> = structuredClone(def.defaults);
        config.operation = operation.id;
        const def2 = getIntegrationDef(integration.id)!;
        if (def2.baseUrlField) config[def2.baseUrlField.key] = 'https://example.test';
        for (const key of Object.keys(def2.baseUrlFields ?? {})) config[key] = 'example';
        const pathFields = operation.pathFields ?? {};
        const valueFor = (key: string): string => {
          const fieldDef = def.fields.find((entry) => entry.key === key);
          if (fieldDef?.type === 'number') return '1';
          if (fieldDef?.type === 'json') return '{}';
          return sampleValue(key);
        };
        for (const match of operation.path.matchAll(/\{(\w+)\}/g)) {
          const fieldKey = pathFields[match[1]] ?? match[1];
          config[fieldKey] = valueFor(fieldKey);
        }
        if (def2.auth.kind === 'bearer' || def2.auth.kind === 'header') {
          config.token = 'test-token';
        }
        if (def2.auth.kind === 'basic') {
          config.username = 'user';
          config.password = 'pass';
        }
        for (const field of def.fields) {
          if (field.required && (config[field.key] === '' || config[field.key] === undefined)) {
            config[field.key] = valueFor(field.key);
          }
          if (field.type === 'json' && (config[field.key] === '' || config[field.key] === undefined)) {
            config[field.key] = '{}';
          }
        }

        const trigger: WorkflowNode = {
          id: 'start',
          type: 'trigger.manual',
          name: 'Start',
          position: { x: 0, y: 0 },
          config: { samplePayload: '{"message":"hello","name":"Ada"}' },
        };
        const action: WorkflowNode = {
          id: 'action',
          type: `app.${integration.id}`,
          name: def.label,
          position: { x: 260, y: 0 },
          config,
        };
        try {
          const created = (await backend.request('POST', '/api/workflows', {
            name: `web ${integration.id} ${operation.id}`,
            workflow: { nodes: [trigger, action], edges: [{ id: 'e1', source: 'start', target: 'action', sourceHandle: 'main', targetHandle: 'main' }] },
          })) as { workflow: Workflow };
          const run = (await backend.request('POST', `/api/workflows/${created.workflow.id}/run`, {})) as {
            execution: Execution;
          };
          if (run.execution.status !== 'success') {
            failures.push(`${integration.id}.${operation.id}: ${run.execution.error ?? 'unknown error'}`);
          }
        } catch (err) {
          failures.push(`${integration.id}.${operation.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    expect(failures, failures.slice(0, 20).join('\n')).toEqual([]);
    expect(calls.length).toBeGreaterThanOrEqual(INTEGRATIONS.length);
  }, 120_000);
});
