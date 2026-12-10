import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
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
let runNowResult: 'started' | 'busy' | 'missing';
let runNowCalls: number[];
let agentId: number;
let workflowId: number;

const laneBody = { pmProjectId: 10, pmTaskListId: 100, name: 'Opus lane', workflowId: 0, source: 'pm_list' };

const agentBody = { name: 'Dev', instructions: 'Do it', model: 'opus', effort: 'high', skill: null, mode: 'write' } as const;
const stepBody: { position: number; agentId: number; inLoop: boolean; isGate: boolean; postComment: boolean; saveReport: boolean } = { position: 1, agentId: 0, inLoop: false, isGate: false, postComment: false, saveReport: false };
const workflowBody = { pmProjectId: 10, name: 'Flow', maxLoops: 3, steps: [stepBody] };

const cronLane = { pmProjectId: 10, name: 'Nightly', workflowId: 0, source: 'cron', cron: '0 3 * * *', cronInstructions: 'Check things' };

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
    phase: 'implement',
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

let syncStarts: number[];
let syncError: Error | null;
const catalogSync = {
  start: (p: { pmProjectId: number }) => {
    if (syncError) {
      throw syncError;
    }
    syncStarts.push(p.pmProjectId);
    return { pmProjectId: p.pmProjectId, status: 'running' as const, startedAt: 'now', finishedAt: null, error: null };
  },
  job: (id: number) => (syncStarts.includes(id) ? { pmProjectId: id, status: 'running' as const, startedAt: 'now', finishedAt: null, error: null } : null),
};

async function build(staticDir: string | null = null, catalogDir: string | null = null): Promise<FastifyInstance> {
  const server = buildServer({ store, pm, scheduler: { tick: async () => void ticks++, runNow: (id: number) => (runNowCalls.push(id), runNowResult) }, events, staticDir, catalogDir, catalogSync, port: 0, extraHosts: ['localhost:80'] });
  await server.ready();
  return server;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'harness-api-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-m', 'init'], { cwd: dir });
  store = openStore(':memory:');
  pm = new FakePmClient();
  store.upsertProject(projectBody());
  agentId = store.saveAgent(agentBody).id;
  stepBody.agentId = agentId;
  workflowId = store.saveWorkflow(workflowBody).id;
  laneBody.workflowId = workflowId;
  cronLane.workflowId = workflowId;
  laneBody.workflowId = workflowId;
  cronLane.workflowId = workflowId;
  events = new EventEmitter();
  ticks = 0;
  runNowResult = 'started';
  runNowCalls = [];
  syncStarts = [];
  syncError = null;
  app = await build();
});

afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('agents', () => {
  it('creates, lists, updates and deletes an agent', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/agents', payload: { ...agentBody, name: 'Rev', mode: 'read' } });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    expect((await app.inject({ method: 'GET', url: '/api/agents' })).json()).toHaveLength(store.listAgents().length);
    const put = await app.inject({ method: 'PUT', url: `/api/agents/${id}`, payload: { ...agentBody, name: 'Rev2', skill: 'attack-review' } });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ id, name: 'Rev2', skill: 'attack-review' });
    expect((await app.inject({ method: 'DELETE', url: `/api/agents/${id}` })).statusCode).toBe(204);
  });

  it('rejects an invalid model, effort or mode', async () => {
    for (const over of [{ model: 'gpt' }, { effort: 'ultra' }, { mode: 'admin' }, { name: '' }, { instructions: '' }]) {
      const res = await app.inject({ method: 'POST', url: '/api/agents', payload: { ...agentBody, ...over } });
      expect(res.statusCode).toBe(400);
    }
  });

  it('returns 404 for an unknown agent', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/agents/99', payload: agentBody })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/agents/99' })).statusCode).toBe(404);
  });

  it('refuses to delete an agent used by a workflow step', async () => {
    const res = await app.inject({ method: 'DELETE', url: `/api/agents/${agentId}` });
    expect(res.statusCode).toBe(409);
    expect(store.getAgent(agentId)).not.toBeNull();
  });

  it('refuses to change a used agent to read only when it breaks a workflow', async () => {
    const res = await app.inject({ method: 'PUT', url: `/api/agents/${agentId}`, payload: { ...agentBody, mode: 'read' } });
    expect(res.statusCode).toBe(400);
    expect(store.getAgent(agentId)!.mode).toBe('write');
  });
});

describe('workflows', () => {
  it('lists the workflows of a project', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/projects/10/workflows' });
    expect(res.json()).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/api/projects/11/workflows' })).json()).toEqual([]);
  });

  it('creates, updates and deletes a workflow', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, name: 'Two' } });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    const put = await app.inject({ method: 'PUT', url: `/api/workflows/${id}`, payload: { ...workflowBody, name: 'Three', maxLoops: 2 } });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ id, name: 'Three', maxLoops: 2 });
    expect((await app.inject({ method: 'DELETE', url: `/api/workflows/${id}` })).statusCode).toBe(204);
  });

  it('rejects duplicate step positions', async () => {
    const steps = [1, 1].map((position) => ({ ...stepBody, position }));
    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, steps } });
    expect(res.statusCode).toBe(400);
  });

  it('accepts step positions starting at 0 and rejects negative ones', async () => {
    const steps = [0, 1, 2].map((position) => ({ ...stepBody, position }));
    const created = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, steps } });
    expect(created.statusCode).toBe(201);
    const put = await app.inject({ method: 'PUT', url: `/api/workflows/${created.json().id}`, payload: { ...workflowBody, steps } });
    expect(put.statusCode).toBe(200);
    const negative = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, steps: [{ ...stepBody, position: -1 }] } });
    expect(negative.statusCode).toBe(400);
  });

  it('rejects a workflow that fails validation with the message', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, steps: [] } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('no steps');
    const unknown = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, steps: [{ ...stepBody, agentId: 99 }] } });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error).toContain('unknown agent');
  });

  it('rejects malformed steps and an unknown project', async () => {
    const badStep = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, steps: [{ ...stepBody, inLoop: 'yes' }] } });
    expect(badStep.statusCode).toBe(400);
    const noProject = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...workflowBody, pmProjectId: 99 } });
    expect(noProject.statusCode).toBe(400);
  });

  it('returns 404 for an unknown workflow', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/workflows/99', payload: workflowBody })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/workflows/99' })).statusCode).toBe(404);
  });

  it('refuses to delete a workflow used by a lane', async () => {
    store.saveLane({ pmProjectId: 10, pmTaskListId: 100, name: 'l', enabled: false, workflowId, source: 'pm_list', cron: null, cronInstructions: null });
    const res = await app.inject({ method: 'DELETE', url: `/api/workflows/${workflowId}` });
    expect(res.statusCode).toBe(409);
    expect(store.getWorkflow(workflowId)).not.toBeNull();
  });
});

describe('lane triggers and ledger', () => {

  it('accepts a valid cron lane', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: cronLane });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ source: 'cron', pmTaskListId: null, cron: '0 3 * * *' });
  });

  it('rejects a cron lane with a bad expression or without instructions', async () => {
    for (const over of [{ cron: 'nope' }, { cron: null }, { cronInstructions: null }]) {
      const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...cronLane, ...over } });
      expect(res.statusCode).toBe(400);
    }
  });

  it('rejects a pm_list lane without a task list', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, pmTaskListId: null } });
    expect(res.statusCode).toBe(400);
  });

  it('rejects a lane whose workflow is unknown or belongs to another project', async () => {
    store.upsertProject({ ...projectBody(), pmProjectId: 11 });
    const other = store.saveWorkflow({ ...workflowBody, pmProjectId: 11 });
    const foreign = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, workflowId: other.id } });
    expect(foreign.statusCode).toBe(400);
    const missing = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, workflowId: 99 } });
    expect(missing.statusCode).toBe(400);
  });

  it('returns the ledger of a lane', async () => {
    const lane = store.saveLane({ pmProjectId: 10, pmTaskListId: 100, name: 'l', enabled: false, workflowId, source: 'pm_list', cron: null, cronInstructions: null });
    const run = makeRun();
    store.addLedger({ laneId: lane.id, runId: run.id, createdAt: 'now', outcome: 'no_work', summary: 's', prUrl: null, prState: null });
    const res = await app.inject({ method: 'GET', url: `/api/lanes/${lane.id}/ledger` });
    expect(res.json()).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/api/lanes/99/ledger' })).statusCode).toBe(404);
  });

  it('runs a lane now and maps the result to a status', async () => {
    const lane = store.saveLane({ pmProjectId: 10, pmTaskListId: 100, name: 'l', enabled: false, workflowId, source: 'pm_list', cron: null, cronInstructions: null });
    const expected = { started: 202, busy: 409, missing: 404 } as const;
    for (const result of ['started', 'busy', 'missing'] as const) {
      runNowResult = result;
      const res = await app.inject({ method: 'POST', url: `/api/lanes/${lane.id}/run` });
      expect(res.statusCode).toBe(expected[result]);
    }
    expect(runNowCalls).toEqual([lane.id, lane.id, lane.id]);
  });
});

describe('lanes', () => {
  it('rejects an unknown source with 400 and a message', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, source: 'mail' } });
    expect(res.statusCode).toBe(400);
    expect(typeof res.json().error).toBe('string');
  });

  it('rejects a lane without a workflow', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, workflowId: undefined } });
    expect(res.statusCode).toBe(400);
  });

  it('clears the PM list when a lane becomes cron and the cron fields when it becomes a PM list', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/lanes', payload: laneBody });
    const laneId = created.json().id;
    const toCron = await app.inject({ method: 'PUT', url: `/api/lanes/${laneId}`, payload: { source: 'cron', cron: '0 3 * * *', cronInstructions: 'Pocisti' } });
    expect(toCron.statusCode).toBe(200);
    expect(toCron.json()).toMatchObject({ source: 'cron', pmTaskListId: null });
    const back = await app.inject({ method: 'PUT', url: `/api/lanes/${laneId}`, payload: { source: 'pm_list', pmTaskListId: laneBody.pmTaskListId } });
    expect(back.statusCode).toBe(200);
    expect(back.json()).toMatchObject({ source: 'pm_list', cron: null, cronInstructions: null });
  });

  it('returns a valid lane from GET', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/lanes', payload: laneBody });
    expect(created.statusCode).toBe(201);
    const list = await app.inject({ method: 'GET', url: '/api/lanes' });
    expect(list.json()).toEqual([{ ...laneBody, id: created.json().id, enabled: false, cron: null, cronInstructions: null }]);
  });

  it('rejects a lane whose project does not exist', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, pmProjectId: 99 } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('project');
    expect(store.listLanes()).toEqual([]);
  });

  it('accepts any list of the project as agent list, including status and finished lists', async () => {
    pm.taskLists.set(10, statusLists());
    for (const pmTaskListId of [101, 102, 103]) {
      const res = await app.inject({ method: 'POST', url: '/api/lanes', payload: { ...laneBody, pmTaskListId } });
      expect(res.statusCode).toBe(201);
    }
  });

  it('rejects missing, unknown, finished or equal status lists', async () => {
    store.saveLane({ pmProjectId: 10, pmTaskListId: 100, name: 'l', enabled: false, workflowId, source: 'pm_list', cron: null, cronInstructions: null });
    const cases = [
      { inProgressListId: undefined },
      { inProgressListId: 999 },
      { inReviewListId: 103 },
      { inReviewListId: 101 },
    ];
    for (const over of cases) {
      const res = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), ...over } });
      expect(res.statusCode).toBe(400);
      expect(typeof res.json().error).toBe('string');
    }
  });

  it('accepts an agent list as status list', async () => {
    pm.taskLists.set(10, statusLists());
    store.saveLane({ pmProjectId: 10, pmTaskListId: 100, name: 'l', enabled: false, workflowId, source: 'pm_list', cron: null, cronInstructions: null });
    const res = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), inProgressListId: 100 } });
    expect(res.statusCode).toBe(200);
  });

  it('rejects a relative or missing repoPath', async () => {
    for (const repoPath of ['relative/path', join(dir, 'missing')]) {
      const res = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), repoPath } });
      expect(res.statusCode).toBe(400);
    }
  });

  it('rejects a folder that is not a git repo or lacks the base branch', async () => {
    pm.taskLists.set(10, statusLists());
    const plain = join(dir, 'plain');
    mkdirSync(plain);
    const notGit = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), repoPath: plain } });
    expect(notGit.statusCode).toBe(400);
    expect(notGit.json().error).toContain('not a git repository');
    const noBranch = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), baseBranch: 'dev' } });
    expect(noBranch.statusCode).toBe(400);
    expect(noBranch.json().error).toContain('dev');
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
    expect(res.json()).toEqual({ workingHours: null, pausedUntil: null });
  });

  it('stores workingHours and no longer accepts a global switch', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/settings', payload: { workingHours: { start: '08:00', end: '23:30' } } });
    expect(res.statusCode).toBe(200);
    expect(store.getSetting('workingHours', null)).toEqual({ start: '08:00', end: '23:30' });
    const global = await app.inject({ method: 'PUT', url: '/api/settings', payload: { enabled: true } });
    expect(global.statusCode).toBe(400);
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

describe('blocked list', () => {
  it('stores a blocked list and rejects an unknown one', async () => {
    pm.taskLists.set(10, statusLists());
    const ok = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), blockedListId: 103 } });
    expect(ok.statusCode).toBe(200);
    expect(store.getProject(10)?.blockedListId).toBe(103);
    const bad = await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), blockedListId: 999 } });
    expect(bad.statusCode).toBe(400);
  });

  it('unblocking moves the task back to its agent list when the project has a blocked list', async () => {
    pm.taskLists.set(10, statusLists());
    await app.inject({ method: 'PUT', url: '/api/projects', payload: { ...projectBody(), blockedListId: 103 } });
    const lane = store.saveLane({ pmProjectId: 10, pmTaskListId: 100, name: 'l', enabled: true, workflowId, source: 'pm_list', cron: null, cronInstructions: null });
    const run = store.createRun({ phase: 'implement', laneId: lane.id, pmTaskId: 7, taskName: 'T', model: 'opus', effort: 'high', startedAt: '2026-12-09T10:00:00Z', branch: 'agent/task-7', worktreePath: '/w' });
    store.block(7, run.id, 'failed');
    const res = await app.inject({ method: 'DELETE', url: '/api/blocks/7' });
    expect(res.statusCode).toBe(204);
    expect(pm.calls.filter((c) => c.method === 'moveTask').map((c) => c.args)).toEqual([[7, 100]]);
    expect(store.blockedTaskIds().has(7)).toBe(false);
  });
});

describe('pm passthrough', () => {
  it('forwards projects and lists', async () => {
    pm.projects = [{ id: 10, name: 'Proj', repoUrl: null }];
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
    const flakyApp = buildServer({ store: flaky, pm, scheduler: { tick: async () => undefined, runNow: () => 'missing' as const }, events, staticDir: null, port: 0 });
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

describe('repo', () => {
  it('reports the repo state', async () => {
    const ready = await app.inject({ method: 'GET', url: `/api/repo-status?path=${encodeURIComponent(dir)}&branch=main` });
    expect(ready.json()).toEqual({ state: 'ready', remote: null });
    const missing = await app.inject({ method: 'GET', url: `/api/repo-status?path=${encodeURIComponent(join(dir, 'x'))}&branch=main` });
    expect(missing.json().state).toBe('missing');
    const relative = await app.inject({ method: 'GET', url: '/api/repo-status?path=rel&branch=main' });
    expect(relative.statusCode).toBe(400);
  });

  it('initialises a repo with a remote', async () => {
    const path = join(dir, 'new');
    const res = await app.inject({ method: 'POST', url: '/api/repo-init', payload: { path, baseBranch: 'master', remoteUrl: 'https://github.com/a/b.git' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ state: 'ready', remote: 'https://github.com/a/b.git' });
  });

  it('refuses an existing repo and a non https remote', async () => {
    const again = await app.inject({ method: 'POST', url: '/api/repo-init', payload: { path: dir, baseBranch: 'main', remoteUrl: null } });
    expect(again.statusCode).toBe(400);
    const plainHttp = await app.inject({ method: 'POST', url: '/api/repo-init', payload: { path: join(dir, 'n'), baseBranch: 'main', remoteUrl: 'http://example.com/a/b.git' } });
    expect(plainHttp.statusCode).toBe(400);
  });
});

describe('project switch', () => {
  it('turns a project on and off and ticks when turned on', async () => {
    const on = await app.inject({ method: 'PUT', url: '/api/projects/10/enabled', payload: { enabled: true } });
    expect(on.statusCode).toBe(200);
    expect(on.json().enabled).toBe(true);
    expect(store.getProject(10)?.enabled).toBe(true);
    expect(ticks).toBe(1);
    const off = await app.inject({ method: 'PUT', url: '/api/projects/10/enabled', payload: { enabled: false } });
    expect(off.json().enabled).toBe(false);
    expect(ticks).toBe(1);
  });

  it('rejects an unknown project and a non boolean', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/projects/99/enabled', payload: { enabled: true } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: '/api/projects/10/enabled', payload: { enabled: 'yes' } })).statusCode).toBe(400);
  });
});

describe('catalog sync', () => {
  it('starts a sync and reports the job', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/projects/10/catalog/sync' });
    expect(res.statusCode).toBe(202);
    expect(syncStarts).toEqual([10]);
    expect((await app.inject({ method: 'GET', url: '/api/projects/10/catalog/job' })).json().status).toBe('running');
  });

  it('returns null without a job, 404 for an unknown project and 409 when refused', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/projects/10/catalog/job' })).json()).toBeNull();
    expect((await app.inject({ method: 'POST', url: '/api/projects/99/catalog/sync' })).statusCode).toBe(404);
    syncError = new Error('A catalog sync is already running for this project.');
    const refused = await app.inject({ method: 'POST', url: '/api/projects/10/catalog/sync' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toContain('already running');
  });

  it('starts a sync when a new project without a catalog page is saved, not on later saves', async () => {
    pm.taskLists.set(11, statusLists());
    const body = { ...projectBody(), pmProjectId: 11 };
    expect((await app.inject({ method: 'PUT', url: '/api/projects', payload: body })).statusCode).toBe(200);
    expect(syncStarts).toEqual([11]);
    await app.inject({ method: 'PUT', url: '/api/projects', payload: body });
    expect(syncStarts).toEqual([11]);
  });
});
