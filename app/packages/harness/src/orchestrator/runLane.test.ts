import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Lane, Project, RunEvent, RunPhase } from '@harness/shared';
import { openStore, type Store } from '../db/store.js';
import { seedWorkflow } from '../db/testWorkflow.js';
import { FakePmClient } from '../pm/fakeClient.js';
import type { PmTask } from '../pm/client.js';
import type { Outcome } from '../runner/parseClaude.js';
import type { RunClaudeOptions } from '../runner/spawnClaude.js';
import { resolveStatusLists, runLaneOnce, type Deps } from './runLane.js';

const LANE_LIST = 100;
const IN_PROGRESS = 200;
const IN_REVIEW = 300;

const lane: Lane = { id: 1, pmProjectId: 10, pmTaskListId: LANE_LIST, name: 'l', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null };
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
let prBodies: string[];
let written: { path: string; text: string }[];
let gitState: {
  current: string;
  changes: boolean[];
  heads: string[];
  check: { ok: boolean; output: string };
  protectedResults: string[][];
  leftover: string | null;
  branchError?: Error;
  startError?: Error;
  commitError?: Error;
  pushError?: Error;
  agentBranch?: string;
};
let results: Partial<Record<RunPhase, Outcome | Error>>;
let reports: Partial<Record<RunPhase, string>>;
let reviewQueue: string[];
let calls: { phase: RunPhase; options: RunClaudeOptions }[];
let writes: number;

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
      if (phase === 'implement') {
        writes += 1;
      }
      o.onEvent({ kind: 'assistant', text: 'radim', raw: { type: 'assistant' } });
      const text = phase === 'review' && reviewQueue.length > 0 ? reviewQueue.shift()! : (reports[phase] ?? '');
      o.onEvent({ kind: 'result', text, raw: { type: 'result' } });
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
        return gitState.agentBranch ?? gitState.current;
      },
      hasChanges: async () => {
        const n = gitCalls.filter((c) => c === 'hasChanges').length;
        gitCalls.push('hasChanges');
        return gitState.changes[n] ?? false;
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
      commitIfChanged: async (_p, msg) => {
        gitCalls.push(`commit ${msg}`);
        if (gitState.commitError) {
          throw gitState.commitError;
        }
        return gitState.leftover;
      },
      ensureGitignoreLine: async (_p, line) => {
        gitCalls.push(`gitignore ${line}`);
        return true;
      },
      headCommit: async () => {
        const n = gitCalls.filter((c) => c === 'head').length;
        gitCalls.push('head');
        return gitState.heads[n] ?? `h${writes}`;
      },
      startTaskBranch: async (_p, base, branch) => {
        gitCalls.push(`start ${base} ${branch}`);
        if (gitState.startError) {
          throw gitState.startError;
        }
        gitState.current = branch;
      },
      switchBranch: async (_p, branch) => {
        gitCalls.push(`switch ${branch}`);
        gitState.current = branch;
      },
      pushBranch: async (_p, branch) => {
        gitCalls.push(`push ${branch}`);
        if (gitState.pushError) {
          throw gitState.pushError;
        }
      },
      openPullRequest: async (_p, base, branch, title, body) => {
        gitCalls.push(`pr ${base} ${branch} ${title}`);
        prBodies.push(body);
        return 'https://github.com/o/r/pull/5';
      },
      pullRequestState: async () => 'OPEN',
      writeReport: async (_root, path, text) => {
        written.push({ path, text });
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
const promptOf = (phase: RunPhase, nth = 0) => {
  const args = calls.filter((c) => c.phase === phase)[nth]?.options.args ?? [];
  return args.at(-1) ?? '';
};
const harnessTexts = (runId: number) => store.eventsAfter(runId, 0).filter((e) => e.kind === 'harness').map((e) => e.text);
const noDashes = (text: string) => expect(text).not.toMatch(/[–—]| - /);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness-lane-'));
  store = openStore(join(dir, 'h.db'));
  store.upsertProject(project);
  seedWorkflow(store, 10);

  pm = new FakePmClient();
  pm.taskLists.set(10, lists());
  pm.tasks.set(7, { ...task });
  events = [];
  gitCalls = [];
  prBodies = [];
  written = [];
  gitState = { current: 'main', changes: [], heads: [], check: { ok: true, output: 'svi testovi prolaze' }, protectedResults: [], leftover: null };
  results = {};
  reports = {
    plan: 'Gledao sam kod.\n<plan>\nNapravi scripts/runer.js\n</plan>',
    implement: 'Report: done.',
    review: 'Summary.\n<verdict>READY WITH MINOR IMPROVEMENTS</verdict>\n<must_fix></must_fix>\n<should_improve>\nR2 add a test\n</should_improve>',
  };
  reviewQueue = [];
  calls = [];
  writes = 0;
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
  const BRANCH = 'agent/task-7-dodaj-dugme';
  const READY = '<verdict>READY</verdict>\n<must_fix></must_fix>\n<should_improve></should_improve>';
  const MINOR = 'Summary.\n<verdict>READY WITH MINOR IMPROVEMENTS</verdict>\n<must_fix></must_fix>\n<should_improve>\nR2 add a test\n</should_improve>';
  const NOT_READY = '<verdict>NOT READY</verdict>\n<must_fix>\nR1 add subtracts\n</must_fix>';

  beforeEach(() => {
    reports.review = READY;
  });

  it('success: branches from the base, plans, develops, reviews, pushes, opens a PR and moves to In Review', async () => {
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement', 'review']);
    expect(run?.phase).toBe('read');
    expect(run?.status).toBe('succeeded');
    expect(run?.error).toBeNull();
    expect(store.listRuns(10).map((r) => [r.phase, r.status, r.worktreePath, r.branch])).toEqual([
      ['read', 'succeeded', '/repo', BRANCH],
      ['write', 'succeeded', '/repo', BRANCH],
      ['read', 'succeeded', '/repo', BRANCH],
    ]);
    expect(calls.every((c) => c.options.cwd === '/repo')).toBe(true);
    expect(pmWrites()).toEqual([
      { method: 'moveTask', args: [7, IN_PROGRESS] },
      { method: 'addComment', args: [7, expect.stringContaining('The agent planned the task')] },
      { method: 'moveTask', args: [7, IN_REVIEW] },
      { method: 'addComment', args: [7, expect.stringContaining('The agent finished the task')] },
    ]);
    const c = comments()[1]!;
    expect(c).toContain(`Run #${run!.id} (Attack reviewer)`);
    expect(c).toContain(`directory /repo, branch ${BRANCH}`);
    expect(c).toContain('Commit: h1');
    expect(c).toContain('Pull request: https://github.com/o/r/pull/5');
    expect(c).toContain('Review: READY after 1 of 3');
    expect(c).toContain(`docs/reviews/run-${run!.id - 2}-step-2-loop-1.md`);
    expect(written).toEqual([{ path: `docs/reviews/run-${run!.id - 2}-step-2-loop-1.md`, text: READY }]);
    expect(c).toContain('Report: done.');
    expect(c).toContain('svi testovi prolaze');
    comments().forEach(noDashes);
    expect(gitCalls).toEqual([
      'branch /repo',
      'hasChanges',
      `start main ${BRANCH}`,
      'snapshot',
      'gitignore docs/reviews/',
      'commit chore: ignore docs/reviews/ (#7)',
      'head',
      'branch /repo',
      'protected',
      'hasChanges',
      'branch /repo',
      'head',
      'head',
      'protected',
      'branch /repo',
      'check pnpm test 600000',
      'protected',
      'commit agent: Dodaj dugme (#7)',
      'head',
      'head',
      'branch /repo',
      'protected',
      'hasChanges',
      'branch /repo',
      'head',
      'head',
      `push ${BRANCH}`,
      `pr main ${BRANCH} Dodaj dugme`,
      'hasChanges',
      'switch main',
    ]);
    expect(prBodies[0]).toContain('PM task #7');
    expect(prBodies[0]).toContain('Report: done.');
    noDashes(prBodies[0]!);
    expect(store.blockedTaskIds().size).toBe(0);
    expect(calls[0]!.options.timeoutMs).toBe(2_700_000);
    expect(existsSync(join(dir, 'mcp', `run-${run!.id}`, 'mcp-config.json'))).toBe(true);
  });

  it('passes the plan to development and the review starts with the skill and names the branch', async () => {
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(promptOf('plan')).not.toContain('Approved plan');
    expect(promptOf('implement')).toContain('Output of the first step:\n\nNapravi scripts/runer.js');
    expect(promptOf('implement')).toContain(`Branch: ${BRANCH}`);
    expect(promptOf('review').startsWith('/attack-review\n')).toBe(true);
    expect(promptOf('review')).not.toContain('docs/reviews/');
    expect(run?.status).toBe('succeeded');
    expect(promptOf('review')).toContain(`git diff main...HEAD`);
  });

  it('runs three development and review cycles, feeding each review into the next development', async () => {
    reviewQueue = [NOT_READY, MINOR, MINOR];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement', 'review', 'implement', 'review', 'implement', 'review']);
    expect(run?.status).toBe('succeeded');
    expect(promptOf('implement', 1)).toContain('Output of the previous step:\n\n<verdict>NOT READY</verdict>');
    expect(promptOf('implement', 1)).toContain(`docs/reviews/run-${run!.id - 6}-step-2-loop-1.md`);
    expect(promptOf('implement', 1)).toContain('R1 add subtracts');
    expect(promptOf('implement', 2)).toContain('R2 add a test');
    expect(promptOf('review', 2)).toContain('This is round 3 of at most 3.');
    expect(gitCalls.filter((c) => c.startsWith('commit'))).toEqual([
      'commit chore: ignore docs/reviews/ (#7)',
      'commit agent: Dodaj dugme (#7)',
      'commit agent: fixes after review 1, Dodaj dugme (#7)',
      'commit agent: fixes after review 2, Dodaj dugme (#7)',
    ]);
    expect(comments()[1]).toContain('READY WITH MINOR IMPROVEMENTS after 3 of 3');
    expect(prBodies[0]).toContain('R2 add a test');
    expect(store.listRuns(10).every((r) => r.status === 'succeeded')).toBe(true);
  });

  it('stops early when a later review is READY', async () => {
    reviewQueue = [MINOR, READY];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement', 'review', 'implement', 'review']);
    expect(run?.status).toBe('succeeded');
  });

  it('NOT READY after three cycles: committed on the branch, blocked, no push and no PR', async () => {
    reports.review = NOT_READY;
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toHaveLength(7);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('NOT READY after 3');
    expect(run?.error).toContain(BRANCH);
    expect(gitCalls.some((c) => c.startsWith('push') || c.startsWith('pr '))).toBe(false);
    expect(gitCalls.at(-1)).toBe('switch main');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[1]).toContain('R1 add subtracts');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a failed push still moves to review and says the PR was not created', async () => {
    gitState.pushError = new Error('no remote origin');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
    expect(comments()[1]).toContain('The pull request was not created: no remote origin');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, IN_REVIEW]]);
  });

  it('leftover files are committed by the harness and the agent commit counts as a change', async () => {
    gitState.leftover = 'c0ffee';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
    const dev = store.listRuns(10).find((r) => r.phase === 'write')!;
    expect(harnessTexts(dev.id)).toContain('commit c0ffee of the files the agent left uncommitted');
  });

  it('a dirty root blocks the task before any agent runs and before branching', async () => {
    gitState.changes = [true];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls).toEqual([]);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('uncommitted changes');
    expect(gitCalls.some((c) => c.startsWith('start'))).toBe(false);
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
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

  it('a branch that cannot be started blocks the task', async () => {
    gitState.startError = new Error('invalid reference: main');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls).toEqual([]);
    expect(run?.error).toContain(`could not start branch ${BRANCH} from main`);
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('planning questions block the task and return the root to the base branch', async () => {
    reports.plan = 'Nejasno.\n<questions>\n1. Koji jezik? Predlog: Node.\n</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.status).toBe('blocked');
    expect(run?.error).toBe('the agent has questions');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, LANE_LIST]]);
    expect(comments()[0]).toContain('Koji jezik? Predlog: Node.');
    expect(gitCalls.at(-1)).toBe('switch main');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('questions go to the project blocked list when set', async () => {
    store.upsertProject({ ...project, blockedListId: 400 });
    reports.plan = '<questions>Which color?</questions>';
    await runLaneOnce(deps(), lane, new Set());
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, 400]]);
  });

  it('a planning run without a plan block posts its whole output and goes on', async () => {
    reports.plan = 'Nothing to say.';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement', 'review']);
    expect(run?.status).toBe('succeeded');
    expect(comments()[0]).toContain('Plan:\nNothing to say.');
  });

  it('a planning run with an empty output fails', async () => {
    reports.plan = '  ';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.error).toContain('the planning run returned no output');
  });

  it('a planning run that changed files fails and the root stays on the task branch', async () => {
    gitState.changes = [false, true, true];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.error).toContain('planning run changed files');
    expect(gitCalls.some((c) => c.startsWith('switch'))).toBe(false);
    expect(harnessTexts(run!.id).some((t) => t.includes(`stays on branch ${BRANCH}`))).toBe(true);
  });

  it('a planning run that changed protected files fails', async () => {
    gitState.protectedResults = [['.claude/settings.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.error).toContain('.claude/settings.json');
    expect(comments()[0]).toContain('were not committed');
  });

  it('development questions block the task after committing the partial work, without a check', async () => {
    reports.implement = 'Stao sam.\n<questions>Which port?</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.status).toBe('blocked');
    expect(comments()[1]).toContain('Which port?');
    expect(gitCalls.some((c) => c.startsWith('check'))).toBe(false);
    expect(gitCalls).toContain('commit agent: Dodaj dugme (#7)');
  });

  it('an empty questions block is not a question', async () => {
    reports.implement = 'Done.\n<questions>\n</questions>';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
  });

  it('first development without any commit fails', async () => {
    gitState.heads = ['p', 'p', 'same', 'same'];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.error).toBe('the agent did not change any file');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('a fix cycle without new commits is allowed', async () => {
    reviewQueue = [MINOR, READY];
    gitState.heads = ['p', 'p', 'a', 'b', 'b', 'b', 'b', 'b', 'b', 'b'];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('succeeded');
  });

  it('an agent that leaves the task branch fails', async () => {
    gitState.agentBranch = 'main';
    const base = deps();
    gitState.agentBranch = undefined;
    const d: Deps = {
      ...base,
      runClaude: async (o) => {
        if (phaseOf(o) === 'implement') {
          gitState.agentBranch = 'other';
        }
        return base.runClaude(o);
      },
    };
    const run = await runLaneOnce(d, lane, new Set());
    expect(run?.error).toContain(`left branch ${BRANCH} for other`);
    expect(gitCalls.some((c) => c.startsWith('commit agent'))).toBe(false);
  });

  it('a failing check commits the work, goes to the review and fails with its output', async () => {
    gitState.check = { ok: false, output: 'FAIL test x' };
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement', 'review']);
    expect(promptOf('review')).toContain('The project check failed:\n\nFAIL test x');
    expect(run?.status).toBe('failed');
    expect(run?.error).toBe('the project check failed');
    expect(gitCalls.some((c) => c.startsWith('pr '))).toBe(false);
    expect(comments()[1]).toContain('FAIL test x');
    expect(gitCalls).toContain('commit agent: Dodaj dugme (#7)');
  });

  it('protected changes after development: never checks, commits or reviews', async () => {
    gitState.protectedResults = [[], ['.claude/settings.local.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.error).toContain('.claude/settings.local.json');
    expect(gitCalls.some((c) => c.startsWith('check') || c.startsWith('commit agent'))).toBe(false);
    expect(comments()[1]).toContain('by hand');
  });

  it('protected files created by the check: never commits or reviews', async () => {
    gitState.protectedResults = [[], [], ['.claude/settings.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(phases()).toEqual(['plan', 'implement']);
    expect(run?.error).toContain('.claude/settings.json');
    expect(gitCalls.some((c) => c.startsWith('commit agent'))).toBe(false);
  });

  it('a review without a verdict fails without a PR', async () => {
    reports.review = 'I looked at it.';
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.error).toContain('no verdict');
    expect(gitCalls.some((c) => c.startsWith('pr '))).toBe(false);
  });

  it('protected changes during the review fail', async () => {
    gitState.protectedResults = [[], [], [], ['.mcp.json']];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('.mcp.json');
  });

  it('a review that changed files fails', async () => {
    gitState.changes = [false, false, true, true];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.error).toContain('the review changed files');
  });

  it('a review that commits fails', async () => {
    gitState.heads = ['p', 'p', 'a', 'b', 'b', 'c'];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.error).toContain('the review committed or switched branch');
    expect(gitCalls.some((c) => c.startsWith('push'))).toBe(false);
  });

  it('a planning run that switches branch fails', async () => {
    const d = deps();
    const branch = d.git.currentBranch;
    let n = 0;
    d.git.currentBranch = async (root) => {
      n += 1;
      return n === 3 ? 'other' : branch(root);
    };
    const run = await runLaneOnce(d, lane, new Set());
    expect(phases()).toEqual(['plan']);
    expect(run?.error).toContain('the planning run committed or switched branch');
  });

  it('commit failing is a failure with block', async () => {
    gitState.commitError = new Error('commit refused');
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.error).toContain('commit refused');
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
    expect(gitCalls.some((c) => c.startsWith('push'))).toBe(false);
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

  it('shutdown cancel commits the partial work, moves back and does not block', async () => {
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
    expect(gitCalls).toContain('commit agent: Dodaj dugme (#7)');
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
  });
});
