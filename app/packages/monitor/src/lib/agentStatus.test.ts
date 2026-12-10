import { describe, expect, it } from 'vitest';
import type { Lane, Project, Run } from '@harness/shared';
import type { Settings } from './api';
import { agentStatus, inWorkingHours } from './agentStatus';

const lane = (enabled = true): Lane => ({ id: 1, pmProjectId: 28, pmTaskListId: 200, name: 'Agent', enabled, workflowId: 1, source: 'pm_list', cron: null, cronInstructions: null });
const run = (status: Run['status']): Run => ({
  id: 1, laneId: 1, pmTaskId: 5, taskName: 'T', model: 'sonnet', effort: 'medium', status,
  phase: 'implement', stepId: null, stepName: null, startedAt: '2026-12-09T10:00:00Z', finishedAt: null, error: null, branch: 'agent/task-5', worktreePath: '/x', costUsd: null,
});
const settings = (s: Partial<Settings> = {}): Settings => ({ workingHours: null, pausedUntil: null, ...s });
const proj = (enabled = true, pmProjectId = 28): Project => ({
  pmProjectId, name: 'P', repoPath: '/p', baseBranch: 'master', checkCommand: null, inProgressListName: '', inReviewListName: '',
  inProgressListId: 1, inReviewListId: 2, blockedListId: null, enabled,
});
const at = (h: number, m = 0) => new Date(2026, 11, 9, h, m);

describe('agentStatus', () => {
  it('disabled when no project is on, even with a running run', () => {
    expect(agentStatus(settings(), [proj(false)], [lane()], [run('running')], at(12))).toEqual({ kind: 'disabled' });
    expect(agentStatus(settings(), [], [lane()], [], at(12))).toEqual({ kind: 'disabled' });
  });
  it('noLanes when the enabled lanes belong only to projects that are off', () => {
    expect(agentStatus(settings(), [proj(true, 1), proj(false, 28)], [lane()], [], at(12))).toEqual({ kind: 'noLanes' });
  });
  it('noLanes when only disabled lanes', () => {
    expect(agentStatus(settings(), [proj()], [lane(false)], [], at(12))).toEqual({ kind: 'noLanes' });
  });
  it('paused uses seconds', () => {
    const now = at(12);
    const pausedUntil = Math.floor(now.getTime() / 1000) + 60;
    const s = agentStatus(settings({ pausedUntil }), [proj()], [lane()], [], now);
    expect(s.kind).toBe('paused');
    if (s.kind === 'paused') {
      expect(s.until.getTime()).toBe(pausedUntil * 1000);
    }
    expect(agentStatus(settings({ pausedUntil: Math.floor(now.getTime() / 1000) - 1 }), [proj()], [lane()], [], now).kind).toBe('ready');
  });
  it('offHours across midnight', () => {
    const s = settings({ workingHours: { start: '22:00', end: '06:00' } });
    expect(agentStatus(s, [proj()], [lane()], [], at(12))).toEqual({ kind: 'offHours', start: '22:00', end: '06:00', resumesAt: '22:00' });
    expect(agentStatus(s, [proj()], [lane()], [], at(23)).kind).toBe('ready');
    expect(agentStatus(s, [proj()], [lane()], [], at(5, 59)).kind).toBe('ready');
  });
  it('start equal end means always', () => {
    expect(inWorkingHours({ start: '09:00', end: '09:00' }, at(3))).toBe(true);
  });
  it('working lists running runs', () => {
    const s = agentStatus(settings(), [proj()], [lane()], [run('running'), run('failed')], at(12));
    expect(s.kind).toBe('working');
    if (s.kind === 'working') {
      expect(s.runs).toHaveLength(1);
    }
  });
  it('ready otherwise', () => {
    expect(agentStatus(settings(), [proj()], [lane()], [run('succeeded')], at(12))).toEqual({ kind: 'ready' });
  });
});
