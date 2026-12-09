import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Lane, Project, RunEvent, RunPhase } from '@harness/shared';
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
let gitState: {
  changes: boolean[];
  check: { ok: boolean; output: string };
  protectedResults: string[][];
  branchError?: Error;
  commitError?: Error;
};
let results: Partial<Record<RunPhase, Outcome | Error>>;
let reports: Record<RunPhase, string>;
let calls: { phase: RunPhase; options: RunClaudeOptions }[];

function phaseOf(o: RunClaudeOptions): RunPhase {
  const allowed = o.args[o.args.indexOf('--allowedTools') + 1] ?? '';
  if (allowed.split(',').includes('Agent')) {
    return 'review';
  }
  return allowed.split(',').includes('Edit') ? 'implement' : 'plan';
}

function deps(): Deps {
  return {
    store,
    pm,
    runClaude: async (o) => {
      const phase = phaseOf(o);
      calls.push({ phase, options: o });
      o.onEvent({ kind: 'assistant', text: 'radim', raw: { type: 'assistant' } });
      o.onEvent({ kind: 'result', text: reports[phase], raw: { type: 'result' } });
      const result = results[phase] ?? outcome();
      if (result instanceof Error) {
        throw result;
      }
      return result;
    },
    git: {
      currentBranch: async (root) => {
        gitCalls.push(`branch ${root}`);
        if (gitState.branchError) {
          throw gitState.branchError;
        }
        return 'main';
      },
      hasChanges: async () => {
        const n = gitCalls.filter((c) => c === 'hasChanges').length;
        gitCalls.push('hasChanges');
        return gitState.changes[n] ?? true;
      },
      protectedSnapshot: async () => {
        gitCalls.push('snapshot');
        return { head: 'h0', entries: {} };
      },
      protectedChanges: async (_root, snap) => {
        expect(snap.head).toBe('h0');
        const n = gitCalls.filter((c) => c === 'protected').length;
        gitCalls.push('protected');
        return gitState.protectedResults[n] ?? [];
      },
      runCheck: async (_p, cmd, timeoutMs) => {
        gitCalls.push(`check ${cmd} ${timeoutMs}`);
        return gitState.check;
      },
      commitAll: async (_p, msg) => {
        gitCalls.push(`commit ${msg}`);
        if (gitState.commitError) {
          throw gitState.commitError;
        }
        return 'abc123';
      },
      ensureGitignoreLine: async (_p, line) => {
        gitCalls.push(`gitignore ${line}`);
        return true;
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
const phases = () => calls.map((c) => c.phase);
const promptOf = (phase: RunPhase) => {
  const args = calls.find((c) => c.phase === phase)?.options.args ?? [];
  return args.at(-1) ?? '';
};
const harnessTexts = (runId: number) => store.eventsAfter(runId, 0).filter((e) => e.kind === 'harness').map((e) => e.text);
const noDashes = (text: string) => expect(text).not.toMatch(/[–—]| - /);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness-lane-'));
  store = openStore(join(dir, 'h.db'));
  store.upsertProject(project);
  pm = new FakePmClient();
  pm.taskLists.set(10, lists());
  pm.tasks.set(7, { ...task });
  events = [];
  gitCalls = [];
  gitState = { changes: [false, false, true], check: { ok: true, output: 'svi testovi prolaze' }, protectedResults: [] };
  results = {};
  reports = {
    plan: 'Gledao sam kod.\n<plan>\nNapravi scripts/runer.js\n</plan>',
    implement: 'Report: done.',
    review: 'Summary.\n<verdict>READY WITH MINOR IMPROVEMENTS</verdict>\n<must_fix></must_fix>\n<should_improve>\nR2 add a test\n</should_improve>',
  };
  calls = [];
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
  it('success: plans, implements, reviews, commits in the root and moves to In Review', async () => {
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement', 'review']);
    expect(run?.phase).toBe('review');
    expect(run?.status).toBe('succeeded');
    expect(run?.error).toBeNull();
    expect(store.listRuns(10).map((r) => [r.phase, r.status, r.worktreePath, r.branch])).toEqual([
      ['review', 'succeeded', '/repo', 'main'],
      ['implement', 'succeeded', '/repo', 'main'],
      ['plan', 'succeeded', '/repo', 'main'],
    ]);
    expect(calls.every((c) => c.options.cwd === '/repo')).toBe(true);
    expect(pmWrites()).toEqual([
      { method: 'moveTask', args: [7, IN_PROGRESS] },
      { method: 'addComment', args: [7, expect.stringContaining('The agent planned the task')] },
      { method: 'moveTask', args: [7, IN_REVIEW] },
      { method: 'addComment', args: [7, expect.stringContaining('The agent finished the task')] },
    ]);
    expect(comments()[0]).toContain('Napravi scripts/runer.js');
    const c = comments()[1]!;
    expect(c).toContain(`Run #${run!.id} (review)`);
    expect(c).toContain('directory /repo, branch main');
    expect(c).toContain('abc123');
    expect(c).toContain('Review: READY WITH MINOR IMPROVEMENTS');
    expect(c).toContain(`docs/reviews/task-7-run-${run!.id}.md`);
    expect(c).toContain('R2 add a test');
    expect(c).toContain('Report: done.');
    expect(c).toContain('svi testovi prolaze');
    comments().forEach(noDashes);
    expect(gitCalls).toEqual([
      'branch /repo',
      'hasChanges',
      'snapshot',
      'protected',
      'hasChanges',
      'protected',
      'hasChanges',
      'check pnpm test 600000',
      'protected',
      'gitignore docs/reviews/',
      'protected',
      'commit agent: Dodaj dugme (#7)',
      'protected',
    ]);
    expect(store.blockedTaskIds().size).toBe(0);
    expect(calls[0]!.options.timeoutMs).toBe(2_700_000);
    expect(existsSync(join(dir, 'mcp', `run-${run!.id}`, 'mcp-config.json'))).toBe(true);
  });

  it('passes the plan to the implementation and the review starts with the skill', async () => {
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(promptOf('plan')).not.toContain('Approved plan');
    expect(promptOf('implement')).toContain('Approved plan:\n\nNapravi scripts/runer.js');
    expect(promptOf('review').startsWith('/attack-review implementation')).toBe(true);
    expect(promptOf('review')).toContain(`docs/reviews/task-7-run-${run!.id}.md`);
  });

  it('a dirty root blocks the task before any agent runs', async () => {
    gitState.changes = [true];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls).toEqual([]);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('uncommitted changes');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[0]).toContain('/repo');
    noDashes(comments()[0]!);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a root that cannot be read blocks the task', async () => {
    gitState.branchError = new Error('detached HEAD');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls).toEqual([]);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('detached HEAD');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('planning questions block the task without an implementation', async () => {
    reports.plan = 'Nejasno.\n<questions>\n1. Koji jezik? Predlog: Node.\n</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.status).toBe('blocked');
    expect(run?.error).toBe('the agent has questions');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('The agent has questions');
    expect(comments()[0]).toContain('Koji jezik? Predlog: Node.');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('questions go to the project blocked list when set', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    reports.plan = '<questions>Which color?</questions>';
    await runLaneOnce(deps(), lane, new Set());
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, 400]]);
  });

  it('a planning run without questions or a plan fails', async () => {
    reports.plan = 'Nothing to say.';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('neither questions nor a plan');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a planning run that changed files fails before the implementation', async () => {
    gitState.changes = [false, true];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('planning run changed files');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a planning run that changed protected files fails', async () => {
    gitState.protectedResults = [['.claude/settings.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.error).toContain('.claude/settings.json');
    expect(comments()[0]).toContain('were not committed');
  });

  it('implementation questions block the task', async () => {
    reports.implement = 'Stao sam.\n<questions>Which port?</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.phase).toBe('implement');
    expect(run?.status).toBe('blocked');
    expect(comments()[1]).toContain('Which port?');
    expect(gitCalls.some((c) => c.startsWith('commit') || c.startsWith('check'))).toBe(false);
  });

  it('an empty questions block is not a question', async () => {
    reports.implement = 'Done.\n<questions>\n</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
  });

  it('implementation without changes fails', async () => {
    gitState.changes = [false, false, false];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.status).toBe('failed');
    expect(run?.error).toBe('the agent did not change any file');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a failing check fails with its output and skips the review', async () => {
    gitState.check = { ok: false, output: 'FAIL test x' };
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.status).toBe('failed');
    expect(comments()[1]).toContain('FAIL test x');
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
  });

  it('protected changes after the implementation: never reviews or commits', async () => {
    gitState.protectedResults = [[], ['.claude/settings.local.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('.claude/settings.local.json');
    expect(gitCalls.some((c) => c.startsWith('check') || c.startsWith('commit'))).toBe(false);
    expect(comments()[1]).toContain('by hand');
    expect(comments()[1]).not.toContain('Human');
  });

  it('protected files created by the check: never reviews or commits', async () => {
    gitState.protectedResults = [[], [], ['.claude/settings.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.error).toContain('.claude/settings.json');
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
  });

  it('review NOT READY: no commit, blocked, comment lists the findings and the report', async () => {
    reports.review = '<verdict>NOT READY</verdict>\n<must_fix>\nR1 add subtracts\n</must_fix>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement', 'review']);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('NOT READY');
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[1]).toContain('R1 add subtracts');
    expect(comments()[1]).toContain(`docs/reviews/task-7-run-${run!.id}.md`);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a review without a verdict fails without a commit', async () => {
    reports.review = 'I looked at it.';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('no verdict');
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
  });

  it('review READY commits and says so', async () => {
    reports.review = '<verdict>READY</verdict>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
    expect(comments()[1]).toContain('Review: READY.');
    expect(comments()[1]).not.toContain('Should improve');
  });

  it('protected changes during the review: no commit', async () => {
    gitState.protectedResults = [[], [], [], ['.mcp.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
  });

  it('protected files found in the new commit: failed, not moved to review', async () => {
    gitState.protectedResults = [[], [], [], [], ['.mcp.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('abc123');
    expect(comments()[1]).toContain('was not moved to review');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('commit failing is a failure with block', async () => {
    gitState.commitError = new Error('nothing to commit');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('nothing to commit');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a failed planning run moves the task to the blocked list', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    results.plan = outcome({ status: 'failed', error: 'timeout 45 min', costUsd: 1 });
    reports.plan = 'no plan';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toBe('timeout 45 min');
    expect(run?.costUsd).toBe(1);
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, 400]]);
    expect(comments()[0]).toContain('released in the monitor');
    expect(comments()[0]).not.toContain('Human');
  });

  it('runClaude throwing is a failed run, finished once', async () => {
    results.implement = new Error('spawn boom');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('spawn boom');
    expect(store.runningRuns()).toEqual([]);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('limited: moves back to the agent list without block and pauses', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    results.review = outcome({ status: 'limited', error: 'limit', resetsAt: 1_800_000_000 });
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('limited');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[1]).toContain(new Date(1_800_000_000_000).toISOString());
    expect(store.blockedTaskIds().size).toBe(0);
    expect(store.getSetting('pausedUntil', null)).toBe(1_800_000_000);
    expect(gitCalls.some((c) => c.startsWith('commit'))).toBe(false);
  });

  it('manual cancel blocks with the manual label', async () => {
    results.plan = outcome({ status: 'canceled', error: 'canceled' });
    const base = deps();
    const d: Deps = {
      ...base,
      runClaude: async (o) => {
        store.requestCancel(store.runningRuns()[0]!.id);
        return base.runClaude(o);
      },
    };
    const run = await runLaneOnce(d, lane, new Set());
    expect(run?.status).toBe('canceled');
    expect(comments()[0]).toContain('stopped by hand');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('shutdown cancel moves back and does not block', async () => {
    results.implement = outcome({ status: 'canceled', error: 'canceled' });
    const base = deps();
    const d: Deps = {
      ...base,
      runClaude: async (o) => {
        if (phaseOf(o) === 'implement') {
          store.requestCancel(store.runningRuns()[0]!.id, 'shutdown');
        }
        return base.runClaude(o);
      },
    };
    const run = await runLaneOnce(d, lane, new Set());
    expect(run?.status).toBe('canceled');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[1]).toContain('service shut down');
    expect(store.blockedTaskIds().size).toBe(0);
  });

  it('persists every agent event and forwards the persisted event', async () => {
    const run = await runLaneOnce(deps(), lane, new Set());
    const stored = store.eventsAfter(run!.id, 0);
    expect(stored.map((e) => e.kind)).toContain('result');
    expect(harnessTexts(run!.id).some((t) => t.startsWith('review verdict'))).toBe(true);
    const all = store.listRuns(10).flatMap((r) => store.eventsAfter(r.id, 0));
    expect(events).toHaveLength(all.length);
  });

  it('finishes the run exactly once when store.block throws', async () => {
    results.plan = outcome({ status: 'failed', error: 'puklo' });
    reports.plan = 'x';
    store.block = () => {
      throw new Error('disk pun');
    };
    const finish = vi.spyOn(store, 'finishRun');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(finish).toHaveBeenCalledTimes(1);
    expect(run?.error).toContain('disk pun');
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
  });

  it('move to In Progress failing propagates and writes nothing', async () => {
    pm.moveTask = async () => {
      throw new Error('pm down');
    };
    await expect(runLaneOnce(deps(), lane, new Set())).rejects.toThrow('pm down');
    expect(store.listRuns(10)).toEqual([]);
  });

  it('PM failure after the agent finished still finishes the run once', async () => {
    const orig = pm.moveTask.bind(pm);
    pm.moveTask = async (id, list) => {
      if (list === IN_REVIEW) {
        throw new Error('pm 500');
      }
      return orig(id, list);
    };
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
    expect(run?.error).toContain('pm 500');
    expect(harnessTexts(run!.id).some((t) => t.includes('pm 500'))).toBe(true);
  });
});
