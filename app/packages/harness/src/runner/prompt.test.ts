import { describe, expect, it } from 'vitest';
import type { Project } from '@harness/shared';
import type { PmComment, PmTask } from '../pm/client.js';
import { SYSTEM_APPEND, buildPrompt } from './prompt.js';

const task: PmTask = {
  id: 390,
  name: 'Odluke 34–42: upis u spec kase i plan B (dokumentacija)',
  description:
    'Specifikacija: docs/superpowers/specs/2026-11-26-odluke-34-42-design.md\nPlan: docs/superpowers/plans/2026-11-27-odluke-dokumentacija.md\nGrana: odluke-dokumentacija (iz main)',
  taskListId: 103,
  projectId: 23,
  predecessorIds: [],
  isFinished: false,
};

const project: Project = {
  pmProjectId: 23,
  name: 'Kasa za apoteku',
  repoPath: '/tmp/repo',
  baseBranch: 'main',
  checkCommand: null,
  inProgressListName: 'In Progress',
  inReviewListName: 'In Review',
  inProgressListId: null,
  inReviewListId: null,
};

const comments: PmComment[] = [
  { author: 'Prvi', content: 'prvi komentar', createdAt: '2026-11-27T08:00:00+00:00' },
  { author: 'Drugi', content: 'drugi komentar', createdAt: '2026-11-28T08:00:00+00:00' },
];

describe('buildPrompt', () => {
  it('contains title, id, project, branch and the description verbatim', () => {
    const p = buildPrompt(task, [], project);
    expect(p).toContain(task.name);
    expect(p).toContain(task.description as string);
    expect(p).toContain('390');
    expect(p).toContain('Kasa za apoteku');
    expect(p).toContain('agent/task-390');
    expect(p).toContain('pm');
  });

  it('lists comments oldest last', () => {
    const p = buildPrompt(task, [...comments].reverse(), project);
    expect(p.indexOf('prvi komentar')).toBeGreaterThan(-1);
    expect(p.indexOf('prvi komentar')).toBeLessThan(p.indexOf('drugi komentar'));
    expect(p).toContain('Drugi');
    expect(p).toContain('2026-11-28T08:00:00+00:00');
  });

  it('says there are no comments when empty', () => {
    expect(buildPrompt(task, [], project)).toContain('No comments.');
  });

  it('handles a null description', () => {
    expect(buildPrompt({ ...task, description: null }, [], project)).toContain('No description.');
  });

  it('template text has no dashes as punctuation', () => {
    const p = buildPrompt({ ...task, name: 'X', description: 'Y' }, [], project);
    expect(p).not.toMatch(/[–—]/);
    expect(p).not.toContain(' - ');
  });
});

describe('SYSTEM_APPEND', () => {
  it('contains the rules and no dashes', () => {
    expect(SYSTEM_APPEND).toContain('do not commit');
    expect(SYSTEM_APPEND).toContain('SSH');
    expect(SYSTEM_APPEND).toContain('assumptions');
    expect(SYSTEM_APPEND).toContain('report');
    expect(SYSTEM_APPEND).not.toMatch(/[–—]/);
    expect(SYSTEM_APPEND).not.toContain(' - ');
  });
});
