import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent, Lane, Project, Workflow } from '@harness/shared';
import { openStore, type Store } from '../db/store.js';
import { FakePmClient } from '../pm/fakeClient.js';
import type { RunClaudeOptions } from '../runner/spawnClaude.js';
import { runLaneOnce, type Deps } from './runLane.js';
import { runWorkflow } from './workflow.js';

const LANE_LIST = 100;
const IN_PROGRESS = 200;
const IN_REVIEW = 300;
const BRANCH = 'agent/task-7-dodaj-dugme';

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
let outputs: Record<string, string[]>;
let calls: { agent: string; prompt: string; model: string }[];
let gitCalls: string[];
let written: { path: string; text: string }[];
let checks: { ok: boolean; output: string }[];
let changes: boolean[];
let heads: string[];
let head: number;
let agents: Record<string, Agent>;

const READY = '<verdict>READY</verdict>\n<must_fix></must_fix>\n<should_improve></should_improve>';
const NOT_READY = '<verdict>NOT READY</verdict>\n<must_fix>\nR1 fix it\n</must_fix>';

function agentOf(o: RunClaudeOptions): string {
  const append = o.args[o.args.indexOf('--append-system-prompt') + 1] ?? '';
  return Object.keys(agents).find((name) => append.includes(`AGENT ${name}.`))!;
}

function deps(): Deps {
  return {
    store,
    pm,
    runClaude: async (o) => {
      const agent = agentOf(o);
      if (agents[agent]!.mode === 'write') {
        head += 1;
      }
      calls.push({ agent, prompt: o.args.at(-1)!, model: o.args[o.args.indexOf('--model') + 1]! });
      const text = outputs[agent]!.length > 1 ? outputs[agent]!.shift()! : outputs[agent]![0]!;
      o.onEvent({ kind: 'result', text, raw: { type: 'result' } });
      return { status: 'succeeded', error: null, costUsd: 0.1, resetsAt: null, sessionId: 's' };
    },
    git: {
      currentBranch: async () => BRANCH,
      hasChanges: async () => changes.shift() ?? false,
      protectedSnapshot: async () => ({ head: 'h0', entries: {} }),
      protectedChanges: async () => [],
      runCheck: async () => checks.shift() ?? { ok: true, output: 'ok' },
      commitIfChanged: async (_p, msg) => {
        gitCalls.push(`commit ${msg}`);
        return null;
      },
      ensureGitignoreLine: async () => false,
      headCommit: async () => heads.shift() ?? `h${head}`,
      startTaskBranch: async () => undefined,
      switchBranch: async () => undefined,
      pushBranch: async (_p, branch) => {
        gitCalls.push(`push ${branch}`);
      },
      openPullRequest: async () => {
        gitCalls.push('pr');
        return 'https://github.com/o/r/pull/5';
      },
      pullRequestState: async () => 'OPEN',
      writeReport: async (_root, path, text) => {
        written.push({ path, text });
      },
    },
    config: { pmUrl: 'http://pm', pmToken: 'tok', port: 4780, dataDir: dir, claudeBin: 'claude' },
    now: () => new Date('2026-12-10T10:00:00Z'),
    onEvent: () => undefined,
  };
}

function addAgent(name: string, mode: 'read' | 'write', model: 'sonnet' | 'opus' | 'haiku', skill: string | null = null): void {
  agents[name] = store.saveAgent({ name, instructions: `AGENT ${name}.`, model, effort: 'high', skill, mode });
}

type StepSpec = { agent: string; inLoop?: boolean; isGate?: boolean; postComment?: boolean; saveReport?: boolean };

function workflow(steps: StepSpec[], maxLoops = 3): Lane {
  const w: Workflow = store.saveWorkflow({
    pmProjectId: 10,
    name: 'T',
    maxLoops,
    steps: steps.map((s, i) => ({ position: i, agentId: agents[s.agent]!.id, inLoop: s.inLoop ?? false, isGate: s.isGate ?? false, postComment: s.postComment ?? false, saveReport: s.saveReport ?? false })),
  });
  return store.saveLane({ pmProjectId: 10, pmTaskListId: LANE_LIST, name: 'l', enabled: true, workflowId: w.id, source: 'pm_list', cron: null, cronInstructions: null });
}

const comments = () => pm.calls.filter((c) => c.method === 'addComment').map((c) => c.args[1] as string);
const moves = () => pm.calls.filter((c) => c.method === 'moveTask').map((c) => c.args);

const fullLoop = (maxLoops = 3, saveReport = true): Lane =>
  workflow(
    [
      { agent: 'Plan', postComment: true },
      { agent: 'Dev', inLoop: true },
      { agent: 'Rev', inLoop: true, isGate: true, saveReport },
    ],
    maxLoops,
  );

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness-wf-'));
  store = openStore(join(dir, 'h.db'));
  store.upsertProject(project);
  pm = new FakePmClient();
  pm.taskLists.set(10, [
    { id: LANE_LIST, name: 'Agent', finishedTask: false, tasks: [{ id: 7, name: 'Dodaj dugme', position: 1 }] },
    { id: IN_PROGRESS, name: 'In Progress', finishedTask: false, tasks: [] },
    { id: IN_REVIEW, name: 'In Review', finishedTask: false, tasks: [] },
  ]);
  pm.tasks.set(7, { id: 7, name: 'Dodaj dugme', description: 'opis', taskListId: LANE_LIST, projectId: 10, predecessorIds: [], isFinished: false });
  agents = {};
  addAgent('Plan', 'read', 'opus');
  addAgent('Dev', 'write', 'sonnet');
  addAgent('Rev', 'read', 'haiku', 'attack-review');
  outputs = { Plan: ['<plan>P1</plan>'], Dev: ['Dev report.'], Rev: [READY] };
  calls = [];
  gitCalls = [];
  written = [];
  checks = [];
  changes = [];
  heads = [];
  head = 0;
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('runWorkflow through runLaneOnce', () => {
  it('a workflow with only a developer: one run, a PR, no review in the comment', async () => {
    const lane = workflow([{ agent: 'Dev' }]);
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls.map((c) => c.agent)).toEqual(['Dev']);
    expect(store.listRuns(10)).toHaveLength(1);
    expect(run?.status).toBe('succeeded');
    expect(gitCalls).toContain('pr');
    expect(comments()).toHaveLength(1);
    expect(comments()[0]).toContain('The agent finished the task');
    expect(comments()[0]).not.toContain('Review:');
    expect(moves()).toEqual([[7, IN_PROGRESS], [7, IN_REVIEW]]);
  });

  it('two NOT READY with maxLoops 2: stop, no PR, 1 + 2*2 runs', async () => {
    const lane = fullLoop(2);
    outputs.Rev = [NOT_READY];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls.map((c) => c.agent)).toEqual(['Plan', 'Dev', 'Rev', 'Dev', 'Rev']);
    expect(store.listRuns(10)).toHaveLength(5);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('NOT READY after 2');
    expect(gitCalls.some((c) => c === 'pr' || c.startsWith('push'))).toBe(false);
    expect(gitCalls.filter((c) => c.startsWith('commit'))).toEqual(['commit agent: Dodaj dugme (#7)', 'commit agent: fixes after review 1, Dodaj dugme (#7)']);
  });

  it('a failed check in round 1 goes to the next steps, READY in round 2 opens a PR', async () => {
    const lane = fullLoop();
    checks = [{ ok: false, output: 'FAIL test x' }, { ok: true, output: 'all pass' }];
    outputs.Rev = [NOT_READY, READY];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls.map((c) => c.agent)).toEqual(['Plan', 'Dev', 'Rev', 'Dev', 'Rev']);
    expect(calls[2]!.prompt).toContain('The project check failed:\n\nFAIL test x');
    expect(calls[3]!.prompt).toContain('FAIL test x');
    expect(calls[3]!.prompt).toContain('R1 fix it');
    expect(calls[4]!.prompt).not.toContain('FAIL test x');
    expect(run?.status).toBe('succeeded');
    expect(gitCalls).toContain('pr');
  });

  it('a check still failing after the loop stops without a PR', async () => {
    const lane = fullLoop();
    checks = [{ ok: false, output: 'FAIL test x' }];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toBe('the project check failed');
    expect(comments().at(-1)).toContain('FAIL test x');
    expect(gitCalls).not.toContain('pr');
  });

  it('a gate without a verdict stops', async () => {
    const lane = fullLoop();
    outputs.Rev = ['looked at it'];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('no verdict');
    expect(gitCalls).not.toContain('pr');
  });

  it('a read step that leaves a changed file stops', async () => {
    const lane = fullLoop();
    changes = [false, true, true];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls.map((c) => c.agent)).toEqual(['Plan']);
    expect(run?.status).toBe('failed');
    expect(run?.error).toContain('changed files in the project root');
  });

  it('questions in the second step block the task with a PM comment', async () => {
    const lane = fullLoop();
    outputs.Dev = ['<questions>Which port?</questions>'];
    const run = await runLaneOnce(deps(), lane, new Set());
    expect(calls.map((c) => c.agent)).toEqual(['Plan', 'Dev']);
    expect(run?.status).toBe('blocked');
    expect(comments().at(-1)).toContain('Which port?');
    expect(store.blockedTaskIds()).toEqual(new Set([7]));
  });

  it('saveReport writes the gate output and the next write step gets it with the path', async () => {
    const lane = fullLoop();
    outputs.Rev = [NOT_READY, READY];
    const run = await runLaneOnce(deps(), lane, new Set());
    const first = Math.min(...store.listRuns(10).map((r) => r.id));
    expect(written.map((w) => w.path)).toEqual([`docs/reviews/run-${first}-step-2-loop-1.md`, `docs/reviews/run-${first}-step-2-loop-2.md`]);
    expect(written[0]!.text).toBe(NOT_READY);
    expect(calls[3]!.prompt).toContain(`docs/reviews/run-${first}-step-2-loop-1.md`);
    expect(comments().at(-1)).toContain(`docs/reviews/run-${first}-step-2-loop-2.md`);
    expect(run?.status).toBe('succeeded');
  });

  it('run rows carry the step name, mode as phase and the model of their agent', async () => {
    const lane = fullLoop();
    await runLaneOnce(deps(), lane, new Set());
    const runs = store.listRuns(10).reverse();
    expect(runs.map((r) => [r.stepName, r.phase, r.model])).toEqual([
      ['Plan', 'read', 'opus'],
      ['Dev', 'write', 'sonnet'],
      ['Rev', 'read', 'haiku'],
    ]);
    expect(runs.every((r) => r.stepId !== null)).toBe(true);
    expect(calls.map((c) => c.model)).toEqual(['opus', 'sonnet', 'haiku']);
  });

  it('the plan step posts its plan as a comment', async () => {
    const lane = fullLoop();
    await runLaneOnce(deps(), lane, new Set());
    expect(comments()[0]).toContain('Plan:\nP1');
  });
});

describe('runWorkflow for a cron source', () => {
  const ctx = async (steps: StepSpec[]) => {
    const lane = workflow(steps);
    const wf = store.getWorkflow(lane.workflowId)!;
    const d = deps();
    return {
      deps: d,
      project,
      lane,
      workflow: wf,
      agents: new Map(Object.values(agents).map((a) => [a.id, a])),
      source: { kind: 'cron' as const, instructions: 'Check deps', ledger: [] },
      root: '/repo',
      branch: BRANCH,
      snapshot: { head: 'h0', entries: {} },
      pmTaskId: null,
      taskName: 'l',
      emit: () => undefined,
      pmWrite: async () => undefined,
    };
  };

  it('<no_work> in any step gives no_work', async () => {
    outputs.Plan = ['nothing <no_work></no_work>'];
    const result = await runWorkflow(await ctx([{ agent: 'Plan', postComment: true }, { agent: 'Dev' }]));
    expect(result.kind).toBe('no_work');
    expect(calls.map((c) => c.agent)).toEqual(['Plan']);
    expect(pm.calls.filter((c) => c.method === 'addComment')).toEqual([]);
  });

  it('a first write step without a commit gives no_work', async () => {
    heads = ['same', 'same'];
    const result = await runWorkflow(await ctx([{ agent: 'Dev' }]));
    expect(result.kind).toBe('no_work');
  });
});
