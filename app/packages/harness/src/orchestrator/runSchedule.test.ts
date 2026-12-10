import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Lane, Project } from '@harness/shared';
import { openStore, type Store } from '../db/store.js';
import { FakePmClient } from '../pm/fakeClient.js';
import type { Outcome } from '../runner/parseClaude.js';
import type { Deps } from './runLane.js';
import { runScheduleOnce } from './runSchedule.js';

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
let lane: Lane;
let gitCalls: string[];
let report: string;
let heads: string[];
let dirty: boolean;
let prStates: Record<string, 'OPEN' | 'MERGED' | 'CLOSED'>;
let prompts: string[];
let prError: boolean;
const firedAt = new Date(2026, 11, 10, 3, 0);

function outcome(): Outcome {
  return { status: 'succeeded', error: null, costUsd: 0.25, resetsAt: null, sessionId: 's' };
}

function deps(): Deps {
  return {
    store,
    pm,
    runClaude: async (o) => {
      prompts.push(o.args.join(' '));
      o.onEvent({ kind: 'result', text: report, raw: null });
      return outcome();
    },
    git: {
      currentBranch: async () => 'agent/nocni-20261210-0300',
      hasChanges: async () => dirty,
      protectedSnapshot: async () => ({ head: 'h', entries: {} }),
      protectedChanges: async () => [],
      ensureGitignoreLine: async () => false,
      runCheck: async () => ({ ok: true, output: 'ok' }),
      commitIfChanged: async () => null,
      headCommit: async () => heads.shift() ?? 'last',
      startTaskBranch: async (_p, base, branch) => void gitCalls.push(`start ${base} ${branch}`),
      switchBranch: async (_p, branch) => void gitCalls.push(`switch ${branch}`),
      pushBranch: async (_p, branch) => void gitCalls.push(`push ${branch}`),
      openPullRequest: async (_p, base, branch, title, _body, draft) => {
        gitCalls.push(`pr ${base} ${branch} ${title} draft=${draft}`);
        return 'https://github.com/o/r/pull/9';
      },
      pullRequestState: async (_p, url) => {
        gitCalls.push(`state ${url}`);
        if (prError) {
          throw new Error('gh failed');
        }
        return prStates[url] ?? 'OPEN';
      },
      writeReport: async () => undefined,
    },
    config: { pmUrl: 'http://pm', pmToken: 'tok', port: 4780, dataDir: dir, claudeBin: 'claude' },
    now: () => new Date(2026, 11, 10, 3, 1),
    onEvent: () => undefined,
  };
}

function pmCalls(): number {
  return pm.calls.length;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness-cron-'));
  store = openStore(join(dir, 'h.db'));
  store.upsertProject(project);
  const developer = store.listAgents().find((a) => a.mode === 'write')!;
  const workflow = store.saveWorkflow({
    pmProjectId: 10,
    name: 'Nocni',
    maxLoops: 1,
    steps: [{ position: 0, agentId: developer.id, inLoop: false, isGate: false, postComment: false, saveReport: false }],
  });
  lane = store.saveLane({ pmProjectId: 10, pmTaskListId: null, name: 'cron', enabled: true, workflowId: workflow.id, source: 'cron', cron: '0 3 * * *', cronInstructions: 'Pocisti kod' });
  pm = new FakePmClient();
  gitCalls = [];
  report = 'uradjeno';
  heads = ['a', 'b', 'b'];
  dirty = false;
  prStates = {};
  prompts = [];
  prError = false;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const seedPr = (state: 'OPEN' | 'MERGED' | 'CLOSED') =>
  store.addLedger({ laneId: lane.id, runId: 0, createdAt: '2026-12-09T03:00:00.000Z', outcome: 'pr', summary: 'staro', prUrl: 'https://github.com/o/r/pull/1', prState: state });

describe('runScheduleOnce', () => {
  it('skips silently while an earlier pull request is still open', async () => {
    seedPr('OPEN');
    prStates['https://github.com/o/r/pull/1'] = 'OPEN';
    expect(await runScheduleOnce(deps(), lane, firedAt)).toBeNull();
    expect(store.listRuns(10)).toHaveLength(0);
    expect(gitCalls).toEqual(['state https://github.com/o/r/pull/1']);
    expect(pmCalls()).toBe(0);
  });

  it('logs a gh error each slot and keeps skipping for a recent open pull request', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    seedPr('OPEN');
    prError = true;
    expect(await runScheduleOnce(deps(), lane, firedAt)).toBeNull();
    expect(await runScheduleOnce(deps(), lane, firedAt)).toBeNull();
    expect(err).toHaveBeenCalledTimes(2);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('gh failed'));
    expect(store.listLedger(lane.id, 10)[0]!.prState).toBe('OPEN');
    expect(store.listRuns(10)).toHaveLength(0);
  });

  it('runs when a gh error persists for a pull request older than 7 days', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.addLedger({ laneId: lane.id, runId: 0, createdAt: '2026-12-02T03:00:00.000Z', outcome: 'pr', summary: 'staro', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' });
    prError = true;
    expect(await runScheduleOnce(deps(), lane, firedAt)).not.toBeNull();
    expect(store.listLedger(lane.id, 10).find((e) => e.runId === 0)!.prState).toBe('OPEN');
  });

  it('runs once the earlier pull request is merged and records the new state', async () => {
    seedPr('OPEN');
    prStates['https://github.com/o/r/pull/1'] = 'MERGED';
    const run = await runScheduleOnce(deps(), lane, firedAt);
    expect(run?.status).toBe('succeeded');
    expect(store.listLedger(lane.id, 10).at(-1)?.prState).toBe('MERGED');
    expect(prompts[0]).toContain('MERGED');
    expect(pmCalls()).toBe(0);
  });

  it('records no_work without a push', async () => {
    report = 'nista <no_work></no_work>';
    const run = await runScheduleOnce(deps(), lane, firedAt);
    expect(run?.taskName).toBe('Nocni');
    expect(run?.pmTaskId).toBeNull();
    const [entry] = store.listLedger(lane.id, 10);
    expect(entry).toMatchObject({ outcome: 'no_work', prUrl: null, runId: run!.id });
    expect(gitCalls.some((c) => c.startsWith('push'))).toBe(false);
    expect(gitCalls).toContain('switch main');
    expect(pmCalls()).toBe(0);
  });

  it('pushes and opens a draft pull request on success', async () => {
    report = 'x'.repeat(600);
    const run = await runScheduleOnce(deps(), lane, firedAt);
    expect(run?.status).toBe('succeeded');
    expect(gitCalls).toContain('start main agent/nocni-20261210-0300');
    expect(gitCalls).toContain('push agent/nocni-20261210-0300');
    expect(gitCalls).toContain('pr main agent/nocni-20261210-0300 Nocni draft=true');
    const [entry] = store.listLedger(lane.id, 10);
    expect(entry).toMatchObject({ outcome: 'pr', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN' });
    expect(entry!.summary).toHaveLength(500);
    expect(pmCalls()).toBe(0);
  });

  it('skips a dirty root without a block or a run', async () => {
    dirty = true;
    expect(await runScheduleOnce(deps(), lane, firedAt)).toBeNull();
    expect(store.listRuns(10)).toHaveLength(0);
    expect(store.blockedTaskIds().size).toBe(0);
    expect(store.listLedger(lane.id, 10)).toHaveLength(0);
    expect(pmCalls()).toBe(0);
  });

  it('records an error when the agent fails', async () => {
    heads = ['a', 'a'];
    report = '';
    const d = deps();
    d.runClaude = async () => ({ status: 'failed', error: 'puklo', costUsd: null, resetsAt: null, sessionId: null });
    const run = await runScheduleOnce(d, lane, firedAt);
    expect(run?.status).toBe('failed');
    expect(store.listLedger(lane.id, 10)[0]?.outcome).toBe('error');
    expect(pmCalls()).toBe(0);
  });
});
