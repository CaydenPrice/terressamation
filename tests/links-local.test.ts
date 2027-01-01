import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend } from '../src/lib/browser/backend';
import { BrowserStore, memoryStorage } from '../src/lib/browser/store';
import { exportN8nJson, importWorkflowJson } from '../src/lib/n8n';
import type { Workflow } from '../shared/types';

const STUDIO_KEY = 'studio-test-key-links-local-123';
const AUTH = { Authorization: `Bearer ${STUDIO_KEY}` };

let dir: string;
let store: Store;
let app: Express;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-links-local-'));
  store = new Store(dir);
  app = createApp(store, { accessKey: STUDIO_KEY });
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('Variables and Connections links', () => {
  it('uses Router links for Connections and Developers so the 404 is gone', () => {
    const source = fs.readFileSync(path.resolve('src/pages/Variables.tsx'), 'utf8');
    expect(source).toContain("import { Link } from 'react-router-dom'");
    expect(source).toContain('<Link to="/connections">Connections</Link>');
    expect(source).toContain('<Link to="/developers">Developers</Link>');
    expect(source).not.toContain('href="/connections"');
    expect(source).not.toMatch(/<a\s+href="\//);
  });

  it('has no raw internal anchors left in app source', () => {
    const files: string[] = [];
    const walk = (folder: string) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(tsx?|jsx?)$/.test(entry.name)) files.push(full);
      }
    };
    walk(path.resolve('src'));
    const offenders = files.filter((file) => /<a\s[^>]*href="\/(?!\/)/.test(fs.readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('lists API keys from Connections and describes browser data as local only', () => {
    const connections = fs.readFileSync(path.resolve('src/pages/Connections.tsx'), 'utf8');
    expect(connections).toContain('<Link to="/developers"');
    expect(connections).toContain('Local to this browser.');
    expect(connections).toContain('other browsers and devices cannot see or use them');
    expect(connections).toContain('Other browsers and devices cannot see them.');
    expect(connections.replace(/\s+/g, ' ')).toContain('Anyone who uses this browser profile on this device can open them');
    const appSource = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(appSource).toContain('path="/connections"');
    expect(appSource).toContain('path="/developers"');
    expect(appSource).toContain('path="/api-keys"');
    expect(appSource).toContain('path="/keys"');
  });
});

describe('timezone clearing and cron export', () => {
  const manualNode = {
    id: 'manual',
    type: 'trigger.manual',
    name: 'Manual',
    position: { x: 0, y: 0 },
    config: {},
  };

  it('clears a saved timezone on the server edition', async () => {
    const created = await request(app)
      .post('/api/workflows')
      .set(AUTH)
      .send({ name: 'Timezone flow', workflow: { nodes: [manualNode], edges: [], settings: { timezone: 'America/New_York' } } });
    expect(created.status).toBe(201);
    expect(created.body.workflow.settings.timezone).toBe('America/New_York');

    const cleared = await request(app)
      .put(`/api/workflows/${created.body.workflow.id}`)
      .set(AUTH)
      .send({ settings: { timezone: '' } });
    expect(cleared.status).toBe(200);
    expect(cleared.body.workflow.settings.timezone).toBeUndefined();

    const bad = await request(app)
      .put(`/api/workflows/${created.body.workflow.id}`)
      .set(AUTH)
      .send({ settings: { timezone: 42 } });
    expect(bad.status).toBe(400);
  });

  it('clears a saved timezone on the browser edition', async () => {
    const storage = memoryStorage();
    new BrowserStore(storage);
    const backend = new BrowserBackend(storage);
    const created = (await backend.request('POST', '/api/workflows', {
      name: 'Browser timezone flow',
      workflow: { nodes: [manualNode], edges: [], settings: { timezone: 'Europe/Berlin' } },
    })) as { workflow: Workflow };
    expect(created.workflow.settings?.timezone).toBe('Europe/Berlin');

    const cleared = (await backend.request('PUT', `/api/workflows/${created.workflow.id}`, {
      settings: { timezone: '' },
    })) as { workflow: Workflow };
    expect(cleared.workflow.settings?.timezone).toBeUndefined();

    await expect(
      backend.request('PUT', `/api/workflows/${created.workflow.id}`, { settings: { timezone: 42 } }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('round-trips cron schedules through n8n JSON', () => {
    const workflow: Workflow = {
      id: 'wf_cron',
      name: 'Cron flow',
      description: '',
      active: false,
      tags: [],
      nodes: [
        {
          id: 'sched',
          type: 'trigger.schedule',
          name: 'Schedule',
          position: { x: 0, y: 0 },
          config: { frequency: 'cron', cronExpression: '0 9 * * 1-5' },
        },
      ],
      edges: [],
      settings: { timezone: 'America/New_York' },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const n8nJson = exportN8nJson(workflow);
    expect(n8nJson).toContain('"field": "cron"');
    expect(n8nJson).toContain('"expression": "0 9 * * 1-5"');
    const imported = importWorkflowJson(n8nJson);
    const schedule = imported.workflow.nodes?.find((node) => node.type === 'trigger.schedule');
    expect(schedule?.config.frequency).toBe('cron');
    expect(schedule?.config.cronExpression).toBe('0 9 * * 1-5');
  });
});
