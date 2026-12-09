import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Lane, Project, RunEvent } from '@harness/shared';
import { openStore, type Store } from '../db/store.js';
import { FakePmClient } from '../pm/fakeClient.js';
import type { PmTask } from '../pm/client.js';
import type { Outcome } from '../runner/parseClaude.js';
import type { RunClaudeOptions } from '../runner/spawnClaude.js';
import { resolveStatusLists, runLaneOnce, type Deps } from './runLane.js';

const LANE_LIST = 100;
const IN_PROGRESS = 200;
const IN_REVIEW = 300;

const lane: Lane = { id: 1, pmProjectId: 10, pmTaskListId: LANE_LIST, name: 'l', model: 'sonnet', effort: 'high', enabled: true };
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
const task: PmTask = { id: 7, name: 'Dodaj dugme', description: 'opis', taskListId: LANE_LIST, projectId: 10, predecessorIds: [], isFinished: false };

const lists = () => [
  { id: LANE_LIST, name: 'Agent', finishedTask: false, tasks: [{ id: 7, name: 'Dodaj dugme', position: 1 }] },
  { id: IN_PROGRESS, name: 'In Progress', finishedTask: false, tasks: [] },
  { id: IN_REVIEW, name: 'In Review', finishedTask: false, tasks: [] },
];

function outcome(over: Partial<Outcome> = {}): Outcome {
  return { status: 'succeeded', error: null, costUsd: 0.5, resetsAt: null, sessionId: 's', ...over };
}

let dir: string;
let store: Store;
let pm: FakePmClient;
let events: RunEvent[];
let gitCalls: string[];
let gitState: { changes: boolean; check: { ok: boolean; output: string }; protectedResults: string[][]; prepareError?: Error; commitError?: Error };
let claudeResult: Outcome | Error;
let claudeOptions: RunClaudeOptions | null;
let reportText: string;

function deps(): Deps {
  return {
    store,
    pm,
    runClaude: async (o) => {
      claudeOptions = o;
      o.onEvent({ kind: 'assistant', text: 'radim', raw: { type: 'assistant' } });
      o.onEvent({ kind: 'result', text: reportText, raw: { type: 'result' } });
      if (claudeResult instanceof Error) throw claudeResult;
      return claudeResult;
    },
    git: {
      prepareWorktree: async (repo, base, id) => {
        gitCalls.push(`prepare ${repo} ${base} ${id}`);
        if (gitState.prepareError) throw gitState.prepareError;
        return { path: `${repo}/.agent-worktrees/task-${id}`, branch: `agent/task-${id}` };
      },
      protectedChanges: async () => {
        const n = gitCalls.filter((c) => c === 'protected').length;
        gitCalls.push('protected');
        return gitState.protectedResults[n] ?? [];
      },
      hasChanges: async () => {
        gitCalls.push('hasChanges');
        return gitState.changes;
      },
      runCheck: async (_p, cmd, timeoutMs) => {
        gitCalls.push(`check ${cmd} ${timeoutMs}`);
        return gitState.check;
      },
      commitAll: async (_p, msg) => {
        gitCalls.push(`commit ${msg}`);
        if (gitState.commitError) throw gitState.commitError;
        return 'abc123';
      },
    },
    config: { pmUrl: 'http://pm', pmToken: 'tok', port: 4780, dataDir: dir, claudeBin: 'claude' },
    now: () => new Date('2026-12-09T10:00:00Z'),
    onEvent: (e) => events.push(e),
  };
}

const pmWrites = () => pm.calls.filter((c) => c.method === 'moveTask' || c.method === 'addComment');
const moves = () => pm.calls.filter((c) => c.method === 'moveTask').map((c) => c.args);
const comments = () => pm.calls.filter((c) => c.method === 'addComment').map((c) => c.args[1] as string);
const harnessTexts = (runId: number) => store.eventsAfter(runId, 0).filter((e) => e.kind === 'harness').map((e) => e.text);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness-lane-'));
  store = openStore(join(dir, 'h.db'));
  store.upsertProject(project);
  pm = new FakePmClient();
  pm.taskLists.set(10, lists());
  pm.tasks.set(7, { ...task });
  events = [];
  gitCalls = [];
  gitState = { changes: true, check: { ok: true, output: 'svi testovi prolaze' }, protectedResults: [] };
  claudeResult = outcome();
  claudeOptions = null;
  reportText = 'Report: done.';
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('resolveStatusLists', () => {
  it('finds lists by the project names', () => {
    expect(resolveStatusLists(lists(), project)).toEqual({ inProgress: IN_PROGRESS, inReview: IN_REVIEW });
  });

  it('prefers list ids over names when set', () => {
    const renamed = lists().map((l) => (l.id === IN_REVIEW ? { ...l, name: 'Pregled' } : l));
    expect(resolveStatusLists(renamed, { ...project, inProgressListId: IN_PROGRESS, inReviewListId: IN_REVIEW })).toEqual({ inProgress: IN_PROGRESS, inReview: IN_REVIEW });
    expect(() => resolveStatusLists(lists(), { ...project, inReviewListId: 999 })).toThrow('In Review');
  });

  it('throws naming the missing list', () => {
    expect(() => resolveStatusLists(lists().slice(0, 2), project)).toThrow('In Review');
  });
});

describe('runLaneOnce', () => {
  it('success: commits, moves to In Review and comments once', async () => {
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
    expect(run?.costUsd).toBe(0.5);
    expect(run?.error).toBeNull();
    expect(pmWrites()).toEqual([
      { method: 'moveTask', args: [7, IN_PROGRESS] },
      { method: 'moveTask', args: [7, IN_REVIEW] },
      { method: 'addComment', args: [7, expect.any(String)] },
    ]);
    const c = comments()[0];
    expect(c).toContain(`Run #${run!.id}`);
    expect(c).toContain('sonnet');
    expect(c).toContain('high');
    expect(c).toContain('agent/task-7');
    expect(c).toContain('abc123');
    expect(c).toContain('Report: done.');
    expect(c).not.toMatch(/[–—]| - /);
    expect(gitCalls).toEqual(['prepare /repo main 7', 'protected', 'protected', 'hasChanges', 'check pnpm test 600000', 'protected', 'commit agent: Dodaj dugme (#7)', 'protected']);
    expect(store.blockedTaskIds().size).toBe(0);
    expect(claudeOptions?.timeoutMs).toBe(2_700_000);
    expect(claudeOptions?.cwd).toBe('/repo/.agent-worktrees/task-7');
    expect(claudeOptions?.args).toContain(join(dir, 'mcp', `run-${run!.id}`, 'mcp-config.json'));
    expect(existsSync(join(dir, 'mcp', `run-${run!.id}`, 'mcp-config.json'))).toBe(true);
  });

  it('questions: comments them, moves to the blocked list and blocks, even with changes', async () => {
    reportText = 'Report.\n<questions>\nTask #5 must be done first. Should I wait?\n</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('blocked');
    expect(run?.error).toBe('the agent has questions');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('The agent has questions');
    expect(comments()[0]).toContain('Task #5 must be done first. Should I wait?');
    expect(comments()[0]).not.toMatch(/[–—]| - /);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
    expect(gitCalls.some((c) => c.startsWith('commit') || c.startsWith('check'))).toBe(false);
  });

  it('questions go to the project blocked list when set', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    reportText = '<questions>Which color?</questions>';
    await runLaneOnce(deps(), lane, new Set());
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, 400]]);
  });

  it('an empty questions block is not a question', async () => {
    reportText = 'Done.\n<questions>\n</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
  });

  it('persists every agent event and forwards the persisted event', async () => {
    const run = await runLaneOnce(deps(), lane, new Set());
    const stored = store.eventsAfter(run!.id, 0);
    expect(stored.map((e) => e.kind)).toContain('assistant');
    expect(stored.map((e) => e.kind)).toContain('result');
    expect(events).toEqual(stored);
    expect(harnessTexts(run!.id).length).toBeGreaterThanOrEqual(4);
  });

  it('succeeded without changes fails, moves back and blocks', async () => {
    gitState.changes = false;
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toBe('the agent did not change any file');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('the agent did not change any file');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
    expect(gitCalls).not.toContain('commit agent: Dodaj dugme (#7)');
  });

  it('succeeded with failing check fails with the check output', async () => {
    gitState.check = { ok: false, output: 'FAIL test x' };
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('FAIL test x');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
  });

  it('protected changes before the run: claude is not spawned, task is blocked with a comment', async () => {
    gitState.protectedResults = [['.claude/settings.json', 'pkg/.mcp.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(claudeOptions).toBeNull();
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('.claude/settings.json');
    expect(run?.error).toContain('pkg/.mcp.json');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('changed protected Claude configuration files');
    expect(comments()[0]).toContain('.claude/settings.json');
    expect(comments()[0]).toContain('pkg/.mcp.json');
    expect(comments()[0]).toContain('did not start');
    expect(comments()[0]).not.toContain('Human');
    expect(comments()[0]).not.toMatch(/[\u2013\u2014]| - /);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
    expect(gitCalls).toEqual(['prepare /repo main 7', 'protected']);
  });

  it('protected changes after a successful run: never commits, blocks, takes precedence', async () => {
    gitState.protectedResults = [[], ['.claude/settings.local.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(claudeOptions).not.toBeNull();
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('.claude/settings.local.json');
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
    expect(gitCalls.some((c) => c.startsWith('check'))).toBe(false);
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('.claude/settings.local.json');
    expect(comments()[0]).toContain('were not committed');
    expect(comments()[0]).toContain('by hand');
    expect(comments()[0]).not.toContain('Human');
    expect(comments()[0]).not.toMatch(/[\u2013\u2014]| - /);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('protected files created by the check: never commits', async () => {
    gitState.protectedResults = [[], [], ['.claude/settings.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('.claude/settings.json');
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[0]).toContain('.claude/settings.json');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('protected files found in the new commit: failed, blocked, not moved to review', async () => {
    gitState.protectedResults = [[], [], [], ['.mcp.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('abc123');
    expect(run?.error).toContain('.mcp.json');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('.mcp.json');
    expect(comments()[0]).toContain('was not moved to review');
    expect(comments()[0]).not.toMatch(/[\u2013\u2014]| - /);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('passes the base branch to the guard', async () => {
    const seen: string[] = [];
    const d = deps();
    const orig = d.git.protectedChanges;
    d.git.protectedChanges = async (p, b) => {
      seen.push(b);
      return orig(p, b);
    };
    await runLaneOnce(d, lane, new Set());
    expect(new Set(seen)).toEqual(new Set(['main']));
  });

  it('failed: moves back, comments, blocks', async () => {
    claudeResult = outcome({ status: 'failed', error: 'timeout 45 min', costUsd: 1 });
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toBe('timeout 45 min');
    expect(run?.costUsd).toBe(1);
    expect(pmWrites()).toEqual([
      { method: 'moveTask', args: [7, IN_PROGRESS] },
      { method: 'moveTask', args: [7, LANE_LIST] },
      { method: 'addComment', args: [7, expect.stringContaining('timeout 45 min')] },
    ]);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
    expect(gitCalls).toEqual(['prepare /repo main 7', 'protected']);
  });

  it('failed with a blocked list: moves the task to that list', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    claudeResult = outcome({ status: 'failed', error: 'timeout 45 min', costUsd: 1 });
    await runLaneOnce(deps(), lane, new Set());
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, 400]]);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('limited with a blocked list still moves back to the agent list', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    claudeResult = outcome({ status: 'limited', resetsAt: 2000000000 });
    await runLaneOnce(deps(), lane, new Set());
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
  });

  it('runClaude throwing is a failed run, finished once', async () => {
    claudeResult = new Error('spawn boom');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('spawn boom');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('limited: moves back without block and pauses', async () => {
    claudeResult = outcome({ status: 'limited', error: 'limit', resetsAt: 1_800_000_000 });
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('limited');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain(new Date(1_800_000_000_000).toISOString());
    expect(store.blockedTaskIds().size).toBe(0);
    expect(store.getSetting('pausedUntil', null)).toBe(1_800_000_000);
  });

  it('canceled: moves back, comments, blocks', async () => {
    claudeResult = outcome({ status: 'canceled', error: 'canceled' });
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('canceled');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[0]).toContain('stopped by hand');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('shutdown cancel: moves back, says harness stopped, does not block', async () => {
    claudeResult = outcome({ status: 'canceled', error: 'canceled' });
    const base = deps();
    const d: Deps = {
      ...base,
      runClaude: async (o) => {
        store.requestCancel(store.runningRuns()[0]!.id, 'shutdown');
        return base.runClaude(o);
      },
    };
    const run = await runLaneOnce(d, lane, new Set());
    expect(run?.status).toBe('canceled');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[0]).toContain('service shut down');
    expect(comments()[0]).toContain('is not blocked');
    expect(comments()[0]).not.toContain('stopped by hand');
    expect(comments()[0]).not.toContain('Human');
    expect(store.blockedTaskIds().size).toBe(0);
  });

  it('manual cancel stays blocked with the manual label', async () => {
    claudeResult = outcome({ status: 'canceled', error: 'canceled' });
    const base = deps();
    const d: Deps = {
      ...base,
      runClaude: async (o) => {
        store.requestCancel(store.runningRuns()[0]!.id);
        return base.runClaude(o);
      },
    };
    await runLaneOnce(d, lane, new Set());
    expect(comments()[0]).toContain('stopped by hand');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('failure comment has no Human and mentions the monitor', async () => {
    claudeResult = outcome({ status: 'failed', error: 'puklo' });
    await runLaneOnce(deps(), lane, new Set());
    expect(comments()[0]).not.toContain('Human');
    expect(comments()[0]).toContain('released in the monitor');
  });

  it('finishes the run exactly once when store.block throws', async () => {
    claudeResult = outcome({ status: 'failed', error: 'puklo' });
    const realBlock = store.block.bind(store);
    store.block = () => {
      throw new Error('disk pun');
    };
    const finish = vi.spyOn(store, 'finishRun');
    const run = await runLaneOnce(deps(), lane, new Set());
    store.block = realBlock;
    expect(finish).toHaveBeenCalledTimes(1);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('disk pun');
    expect(store.runningRuns()).toEqual([]);
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
  });

  it('finishes the run when setSetting throws on a limit', async () => {
    claudeResult = outcome({ status: 'limited', resetsAt: 1_800_000_000 });
    store.setSetting = () => {
      throw new Error('locked');
    };
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('limited');
    expect(run?.error).toContain('locked');
    expect(store.runningRuns()).toEqual([]);
  });

  it('returns null without writes when the task moved before start', async () => {
    pm.tasks.set(7, { ...task, taskListId: 999 });
    expect(await runLaneOnce(deps(), lane, new Set())).toBeNull();
    expect(pmWrites()).toEqual([]);
    expect(store.listRuns(10)).toEqual([]);
  });

  it('returns null when nothing to pick', async () => {
    expect(await runLaneOnce(deps(), lane, new Set([7]))).toBeNull();
    expect(pmWrites()).toEqual([]);
  });

  it('missing In Review list throws without moveTask', async () => {
    pm.taskLists.set(10, lists().slice(0, 2));
    await expect(runLaneOnce(deps(), lane, new Set())).rejects.toThrow('In Review');
    expect(pmWrites()).toEqual([]);
    expect(store.listRuns(10)).toEqual([]);
  });

  it('move to In Progress failing propagates and writes nothing', async () => {
    pm.moveTask = async () => {
      throw new Error('pm down');
    };
    await expect(runLaneOnce(deps(), lane, new Set())).rejects.toThrow('pm down');
    expect(store.listRuns(10)).toEqual([]);
    expect(store.blockedTaskIds().size).toBe(0);
  });

  it('prepareWorktree failing moves back, comments, blocks, finishes run failed', async () => {
    gitState.prepareError = new Error('worktree zauzet');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('worktree zauzet');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
    expect(claudeOptions).toBeNull();
  });

  it('commit failing is a failure with block', async () => {
    gitState.commitError = new Error('nothing to commit');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('nothing to commit');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('PM failure after the agent finished still finishes the run once', async () => {
    const orig = pm.moveTask.bind(pm);
    pm.moveTask = async (id, list) => {
      if (list === IN_REVIEW) throw new Error('pm 500');
      return orig(id, list);
    };
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
    expect(run?.error).toContain('pm 500');
    expect(run?.finishedAt).not.toBeNull();
    expect(harnessTexts(run!.id).some((t) => t.includes('pm 500'))).toBe(true);
    expect(comments()).toHaveLength(1);
  });

  it('PM failure on the failure path still blocks the task', async () => {
    claudeResult = outcome({ status: 'failed', error: 'x' });
    pm.addComment = async () => {
      throw new Error('comment 500');
    };
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('comment 500');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });
});
