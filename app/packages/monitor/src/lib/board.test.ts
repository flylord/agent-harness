import { describe, expect, it } from 'vitest';
import type { Lane, Project, Run } from '@harness/shared';
import type { Block, PmTaskList } from './api';
import { classifyBoard, projectOfBlock } from './board';

const project: Project = {
  pmProjectId: 28, name: 'B2B', repoPath: '/x', baseBranch: 'master', checkCommand: null,
  inProgressListName: 'In Progress', inReviewListName: 'In Review', inProgressListId: 122, inReviewListId: 123,
};
const lane = (id: number, pmProjectId: number, pmTaskListId: number): Lane => ({ id, pmProjectId, pmTaskListId, name: `L${id}`, enabled: true, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
const lanes = [lane(1, 28, 200), lane(2, 28, 201), lane(9, 99, 300)];
const list = (id: number, tasks: [number, number][]): PmTaskList => ({ id, name: `List ${id}`, finishedTask: false, tasks: tasks.map(([tid, position]) => ({ id: tid, name: `Task ${tid}`, position })) });
const run = (id: number, laneId: number, pmTaskId: number, status: Run['status']): Run => ({
  id, laneId, pmTaskId, taskName: `Task ${pmTaskId}`, model: 'sonnet', effort: 'medium', status,
  phase: 'implement', stepId: null, stepName: null, startedAt: '2026-12-09T10:00:00Z', finishedAt: null, error: null, branch: `agent/task-${pmTaskId}`, worktreePath: '/x', costUsd: null,
});
const block = (pmTaskId: number, runId: number): Block => ({ pmTaskId, runId, reason: 'pao', createdAt: '2026-12-09T10:00:00Z' });

describe('classifyBoard', () => {
  it('waiting sorted by position with next per list', () => {
    const b = classifyBoard(project, [list(200, [[11, 1], [10, 0]]), list(201, [[20, 0]])], lanes, [], []);
    expect(b.waiting.map((t) => t.id)).toEqual([10, 11, 20]);
    expect(b.waiting.map((t) => t.next)).toEqual([true, false, true]);
  });
  it('running task only in working', () => {
    const b = classifyBoard(project, [list(200, [[10, 0]])], lanes, [run(1, 1, 10, 'running')], []);
    expect(b.working.map((t) => t.id)).toEqual([10]);
    expect(b.waiting).toEqual([]);
  });
  it('blocked wins over list', () => {
    const b = classifyBoard(project, [list(200, [[10, 0]])], lanes, [run(1, 1, 10, 'failed')], [block(10, 1)]);
    expect(b.blocked.map((t) => t.id)).toEqual([10]);
    expect(b.waiting).toEqual([]);
  });
  it('working shows every task of the in progress list', () => {
    const b = classifyBoard(project, [list(122, [[560, 0]])], lanes, [], []);
    expect(b.working.map((t) => t.id)).toEqual([560]);
  });
  it('blocked shows every task of the blocked list', () => {
    const b = classifyBoard({ ...project, blockedListId: 125 }, [list(125, [[70, 0]])], lanes, [], []);
    expect(b.blocked.map((t) => t.id)).toEqual([70]);
  });
  it('review carries latest run', () => {
    const b = classifyBoard(project, [list(123, [[10, 0]])], lanes, [run(3, 1, 10, 'failed'), run(7, 1, 10, 'succeeded')], []);
    expect(b.review[0]?.run?.id).toBe(7);
  });
  it('other project ignored', () => {
    const b = classifyBoard(project, [list(300, [[30, 0]])], lanes, [run(5, 9, 31, 'failed')], [block(31, 5)]);
    expect([...b.waiting, ...b.working, ...b.review, ...b.blocked]).toEqual([]);
  });
});

describe('projectOfBlock', () => {
  it('returns null when lane deleted', () => {
    expect(projectOfBlock(block(10, 1), [run(1, 77, 10, 'failed')], lanes)).toBeNull();
  });
  it('returns project through run and lane', () => {
    expect(projectOfBlock(block(10, 1), [run(1, 2, 10, 'failed')], lanes)).toBe(28);
  });
});
