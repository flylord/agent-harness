import { describe, expect, it } from 'vitest';
import type { Lane, Project, Run, RunEvent } from '@harness/shared';
import { groupActiveRuns, oneLine, tailEvents } from './activeRuns';

const run = (id: number, laneId: number, status: Run['status'] = 'running', startedAt = `2026-12-09T10:0${id}:00Z`): Run => ({
  id, phase: 'plan', stepId: null, stepName: null, laneId, pmTaskId: id, taskName: `T${id}`, model: 'sonnet', effort: 'high', status,
  startedAt, finishedAt: null, error: null, branch: 'main', worktreePath: '/x', costUsd: null,
});
const lane = (id: number, pmProjectId: number): Lane => ({ id, pmProjectId, pmTaskListId: id, name: 'l', enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
const project = (pmProjectId: number, name: string): Project => ({
  pmProjectId, name, repoPath: '/x', baseBranch: 'main', checkCommand: null, inProgressListName: 'a', inReviewListName: 'b', inProgressListId: null, inReviewListId: null,
});
const event = (seq: number, text: string): RunEvent => ({ runId: 1, seq, ts: '2026-12-09T10:00:00Z', kind: 'assistant', text, raw: null });

describe('groupActiveRuns', () => {
  it('keeps only running runs, grouped by project and sorted by name', () => {
    const groups = groupActiveRuns(
      [run(1, 1), run(2, 2), run(3, 1, 'succeeded'), run(4, 3)],
      [lane(1, 40), lane(2, 28), lane(3, 40)],
      [project(40, 'Test'), project(28, 'B2B')],
    );
    expect(groups.map((g) => [g.name, g.runs.map((r) => r.id)])).toEqual([
      ['B2B', [2]],
      ['Test', [1, 4]],
    ]);
  });

  it('names a run whose lane was deleted', () => {
    expect(groupActiveRuns([run(1, 9)], [], [])[0]?.name).toBe('Deleted list');
  });

  it('returns nothing without running runs', () => {
    expect(groupActiveRuns([run(1, 1, 'failed')], [lane(1, 40)], [])).toEqual([]);
  });
});

describe('tailEvents and oneLine', () => {
  it('takes the last non-empty events', () => {
    const events = [1, 2, 3, 4, 5, 6].map((n) => event(n, `e${n}`)).concat(event(7, '  '));
    expect(tailEvents(events, 5).map((e) => e.seq)).toEqual([2, 3, 4, 5, 6]);
  });

  it('flattens and cuts long text', () => {
    expect(oneLine('a\n  b\tc')).toBe('a b c');
    expect(oneLine('x'.repeat(300), 10)).toBe('xxxxxxx...');
  });
});
