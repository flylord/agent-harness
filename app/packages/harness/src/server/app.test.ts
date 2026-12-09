import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Run, RunEvent } from '@harness/shared';
import { openStore, type Store } from '../db/store.js';
import { FakePmClient } from '../pm/fakeClient.js';
import { buildServer } from './app.js';

let dir: string;
let store: Store;
let pm: FakePmClient;
let events: EventEmitter;
let app: FastifyInstance;
let ticks: number;

const laneBody = { pmProjectId: 10, pmTaskListId: 100, name: 'Opus lane', model: 'opus', effort: 'high' };

const projectBody = () => ({
  pmProjectId: 10,
  name: 'Proj',
  repoPath: dir,
  baseBranch: 'main',
  checkCommand: 'pnpm test',
  inProgressListName: 'In Progress',
  inReviewListName: 'In Review',
  inProgressListId: 101,
  inReviewListId: 102,
});

const statusLists = () => [
  { id: 100, name: 'Agent', finishedTask: false, tasks: [] },
  { id: 101, name: 'In Progress', finishedTask: false, tasks: [] },
  { id: 102, name: 'In Review', finishedTask: false, tasks: [] },
  { id: 103, name: 'Done', finishedTask: true, tasks: [] },
];

function makeRun(): Run {
  return store.createRun({
    laneId: 1,
    pmTaskId: 7,
    taskName: 'Task',
    model: 'opus',
    effort: 'high',
    startedAt: new Date().toISOString(),
    branch: 'agent/task-7',
    worktreePath: '/wt',
  });
}

const addEvent = (runId: number, text: string): RunEvent =>
  store.appendEvent({ runId, ts: new Date().toISOString(), kind: 'assistant', text, raw: null });

async function build(staticDir: string | null = null, catalogDir: string | null = null): Promise<FastifyInstance> {
  const server = buildServer({ store, pm, scheduler: { tick: async () => void ticks++ }, events, staticDir, catalogDir, port: 0, extraHosts: ['localhost:80'] });
  await server.ready();
  return server;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'harness-api-'));
  store = openStore(':memory:');
  pm = new FakePmClient();
  store.upsertProject(projectBody());
  events = new EventEmitter();
  ticks = 0;
  app = await build();
});

afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('lanes', () => {
  it('rejects an unknown model with 400 and a message', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, model: 'fable' } });
    expect(res.statusCode).toBe(400);
    expect(typeof res.json().error).toBe('string');
  });

  it('rejects an unknown effort', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, effort: 'ultra' } });
    expect(res.statusCode).toBe(400);
  });

  it('returns a valid lane from GET', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/lanes', payload: laneBody });
    expect(created.statusCode).toBe(201);
    const list = await app.inject({ method: 'GET', url: '/api/lanes' });
    expect(list.json()).toEqual([{ ...laneBody, id: created.json().id, enabled: false }]);
  });

  it('rejects a lane whose project does not exist', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, pmProjectId: 99 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('Projekat');
    expect(store.listLanes()).toEqual([]);
  });

  it('rejects the In Progress and In Review lists and finished lists', async () => {
    pm.taskLists.set(10, statusLists());
    for (const pmTaskListId of [101, 102, 103]) {
      const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, pmTaskListId } });
      expect(res.statusCode).toBe(400);
      expect(typeof res.json().error).toBe('string');
    }
    const put = await app.inject({ method: 'POST', url: '/api/lanes', payload: laneBody });
    expect(put.statusCode).toBe(201);
    const moved = await app.inject({ method: 'PUT', url: `/api/lanes/${put.json().id}`, payload: { ...laneBody, pmTaskListId: 101 } });
    expect(moved.statusCode).toBe(400);
  });

  it('rejects a second lane on the same task list with 409', async () => {
    await app.inject({ method: 'POST', url: '/api/lanes', payload: laneBody });
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, name: 'Other' } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('Ova lista je već lista za agenta.');
  });

  it('updates and deletes a lane', async () => {
    const id = (await app.inject({ method: 'POST', url: '/api/lanes', payload: laneBody })).json().id;
    const put = await app.inject({ method: 'PUT', url: `/api/lanes/${id}`, payload: { ...laneBody, model: 'haiku', enabled: true } });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ id, model: 'haiku', enabled: true });
    expect((await app.inject({ method: 'DELETE', url: `/api/lanes/${id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/lanes' })).json()).toEqual([]);
    expect((await app.inject({ method: 'PUT', url: `/api/lanes/${id}`, payload: laneBody })).statusCode).toBe(404);
  });
});

describe('projects', () => {
  beforeEach(() => pm.taskLists.set(10, statusLists()));

  it('saves and lists a project', async () => {
    const put = await app.inject({ method: 'PUT', url: '/api/projects', payload: projectBody() });
    expect(put.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/projects' })).json()).toEqual([projectBody()]);
  });

  it('takes status list names from PM by id', async () => {
    pm.taskLists.set(10, [
      { id: 101, name: 'Radi se', finishedTask: false, tasks: [] },
      { id: 102, name: 'Pregled', finishedTask: false, tasks: [] },
    ]);
    const payload = { ...projectBody(), inProgressListName: 'x', inReviewListName: 'y' };
    const res = await app.inject({ method: 'PUT', url: '/api/projects', payload });
    expect(res.statusCode).toBe(200);
    expect(store.getProject(10)).toMatchObject({ inProgressListName: 'Radi se', inReviewListName: 'Pregled', inProgressListId: 101, inReviewListId: 102 });
  });

  it('rejects missing, unknown, finished, equal or lane status lists', async () => {
    store.saveLane({ pmProjectId: 10, pmTaskListId: 100, name: 'l', model: 'opus', effort: 'high', enabled: false });
    const cases = [
      { inProgressListId: undefined },
      { inProgressListId: 999 },
      { inReviewListId: 103 },
      { inReviewListId: 101 },
      { inProgressListId: 100 },
    ];
    for (const over of cases) {
      const res = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), ...over } });
      expect(res.statusCode).toBe(400);
      expect(typeof res.json().error).toBe('string');
    }
  });

  it('rejects a relative or missing repoPath', async () => {
    for (const repoPath of ['relative/path', join(dir, 'missing')]) {
      const res = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), repoPath } });
      expect(res.statusCode).toBe(400);
    }
  });

  it('rejects a repoPath that is a file', async () => {
    const file = join(dir, 'f.txt');
    writeFileSync(file, 'x');
    const res = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), repoPath: file } });
    expect(res.statusCode).toBe(400);
  });
});

describe('settings', () => {
  it('returns defaults', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/settings' });
    expect(res.json()).toEqual({ enabled: false, workingHours: null, pausedUntil: null });
  });

  it('stores enabled and workingHours', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { enabled: true, workingHours: { start: '08:00', end: '23:30' } },
    });
    expect(res.statusCode).toBe(200);
    expect(store.getSetting('enabled', false)).toBe(true);
    expect(store.getSetting('workingHours', null)).toEqual({ start: '08:00', end: '23:30' });
  });

  it('rejects malformed working hours', async () => {
    for (const workingHours of [{ start: '8:00', end: '12:00' }, { start: '08:00', end: '24:00' }, { start: '08:00', end: '12:60' }, { start: '08:00' }]) {
      const res = await app.inject({ method: 'PUT', url: '/api/settings', payload: { workingHours } });
      expect(res.statusCode).toBe(400);
    }
  });

  it('treats pausedUntil as read only', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/settings', payload: { pausedUntil: 123 } });
    expect(res.statusCode).toBe(400);
    expect(store.getSetting('pausedUntil', null)).toBeNull();
  });
});

describe('runs', () => {
  it('lists and fetches runs', async () => {
    const run = makeRun();
    expect((await app.inject({ method: 'GET', url: '/api/runs?limit=5' })).json()).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: `/api/runs/${run.id}` })).json().id).toBe(run.id);
    expect((await app.inject({ method: 'GET', url: '/api/runs/999' })).statusCode).toBe(404);
  });

  it('stop sets the cancel flag', async () => {
    const run = makeRun();
    const res = await app.inject({ method: 'POST', url: `/api/runs/${run.id}/stop` });
    expect(res.statusCode).toBe(200);
    expect(store.isCancelRequested(run.id)).toBe(true);
  });

  it('stop on a finished run is 409', async () => {
    const run = makeRun();
    store.finishRun(run.id, 'succeeded', null, 0);
    const res = await app.inject({ method: 'POST', url: `/api/runs/${run.id}/stop` });
    expect(res.statusCode).toBe(409);
    expect(store.isCancelRequested(run.id)).toBe(false);
  });
});

describe('blocks', () => {
  it('lists and removes a block', async () => {
    const run = makeRun();
    store.block(7, run.id, 'razlog');
    expect((await app.inject({ method: 'GET', url: '/api/blocks' })).json()).toHaveLength(1);
    const res = await app.inject({ method: 'DELETE', url: '/api/blocks/7' });
    expect(res.statusCode).toBe(204);
    expect(store.blockedTaskIds().has(7)).toBe(false);
  });
});

describe('pm passthrough', () => {
  it('forwards projects and lists', async () => {
    pm.projects = [{ id: 10, name: 'Proj' }];
    pm.taskLists.set(10, [{ id: 100, name: 'Todo', finishedTask: false, tasks: [] }]);
    expect((await app.inject({ method: 'GET', url: '/api/pm/projects' })).json()).toEqual(pm.projects);
    const lists = await app.inject({ method: 'GET', url: '/api/pm/projects/10/lists' });
    expect(lists.json()).toEqual(pm.taskLists.get(10));
  });
});

describe('sse', () => {
  it('resumes after Last-Event-ID and ends for a finished run', async () => {
    const run = makeRun();
    for (const t of ['a', 'b', 'c', 'd']) addEvent(run.id, t);
    store.finishRun(run.id, 'succeeded', null, 0);
    const res = await app.inject({ method: 'GET', url: `/api/runs/${run.id}/events`, headers: { 'last-event-id': '2' } });
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.headers['cache-control']).toContain('no-cache');
    expect(res.body.startsWith('id: 3\nevent: run-event\ndata: ')).toBe(true);
    expect(res.body).not.toContain('id: 2\n');
    expect(res.body).toContain('id: 4\n');
    expect(res.body.endsWith('event: end\ndata: {}\n\n')).toBe(true);
  });

  it('supports the after query parameter', async () => {
    const run = makeRun();
    for (const t of ['a', 'b', 'c']) addEvent(run.id, t);
    store.finishRun(run.id, 'failed', 'x', null);
    const res = await app.inject({ method: 'GET', url: `/api/runs/${run.id}/events?after=2` });
    expect(res.body.startsWith('id: 3\n')).toBe(true);
  });

  it('is 404 for an unknown run', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/runs/42/events' })).statusCode).toBe(404);
  });

  it('streams live events, then ends and removes its listener', async () => {
    const run = makeRun();
    addEvent(run.id, 'old');
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/runs/${run.id}/events`);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const readUntil = async (needle: string): Promise<void> => {
      while (!text.includes(needle)) {
        const { value, done } = await reader.read();
        if (done) return;
        text += decoder.decode(value);
      }
    };
    await readUntil('id: 1\n');
    expect(events.listenerCount('run-event')).toBe(1);
    events.emit('run-event', addEvent(run.id, 'live'));
    await readUntil('id: 2\n');
    expect(text).toContain('"text":"live"');
    store.finishRun(run.id, 'succeeded', null, 0);
    await readUntil('event: end');
    expect(text).toContain('event: end');
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 50));
    expect(events.listenerCount('run-event')).toBe(0);
  });

  it('removes its listener when the client disconnects', async () => {
    const run = makeRun();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/runs/${run.id}/events`, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    const pending = reader.read().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 50));
    expect(events.listenerCount('run-event')).toBe(1);
    ctrl.abort();
    await pending;
    await new Promise((r) => setTimeout(r, 100));
    expect(events.listenerCount('run-event')).toBe(0);
  });
});

describe('guards', () => {
  it('rejects a foreign Host with 403', async () => {
    const res = await app.inject({ url: '/api/runs', headers: { host: 'evil.example:80' } });
    expect(res.statusCode).toBe(403);
  });

  it('rejects a foreign Origin on POST with 403', async () => {
    const run = makeRun();
    const res = await app.inject({ method: 'POST', url: `/api/runs/${run.id}/stop`, headers: { origin: 'http://evil.example' } });
    expect(res.statusCode).toBe(403);
    expect(store.isCancelRequested(run.id)).toBe(false);
  });

  it('allows a same origin POST', async () => {
    const run = makeRun();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/runs/${run.id}/stop`, {
      method: 'POST',
      headers: { origin: `http://127.0.0.1:${port}` },
    });
    expect(res.status).toBe(200);
    expect(store.isCancelRequested(run.id)).toBe(true);
  });
});

describe('sse failure', () => {
  it('ends the stream and removes its listener when the store throws while polling', async () => {
    const run = makeRun();
    addEvent(run.id, 'old');
    let broken = false;
    const flaky = new Proxy(store, {
      get(target, prop, receiver) {
        if (broken && (prop === 'getRun' || prop === 'eventsAfter')) {
          return () => {
            throw new Error('baza nedostupna');
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const flakyApp = buildServer({ store: flaky, pm, scheduler: { tick: async () => undefined }, events, staticDir: null, port: 0 });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await flakyApp.listen({ host: '127.0.0.1', port: 0 });
    try {
      const port = (flakyApp.server.address() as { port: number }).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/runs/${run.id}/events`);
      const reader = res.body!.getReader();
      await reader.read();
      expect(events.listenerCount('run-event')).toBe(1);
      broken = true;
      let done = false;
      while (!done) done = (await reader.read()).done;
      expect(events.listenerCount('run-event')).toBe(0);
      expect(errors).toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      await flakyApp.close();
    }
  });
});

describe('shutdown', () => {
  it('close resolves while an SSE stream for a running run is open', async () => {
    const run = makeRun();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/runs/${run.id}/events`);
    const reader = res.body!.getReader();
    const pending = reader.read().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 50));
    await app.close();
    await pending;
    await new Promise((r) => setTimeout(r, 50));
    expect(events.listenerCount('run-event')).toBe(0);
  });
});

describe('static gui', () => {
  it('serves files and falls back to index.html for non api paths', async () => {
    const gui = join(dir, 'gui');
    rmSync(gui, { recursive: true, force: true });
    const { mkdirSync } = await import('node:fs');
    mkdirSync(gui);
    writeFileSync(join(gui, 'index.html'), '<html>gui</html>');
    writeFileSync(join(gui, 'app.js'), 'console.log(1)');
    const gated = await build(gui);
    try {
      expect((await gated.inject({ url: '/' })).body).toContain('gui');
      expect((await gated.inject({ url: '/app.js' })).body).toContain('console.log');
      expect((await gated.inject({ url: '/runs/5' })).body).toContain('gui');
      const api = await gated.inject({ url: '/api/nope' });
      expect(api.statusCode).toBe(404);
      expect(api.json()).toHaveProperty('error');
    } finally {
      await gated.close();
    }
  });

  it('is skipped when staticDir is null or missing', async () => {
    expect((await app.inject({ url: '/' })).statusCode).toBe(404);
    const missing = await build(join(dir, 'nope'));
    expect((await missing.inject({ url: '/' })).statusCode).toBe(404);
    await missing.close();
  });
});

describe('GET /api/projects/:id/catalog', () => {
  const withCatalog = async (pagePath: string): Promise<void> => {
    const catalogDir = join(dir, 'catalog');
    mkdirSync(catalogDir);
    writeFileSync(join(catalogDir, 'proj.md'), `# Proj\n**Putanja:** \`${pagePath}\`\n`);
    await app.close();
    app = await build(null, catalogDir);
  };

  it('returns the matching page', async () => {
    await withCatalog(dir);
    const res = await app.inject({ method: 'GET', url: '/api/projects/10/catalog' });
    expect(res.statusCode).toBe(200);
    expect(res.json().file).toBe('proj.md');
    expect(res.json().markdown).toContain('# Proj');
  });

  it('returns 404 when no page matches', async () => {
    await withCatalog('/somewhere/else');
    const res = await app.inject({ method: 'GET', url: '/api/projects/10/catalog' });
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 for unknown project', async () => {
    await withCatalog(dir);
    const res = await app.inject({ method: 'GET', url: '/api/projects/99/catalog' });
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 for non numeric id', async () => {
    await withCatalog(dir);
    const res = await app.inject({ method: 'GET', url: '/api/projects/abc/catalog' });
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 when catalogDir is null', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/projects/10/catalog' });
    expect(res.statusCode).toBe(404);
  });
});
