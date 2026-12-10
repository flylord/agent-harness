import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@harness/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore, type Store } from './store.js';

const project: Project = {
  pmProjectId: 1,
  name: 'P',
  repoPath: '/repo',
  baseBranch: 'main',
  checkCommand: null,
  inProgressListName: 'In Progress',
  inReviewListName: 'In Review',
  inProgressListId: null,
  inReviewListId: null,
  blockedListId: null,
  enabled: false,
};

let store: Store;

function newRun(laneId: number, phase: 'plan' | 'implement' | 'review' = 'implement') {
  return store.createRun({
    phase,
    laneId,
    pmTaskId: 7,
    taskName: 'T',
    model: 'sonnet',
    effort: 'high',
    startedAt: '2026-12-09T10:00:00.000Z',
    branch: 'main',
    worktreePath: '/repo',
  });
}

beforeEach(() => {
  store = openStore(':memory:');
});

describe('projects', () => {
  it('adds list id columns to an old database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-store-'));
    try {
      const path = join(dir, 'db.sqlite');
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE projects (pm_project_id INTEGER PRIMARY KEY, name TEXT NOT NULL, repo_path TEXT NOT NULL,
        base_branch TEXT NOT NULL, check_command TEXT, in_progress_list_name TEXT NOT NULL, in_review_list_name TEXT NOT NULL)`);
      old.exec(`INSERT INTO projects VALUES (1, 'P', '/repo', 'main', NULL, 'In Progress', 'In Review')`);
      old.close();
      const migrated = openStore(path);
      expect(migrated.getProject(1)).toEqual(project);
      migrated.upsertProject({ ...project, inProgressListId: 5, inReviewListId: 6 });
      expect(migrated.getProject(1)).toMatchObject({ inProgressListId: 5, inReviewListId: 6 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('copies the old global switch into each project when adding the enabled column', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-store-'));
    try {
      const path = join(dir, 'db.sqlite');
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE projects (pm_project_id INTEGER PRIMARY KEY, name TEXT NOT NULL, repo_path TEXT NOT NULL,
        base_branch TEXT NOT NULL, check_command TEXT, in_progress_list_name TEXT NOT NULL, in_review_list_name TEXT NOT NULL)`);
      old.exec(`INSERT INTO projects VALUES (1, 'P', '/repo', 'main', NULL, 'In Progress', 'In Review')`);
      old.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
      old.exec(`INSERT INTO settings VALUES ('enabled', 'true')`);
      old.close();
      expect(openStore(path).getProject(1)?.enabled).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the switch on upsert and changes it only through setProjectEnabled', () => {
    store.upsertProject(project);
    store.setProjectEnabled(1, true);
    store.upsertProject({ ...project, name: 'Q', enabled: false });
    expect(store.getProject(1)?.enabled).toBe(true);
    store.setProjectEnabled(1, false);
    expect(store.getProject(1)?.enabled).toBe(false);
  });

  it('stores the blocked list id', () => {
    store.upsertProject({ ...project, blockedListId: 9 });
    expect(store.getProject(project.pmProjectId)?.blockedListId).toBe(9);
  });

  it('upserts and reads', () => {
    store.upsertProject(project);
    store.upsertProject({ ...project, name: 'Q', checkCommand: 'make' });
    expect(store.listProjects()).toEqual([{ ...project, name: 'Q', checkCommand: 'make' }]);
    expect(store.getProject(1)?.name).toBe('Q');
    expect(store.getProject(2)).toBeNull();
  });
});

describe('lanes', () => {
  it('inserts, updates and deletes', () => {
    store.upsertProject(project);
    const lane = store.saveLane({ pmProjectId: 1, pmTaskListId: 10, name: 'L', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    expect(lane.id).toBeGreaterThan(0);
    expect(store.saveLane({ ...lane, enabled: false }).enabled).toBe(false);
    expect(store.listLanes()).toEqual([{ ...lane, enabled: false }]);
    store.deleteLane(lane.id);
    expect(store.listLanes()).toEqual([]);
  });
});

describe('runs', () => {
  it('tracks the run lifecycle', () => {
    const run = newRun(3);
    expect(run.status).toBe('running');
    expect(store.runningRunForLane(3)?.id).toBe(run.id);
    expect(store.runningRuns()).toHaveLength(1);
    store.finishRun(run.id, 'succeeded', null, 0.5);
    expect(store.runningRunForLane(3)).toBeNull();
    const done = store.getRun(run.id);
    expect(done).toMatchObject({ status: 'succeeded', error: null, costUsd: 0.5 });
    expect(done?.finishedAt).toEqual(expect.any(String));
    expect(store.listRuns(10)).toHaveLength(1);
  });

  it('stores the phase', () => {
    expect(newRun(1, 'plan').phase).toBe('plan');
    expect(newRun(1, 'review').phase).toBe('review');
  });

  it('finds a running run for any lane of a project', () => {
    store.upsertProject(project);
    store.upsertProject({ ...project, pmProjectId: 2 });
    const a = store.saveLane({ pmProjectId: 1, pmTaskListId: 10, name: 'A', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    const b = store.saveLane({ pmProjectId: 1, pmTaskListId: 11, name: 'B', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    store.saveLane({ pmProjectId: 2, pmTaskListId: 12, name: 'C', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    expect(store.runningRunForProject(1)).toBeNull();
    const run = newRun(b.id);
    expect(store.runningRunForProject(1)?.id).toBe(run.id);
    expect(store.runningRunForProject(2)).toBeNull();
    store.finishRun(run.id, 'succeeded', null, null);
    expect(store.runningRunForProject(1)).toBeNull();
    expect(a.id).not.toBe(b.id);
  });

  it('lists newest first with a limit', () => {
    const a = newRun(1);
    const b = newRun(1);
    expect(store.listRuns(1).map((r) => r.id)).toEqual([b.id]);
    expect(store.listRuns(5).map((r) => r.id)).toEqual([b.id, a.id]);
  });
});

describe('events', () => {
  it('numbers events per run from 1', () => {
    const a = newRun(1);
    const b = newRun(1);
    const ev = (runId: number) => ({ runId, ts: '2026-12-09T10:00:00.000Z', kind: 'assistant' as const, text: 'x', raw: { n: 1 } });
    expect([store.appendEvent(ev(a.id)).seq, store.appendEvent(ev(a.id)).seq, store.appendEvent(ev(a.id)).seq]).toEqual([1, 2, 3]);
    expect(store.appendEvent(ev(b.id)).seq).toBe(1);
    const after = store.eventsAfter(a.id, 1);
    expect(after.map((e) => e.seq)).toEqual([2, 3]);
    expect(after[0]?.raw).toEqual({ n: 1 });
  });
});

describe('cancel', () => {
  it('records a cancel request', () => {
    const run = newRun(1);
    expect(store.isCancelRequested(run.id)).toBe(false);
    store.requestCancel(run.id);
    expect(store.isCancelRequested(run.id)).toBe(true);
    expect(store.cancelReason(run.id)).toBe('manual');
  });

  it('records a shutdown reason', () => {
    const run = newRun(1);
    expect(store.cancelReason(run.id)).toBeNull();
    store.requestCancel(run.id, 'shutdown');
    expect(store.isCancelRequested(run.id)).toBe(true);
    expect(store.cancelReason(run.id)).toBe('shutdown');
  });
});

describe('blocks', () => {
  it('blocks and unblocks a task', () => {
    const run = newRun(1);
    store.block(7, run.id, 'failed');
    expect(store.blockedTaskIds().has(7)).toBe(true);
    expect(store.listBlocks()).toHaveLength(1);
    store.unblock(7);
    expect(store.blockedTaskIds().has(7)).toBe(false);
  });
});

describe('settings', () => {
  it('returns the fallback until written', () => {
    expect(store.getSetting('enabled', false)).toBe(false);
    store.setSetting('enabled', true);
    expect(store.getSetting('enabled', false)).toBe(true);
    store.setSetting('workingHours', { start: '09:00', end: '17:00' });
    expect(store.getSetting('workingHours', null)).toEqual({ start: '09:00', end: '17:00' });
    store.setSetting('pausedUntil', null);
    expect(store.getSetting<number | null>('pausedUntil', 5)).toBeNull();
  });
});

describe('migrations', () => {
  it('are idempotent', async () => {
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const file = join(mkdtempSync(join(tmpdir(), 'harness-db-')), 'h.db');
    openStore(file).upsertProject(project);
    expect(openStore(file).listProjects()).toHaveLength(1);
  });
});

describe('workflows', () => {
  const step = (position: number, agentId: number) => ({ position, agentId, inLoop: false, isGate: false, postComment: false, saveReport: false });

  it('replaces all steps on save and sorts them by position', () => {
    const [a, b, c] = store.listAgents();
    const wf = store.saveWorkflow({ pmProjectId: 1, name: 'W', maxLoops: 3, steps: [step(2, c!.id), step(0, a!.id), step(1, b!.id)] });
    expect(wf.steps.map((s) => s.agentId)).toEqual([a!.id, b!.id, c!.id]);
    const saved = store.saveWorkflow({ id: wf.id, pmProjectId: 1, name: 'W2', maxLoops: 2, steps: [step(1, a!.id), step(0, c!.id)] });
    expect(saved).toMatchObject({ name: 'W2', maxLoops: 2 });
    expect(store.getWorkflow(wf.id)!.steps.map((s) => [s.position, s.agentId, s.workflowId])).toEqual([
      [0, c!.id, wf.id],
      [1, a!.id, wf.id],
    ]);
    expect(store.listWorkflows(1)).toHaveLength(1);
    expect(store.listWorkflows(2)).toEqual([]);
  });

  it('deletes a workflow with its steps', () => {
    const [a] = store.listAgents();
    const wf = store.saveWorkflow({ pmProjectId: 1, name: 'W', maxLoops: 3, steps: [step(0, a!.id)] });
    store.deleteWorkflow(wf.id);
    expect(store.getWorkflow(wf.id)).toBeNull();
    const again = store.saveWorkflow({ pmProjectId: 1, name: 'X', maxLoops: 1, steps: [step(0, a!.id)] });
    expect(again.steps.map((s) => s.workflowId)).toEqual([again.id]);
    expect(store.listWorkflows()).toHaveLength(1);
  });

  it('saves, reads and deletes agents', () => {
    const agent = store.saveAgent({ name: 'A', instructions: 'i', model: 'haiku', effort: 'low', skill: null, mode: 'write' });
    expect(store.getAgent(agent.id)).toEqual(agent);
    store.saveAgent({ ...agent, name: 'B' });
    expect(store.getAgent(agent.id)!.name).toBe('B');
    store.deleteAgent(agent.id);
    expect(store.getAgent(agent.id)).toBeNull();
  });
});

describe('cron lanes and ledger', () => {
  it('finds a running run without a task for the project', () => {
    store.upsertProject(project);
    const lane = store.saveLane({ pmProjectId: 1, pmTaskListId: null, name: 'C', enabled: true, workflowId: 1, source: 'cron', cron: '0 * * * *', cronInstructions: 'look' });
    const run = store.createRun({ phase: 'read', laneId: lane.id, stepId: 3, stepName: 'Planer', pmTaskId: null, taskName: 'cron', model: 'sonnet', effort: 'high', startedAt: '2026-12-09T10:00:00.000Z', branch: '', worktreePath: '/repo' });
    expect(run).toMatchObject({ pmTaskId: null, stepId: 3, stepName: 'Planer' });
    expect(store.runningRunForProject(1)?.id).toBe(run.id);
  });

  it('lists the newest ledger entries first and updates the PR state', () => {
    const entry = (runId: number) => ({ laneId: 1, runId, createdAt: '2026-12-09T10:00:00.000Z', outcome: 'pr' as const, summary: 's', prUrl: 'u', prState: 'OPEN' as const });
    const first = store.addLedger(entry(1));
    store.addLedger(entry(2));
    store.addLedger(entry(3));
    expect(store.listLedger(1, 2).map((e) => e.runId)).toEqual([3, 2]);
    store.setLedgerPrState(first.id, 'MERGED');
    expect(store.listLedger(1, 5).at(-1)!.prState).toBe('MERGED');
  });

  it('keeps the last cron fire per lane', () => {
    expect(store.lastCronFire(4)).toBeNull();
    store.setLastCronFire(4, '2026-12-09T10:00:00.000Z');
    expect(store.lastCronFire(4)).toBe('2026-12-09T10:00:00.000Z');
    expect(store.lastCronFire(5)).toBeNull();
  });
});
