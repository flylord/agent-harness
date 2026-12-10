import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Project } from '@harness/shared';
import { openStore, type Store } from '../db/store.js';
import { seedWorkflow } from '../db/testWorkflow.js';
import { FakePmClient } from '../pm/fakeClient.js';
import type { Outcome } from '../runner/parseClaude.js';
import type { Deps } from './runLane.js';
import { isActive, recoverLostRuns, Scheduler } from './scheduler.js';

const LANE_LIST = 100;
const project: Project = {
  pmProjectId: 10,
  name: 'Proj',
  repoPath: '/repo',
  baseBranch: 'main',
  checkCommand: 'pnpm test',
  inProgressListName: 'In Progress',
  inReviewListName: 'In Review',
  inProgressListId: null,
  inReviewListId: null,
};

let dir: string;
let store: Store;
let pm: FakePmClient;
let release: (o: Outcome) => void;
let claudeCalls: number;
let nowValue: Date;

const at = (h: number, m = 0): Date => new Date(2026, 11, 9, h, m);

function deps(): Deps {
  return {
    store,
    pm,
    runClaude: () => {
      claudeCalls += 1;
      return new Promise<Outcome>((resolve) => {
        release = resolve;
      });
    },
    git: {
      currentBranch: async () => 'main',
      hasChanges: async () => false,
      protectedSnapshot: async () => ({ head: 'h', entries: {} }),
      protectedChanges: async () => [],
      ensureGitignoreLine: async () => false,
      runCheck: async () => ({ ok: true, output: 'ok' }),
      commitIfChanged: async () => 'abc123',
      headCommit: async () => `h${claudeCalls}`,
      startTaskBranch: async () => undefined,
      switchBranch: async () => undefined,
      pushBranch: async () => undefined,
      openPullRequest: async () => 'https://github.com/o/r/pull/1',
      pullRequestState: async () => 'OPEN',
      writeReport: async () => undefined,
    },
    config: { pmUrl: 'http://pm', pmToken: 'tok', port: 4780, dataDir: dir, claudeBin: 'claude' },
    now: () => nowValue,
    onEvent: () => undefined,
  };
}

const addLane = (over: Partial<{ pmProjectId: number; enabled: boolean }> = {}) =>
  store.saveLane({ pmProjectId: 10, pmTaskListId: LANE_LIST, name: 'l', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null, ...over });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness-sched-'));
  store = openStore(join(dir, 'h.db'));
  seedWorkflow(store, 10);
  store.upsertProject(project);
  pm = new FakePmClient();
  pm.taskLists.set(10, [
    { id: LANE_LIST, name: 'Agent', finishedTask: false, tasks: [{ id: 7, name: 'Dodaj dugme', position: 1 }] },
    { id: 200, name: 'In Progress', finishedTask: false, tasks: [] },
    { id: 300, name: 'In Review', finishedTask: false, tasks: [] },
  ]);
  pm.tasks.set(7, { id: 7, name: 'Dodaj dugme', description: 'opis', taskListId: LANE_LIST, projectId: 10, predecessorIds: [], isFinished: false });
  claudeCalls = 0;
  nowValue = at(12);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const flush = () => new Promise((r) => setTimeout(r, 20));
const done: Outcome = { status: 'succeeded', error: null, costUsd: 0, resetsAt: null, sessionId: 's' };

describe('isActive', () => {
  it('is active without hours or pause, whatever the old global switch says', () => {
    store.setSetting('enabled', false);
    expect(isActive(store, at(12))).toBe(true);
  });

  it('is inactive outside a same day window', () => {
    store.setProjectEnabled(10, true);
    store.setSetting('workingHours', { start: '08:00', end: '20:00' });
    expect(isActive(store, at(21))).toBe(false);
    expect(isActive(store, at(9))).toBe(true);
    expect(isActive(store, at(20))).toBe(false);
  });

  it('handles a window spanning midnight', () => {
    store.setProjectEnabled(10, true);
    store.setSetting('workingHours', { start: '22:00', end: '06:00' });
    expect(isActive(store, at(23))).toBe(true);
    expect(isActive(store, at(5))).toBe(true);
    expect(isActive(store, at(12))).toBe(false);
  });

  it('treats start equal to end as always active', () => {
    store.setProjectEnabled(10, true);
    store.setSetting('workingHours', { start: '08:00', end: '08:00' });
    expect(isActive(store, at(3))).toBe(true);
  });

  it('is inactive until pausedUntil passes', () => {
    store.setProjectEnabled(10, true);
    const now = at(12);
    store.setSetting('pausedUntil', now.getTime() / 1000 + 60);
    expect(isActive(store, now)).toBe(false);
    store.setSetting('pausedUntil', now.getTime() / 1000);
    expect(isActive(store, now)).toBe(true);
  });
});

describe('Scheduler interval', () => {
  it('logs a failing tick instead of raising an unhandled rejection', async () => {
    store.setProjectEnabled(10, true);
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown): void => void unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.listLanes = () => {
      throw new Error('baza puklo');
    };
    const s = new Scheduler(deps(), 5);
    s.start();
    await new Promise((r) => setTimeout(r, 60));
    await s.stop();
    process.off('unhandledRejection', onUnhandled);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('baza puklo'));
    expect(unhandled).toEqual([]);
    errors.mockRestore();
  });
});

describe('Scheduler', () => {
  it('never runs two lanes of one project at the same time', async () => {
    store.setProjectEnabled(10, true);
    pm.taskLists.set(10, [
      { id: LANE_LIST, name: 'Agent', finishedTask: false, tasks: [{ id: 7, name: 'Dodaj dugme', position: 1 }] },
      { id: 600, name: 'Agent 2', finishedTask: false, tasks: [{ id: 8, name: 'Drugi', position: 1 }] },
      { id: 200, name: 'In Progress', finishedTask: false, tasks: [] },
      { id: 300, name: 'In Review', finishedTask: false, tasks: [] },
    ]);
    pm.tasks.set(8, { id: 8, name: 'Drugi', description: 'opis', taskListId: 600, projectId: 10, predecessorIds: [], isFinished: false });
    addLane();
    store.saveLane({ pmProjectId: 10, pmTaskListId: 600, name: 'l2', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    const s = new Scheduler(deps());
    await s.tick();
    await flush();
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(1);
    release(done);
    await s.stop();
  });

  it('starts only one run when ticked twice while it runs', async () => {
    store.setProjectEnabled(10, true);
    addLane();
    const s = new Scheduler(deps());
    await s.tick();
    await s.tick();
    await flush();
    await s.tick();
    expect(claudeCalls).toBe(1);
    expect(store.runningRuns()).toHaveLength(1);
    release(done);
    await s.stop();
    expect(store.runningRuns()).toHaveLength(0);
  });

  it('skips lanes of a disabled project and runs those of an enabled one', async () => {
    store.upsertProject({ ...project, pmProjectId: 11, name: 'Other' });
    pm.taskLists.set(11, [{ id: 500, name: 'Agent', finishedTask: false, tasks: [] }]);
    addLane();
    store.saveLane({ pmProjectId: 11, pmTaskListId: 500, name: 'o', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    const s = new Scheduler(deps());
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(0);
    store.setProjectEnabled(10, true);
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(1);
    expect(pm.calls.some((c) => c.method === 'listTaskLists' && c.args[0] === 11)).toBe(false);
  });

  it('does nothing when inactive or lane disabled', async () => {
    addLane();
    const s = new Scheduler(deps());
    await s.tick();
    store.setProjectEnabled(10, true);
    store.saveLane({ id: 1, pmProjectId: 10, pmTaskListId: LANE_LIST, name: 'l', enabled: false, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(0);
  });

  it('tick after stop launches nothing', async () => {
    store.setProjectEnabled(10, true);
    addLane();
    const s = new Scheduler(deps());
    await s.stop();
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(0);
  });

  it('a failing lane does not stop the others', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.upsertProject({ ...project, pmProjectId: 11, name: 'Broken' });
    store.setProjectEnabled(10, true);
    store.setProjectEnabled(11, true);
    pm.taskLists.set(11, [{ id: 500, name: 'Agent', finishedTask: false, tasks: [{ id: 404, name: 'Missing', position: 1 }] }]);
    store.saveLane({ pmProjectId: 11, pmTaskListId: 500, name: 'b', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
    addLane();
    const s = new Scheduler(deps());
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(1);
    expect(err).toHaveBeenCalledTimes(1);
    release(done);
    await s.stop();
  });

  it('start ticks on the interval and stop clears it', async () => {
    vi.useFakeTimers();
    try {
      store.setProjectEnabled(10, true);
      const s = new Scheduler(deps(), 1000);
      const tick = vi.spyOn(s, 'tick').mockResolvedValue();
      s.start();
      vi.advanceTimersByTime(3000);
      expect(tick).toHaveBeenCalledTimes(3);
      await s.stop();
      vi.advanceTimersByTime(3000);
      expect(tick).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('recoverLostRuns', () => {
  const newRun = (laneId: number) =>
    store.createRun({ phase: 'implement', laneId, pmTaskId: 7, taskName: 'Dodaj dugme', model: 'sonnet', effort: 'high', startedAt: '2026-12-09T10:00:00Z', branch: 'agent/task-7', worktreePath: '/w' });

  it('moves a lost run task to the blocked list when the project has one', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    const lane = addLane();
    newRun(lane.id);
    await recoverLostRuns(deps());
    expect(pm.calls.filter((c) => c.method === 'moveTask').map((c) => c.args)).toEqual([[7, 400]]);
  });

  it('marks running runs lost, blocks the task and returns it to the lane list', async () => {
    const lane = addLane();
    const run = newRun(lane.id);
    expect(await recoverLostRuns(deps())).toBe(1);
    expect(store.getRun(run.id)?.status).toBe('lost');
    expect(store.blockedTaskIds().has(7)).toBe(true);
    expect(pm.calls.filter((c) => c.method === 'moveTask').map((c) => c.args)).toEqual([[7, LANE_LIST]]);
    const comment = pm.calls.find((c) => c.method === 'addComment')?.args[1] as string;
    expect(comment).toContain(`#${run.id}`);
  });

  it('still counts and blocks when the PM fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lane = addLane();
    newRun(lane.id);
    pm.moveTask = async () => {
      throw new Error('pm dole');
    };
    expect(await recoverLostRuns(deps())).toBe(1);
    expect(store.blockedTaskIds().has(7)).toBe(true);
    expect(err).toHaveBeenCalledTimes(1);
  });

  it('skips PM moves when the lane is gone', async () => {
    const lane = addLane();
    const run = newRun(lane.id);
    store.deleteLane(lane.id);
    expect(await recoverLostRuns(deps())).toBe(1);
    expect(store.getRun(run.id)?.status).toBe('lost');
    expect(store.blockedTaskIds().has(7)).toBe(true);
    expect(pm.calls.filter((c) => c.method === 'moveTask')).toHaveLength(0);
  });

  it('returns 0 with nothing running', async () => {
    expect(await recoverLostRuns(deps())).toBe(0);
  });
});

describe('cron lanes', () => {
  const addCron = (cron = '0 3 * * *') =>
    store.saveLane({ pmProjectId: 10, pmTaskListId: null, name: 'c', enabled: true, workflowId: 1, source: 'cron', cron, cronInstructions: 'Pocisti' });

  it('runs only one of a cron slot and a PM lane of the same project in one tick', async () => {
    store.setProjectEnabled(10, true);
    nowValue = at(3, 1);
    addCron();
    addLane();
    const s = new Scheduler(deps());
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(1);
    release(done);
    await s.stop();
  });

  it('runs a due cron lane before a PM lane of the same project', async () => {
    store.setProjectEnabled(10, true);
    nowValue = at(3, 1);
    addLane();
    addCron();
    const s = new Scheduler(deps());
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(1);
    expect(store.runningRuns().filter((r) => r.pmTaskId === null)).toHaveLength(1);
    release(done);
    await s.stop();
  });

  it('records a fired slot even when the run is skipped and does not fire it again', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    store.setProjectEnabled(10, true);
    nowValue = at(2, 0);
    addLane();
    const cron = addCron();
    const s = new Scheduler(deps());
    await s.tick();
    await flush();
    nowValue = at(3, 1);
    await s.tick();
    await flush();
    expect(store.lastCronFire(cron.id)).toBe(at(3, 0).toISOString());
    expect(log).toHaveBeenCalledWith(expect.stringContaining('skipped'));
    release(done);
    await flush();
    await s.tick();
    await flush();
    expect(store.runningRuns().filter((r) => r.pmTaskId === null)).toHaveLength(0);
    if (store.runningRuns().length > 0) release(done);
    await s.stop();
  });

  it('logs and skips an invalid expression', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.setProjectEnabled(10, true);
    addCron('x');
    const s = new Scheduler(deps());
    await s.tick();
    await flush();
    expect(claudeCalls).toBe(0);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('cron'));
  });

  it('runNow reports busy while the project runs and missing for an unknown lane', async () => {
    store.setProjectEnabled(10, true);
    nowValue = at(12);
    const cron = addCron();
    const s = new Scheduler(deps());
    expect(s.runNow(999)).toBe('missing');
    expect(s.runNow(cron.id)).toBe('started');
    expect(s.runNow(cron.id)).toBe('busy');
    await flush();
    expect(claudeCalls).toBe(1);
    expect(store.runningRuns()[0]?.taskName).toBe('W');
    expect(s.runNow(cron.id)).toBe('busy');
    release(done);
    await s.stop();
  });

  it('runNow ticks a PM lane once', async () => {
    store.setProjectEnabled(10, true);
    const lane = addLane();
    const s = new Scheduler(deps());
    expect(s.runNow(lane.id)).toBe('started');
    await flush();
    expect(claudeCalls).toBe(1);
    release(done);
    await s.stop();
  });

  it('a restart with a running cron run only marks it lost', async () => {
    const cron = addCron();
    const run = store.createRun({ phase: 'write', laneId: cron.id, pmTaskId: null, taskName: 'W', model: 'sonnet', effort: 'high', startedAt: '2026-12-09T03:00:00Z', branch: 'agent/w-20261209-0300', worktreePath: '/repo' });
    expect(await recoverLostRuns(deps())).toBe(1);
    expect(store.getRun(run.id)?.status).toBe('lost');
    expect(pm.calls).toHaveLength(0);
  });
});
