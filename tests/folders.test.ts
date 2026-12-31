import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { Store } from '../server/store';
import { BrowserBackend, BrowserRequestError } from '../src/lib/browser/backend';
import { memoryStorage } from '../src/lib/browser/store';
import type { Workflow, WorkflowFolder } from '../shared/types';

let dir: string;
let store: Store;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terressamation-folders-'));
  store = new Store(dir);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

async function expectBrowserError(promise: Promise<unknown>, status: number, text?: string) {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(BrowserRequestError);
    expect((err as BrowserRequestError).status).toBe(status);
    if (text) expect((err as BrowserRequestError).message).toContain(text);
    return;
  }
  throw new Error('Expected the browser request to fail.');
}

describe('folders API (server edition)', () => {
  it('creates, lists, renames, and deletes folders and rejects bad names', async () => {
    const app = createApp(store);
    expect((await request(app).get('/api/folders')).body).toEqual({ folders: [] });

    const created = await request(app).post('/api/folders').send({ name: '  Sales  ' });
    expect(created.status).toBe(201);
    const folder = created.body.folder as WorkflowFolder;
    expect(folder.name).toBe('Sales');
    expect(folder.id).toMatch(/^folder_/);

    const dup = await request(app).post('/api/folders').send({ name: 'sales' });
    expect(dup.status).toBe(400);
    expect(dup.body.error).toMatch(/already exists/i);

    expect((await request(app).post('/api/folders').send({ name: '   ' })).status).toBe(400);
    expect((await request(app).post('/api/folders').send({ name: 'x'.repeat(61) })).status).toBe(400);
    expect((await request(app).post('/api/folders').send({ name: 'Bad\nName' })).status).toBe(400);

    const support = await request(app).post('/api/folders').send({ name: 'Support' });
    expect(support.status).toBe(201);
    const list = await request(app).get('/api/folders');
    expect((list.body.folders as WorkflowFolder[]).map((entry) => entry.name)).toEqual(['Sales', 'Support']);

    const renamed = await request(app).patch(`/api/folders/${folder.id}`).send({ name: 'Revenue' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.folder.name).toBe('Revenue');
    expect((await request(app).patch(`/api/folders/${folder.id}`).send({ name: 'support' })).status).toBe(400);
    expect((await request(app).patch('/api/folders/folder_missing').send({ name: 'Nope' })).status).toBe(404);

    expect((await request(app).delete('/api/folders/folder_missing')).status).toBe(404);
    expect((await request(app).delete(`/api/folders/${support.body.folder.id}`)).status).toBe(200);
    expect((await request(app).get('/api/folders')).body.folders).toHaveLength(1);
  });

  it('moves workflows into folders, validates folderId, and unfiles them when a folder is deleted', async () => {
    const app = createApp(store);
    const sales = (await request(app).post('/api/folders').send({ name: 'Sales' })).body.folder as WorkflowFolder;
    const support = (await request(app).post('/api/folders').send({ name: 'Support' })).body.folder as WorkflowFolder;

    const created = await request(app).post('/api/workflows').send({ name: 'Lead flow', folderId: sales.id });
    expect(created.status).toBe(201);
    const workflow = created.body.workflow as Workflow;
    expect(workflow.folderId).toBe(sales.id);

    const badCreate = await request(app).post('/api/workflows').send({ name: 'Bad', folderId: 'folder_nope' });
    expect(badCreate.status).toBe(400);
    expect(badCreate.body.error).toMatch(/Folder not found/);

    const moved = await request(app).put(`/api/workflows/${workflow.id}`).send({ folderId: support.id });
    expect(moved.status).toBe(200);
    expect(moved.body.workflow.folderId).toBe(support.id);

    const badMove = await request(app).put(`/api/workflows/${workflow.id}`).send({ folderId: 'folder_nope' });
    expect(badMove.status).toBe(400);
    expect(badMove.body.error).toMatch(/Folder not found/);
    expect((await request(app).put(`/api/workflows/${workflow.id}`).send({ folderId: 42 })).status).toBe(400);

    const unfiled = await request(app).put(`/api/workflows/${workflow.id}`).send({ folderId: null });
    expect(unfiled.status).toBe(200);
    expect(unfiled.body.workflow.folderId).toBeNull();

    await request(app).put(`/api/workflows/${workflow.id}`).send({ folderId: sales.id });
    expect((await request(app).delete(`/api/folders/${sales.id}`)).status).toBe(200);
    const afterDelete = await request(app).get(`/api/workflows/${workflow.id}`);
    expect(afterDelete.body.workflow.folderId).toBeNull();

    // Importing a workflow can place it in a folder too.
    const imported = await request(app)
      .post('/api/workflows')
      .send({ folderId: support.id, workflow: { name: 'Imported', nodes: [], edges: [] } });
    expect(imported.status).toBe(201);
    expect(imported.body.workflow.folderId).toBe(support.id);

    // Creating from a template also accepts a folder.
    const fromTemplate = await request(app).post('/api/workflows').send({ templateId: 'review-responder', folderId: support.id });
    expect(fromTemplate.status).toBe(201);
    expect(fromTemplate.body.workflow.folderId).toBe(support.id);
  });

  it('persists folders and folder assignments across restarts', async () => {
    const app = createApp(store);
    const folder = (await request(app).post('/api/folders').send({ name: 'Finance' })).body.folder as WorkflowFolder;
    const created = await request(app).post('/api/workflows').send({ name: 'Invoice flow', folderId: folder.id });
    const workflow = created.body.workflow as Workflow;

    const reloaded = new Store(dir);
    expect(reloaded.listFolders()).toEqual([folder]);
    expect(reloaded.getWorkflow(workflow.id)?.folderId).toBe(folder.id);

    // A folder file with a dangling workflow folderId heals to unfiled on load.
    const wfDoc = JSON.parse(fs.readFileSync(path.join(dir, 'workflows.json'), 'utf8'));
    wfDoc.workflows[0].folderId = 'folder_deleted_elsewhere';
    fs.writeFileSync(path.join(dir, 'workflows.json'), JSON.stringify(wfDoc));
    expect(new Store(dir).getWorkflow(workflow.id)?.folderId).toBeNull();
  });

  it('requires the studio access key for folder routes when the studio is locked', async () => {
    const locked = createApp(store, { accessKey: 'studio-secret-key' });
    expect((await request(locked).get('/api/folders')).status).toBe(401);
    expect((await request(locked).post('/api/folders').send({ name: 'Sales' })).status).toBe(401);
    const allowed = await request(locked).get('/api/folders').set('Authorization', 'Bearer studio-secret-key');
    expect(allowed.status).toBe(200);
  });
});

describe('folders in the browser edition', () => {
  it('stores folders and folder assignments locally and unfiles on folder delete', async () => {
    const storage = memoryStorage();
    const backend = new BrowserBackend(storage);

    const created = (await backend.request('POST', '/api/folders', { name: 'Sales' })) as { folder: WorkflowFolder };
    expect(created.folder.name).toBe('Sales');
    await expectBrowserError(backend.request('POST', '/api/folders', { name: 'sales' }), 400, 'already exists');
    await expectBrowserError(backend.request('POST', '/api/folders', { name: '' }), 400, 'required');

    const workflow = (await backend.request('POST', '/api/workflows', { name: 'Local flow', folderId: created.folder.id })) as {
      workflow: Workflow;
    };
    expect(workflow.workflow.folderId).toBe(created.folder.id);
    await expectBrowserError(
      backend.request('PUT', `/api/workflows/${workflow.workflow.id}`, { folderId: 'folder_missing' }),
      400,
      'Folder not found',
    );

    const renamed = (await backend.request('PATCH', `/api/folders/${created.folder.id}`, { name: 'Revenue' })) as {
      folder: WorkflowFolder;
    };
    expect(renamed.folder.name).toBe('Revenue');
    await expectBrowserError(backend.request('PATCH', '/api/folders/folder_missing', { name: 'Nope' }), 404);

    // A new backend instance on the same storage keeps folders and assignments.
    const reopened = new BrowserBackend(storage);
    const listed = (await reopened.request('GET', '/api/folders')) as { folders: WorkflowFolder[] };
    expect(listed.folders.map((folder) => folder.name)).toEqual(['Revenue']);
    const got = (await reopened.request('GET', `/api/workflows/${workflow.workflow.id}`)) as { workflow: Workflow };
    expect(got.workflow.folderId).toBe(created.folder.id);

    expect((await reopened.request('DELETE', `/api/folders/${created.folder.id}`)) as { ok: boolean }).toEqual({ ok: true });
    const after = (await reopened.request('GET', `/api/workflows/${workflow.workflow.id}`)) as { workflow: Workflow };
    expect(after.workflow.folderId).toBeNull();
    await expectBrowserError(reopened.request('DELETE', `/api/folders/${created.folder.id}`), 404);
  });
});
