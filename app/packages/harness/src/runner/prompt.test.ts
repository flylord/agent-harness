import { describe, expect, it } from 'vitest';
import type { Project } from '@harness/shared';
import type { PmComment, PmTask } from '../pm/client.js';
import { IMPLEMENT_SYSTEM_APPEND, PLAN_SYSTEM_APPEND, REVIEW_SYSTEM_APPEND, buildFixPrompt, buildPrompt, buildReviewPrompt } from './prompt.js';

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

const ctx = { root: '/tmp/repo', branch: 'main' };

const comments: PmComment[] = [
  { author: 'Prvi', content: 'prvi komentar', createdAt: '2026-11-27T08:00:00+00:00' },
  { author: 'Drugi', content: 'drugi komentar', createdAt: '2026-11-28T08:00:00+00:00' },
];

describe('buildPrompt', () => {
  it('contains title, id, project, root, branch and the description verbatim', () => {
    const p = buildPrompt(task, [], project, ctx, null);
    expect(p).toContain(task.name);
    expect(p).toContain(task.description as string);
    expect(p).toContain('390');
    expect(p).toContain('Kasa za apoteku');
    expect(p).toContain('/tmp/repo');
    expect(p).toContain('Branch: main');
    expect(p).toContain('relative to the project root');
    expect(p).not.toContain('agent/task-390');
    expect(p).not.toContain('Approved plan');
    expect(p).toContain('pm');
  });

  it('adds the approved plan when given', () => {
    const p = buildPrompt(task, [], project, ctx, 'Step one');
    expect(p).toContain('Approved plan:\n\nStep one');
  });

  it('lists comments oldest last', () => {
    const p = buildPrompt(task, [...comments].reverse(), project, ctx, null);
    expect(p.indexOf('prvi komentar')).toBeGreaterThan(-1);
    expect(p.indexOf('prvi komentar')).toBeLessThan(p.indexOf('drugi komentar'));
    expect(p).toContain('Drugi');
    expect(p).toContain('2026-11-28T08:00:00+00:00');
  });

  it('says there are no comments when empty', () => {
    expect(buildPrompt(task, [], project, ctx, null)).toContain('No comments.');
  });

  it('handles a null description', () => {
    expect(buildPrompt({ ...task, description: null }, [], project, ctx, null)).toContain('No description.');
  });

  it('template text has no dashes as punctuation', () => {
    const p = buildPrompt({ ...task, name: 'X', description: 'Y' }, [], project, ctx, 'Plan Z');
    expect(p).not.toMatch(/[–—]/);
    expect(p).not.toContain(' - ');
  });
});

describe('system prompts', () => {
  it('have no dashes as punctuation', () => {
    for (const text of [PLAN_SYSTEM_APPEND, IMPLEMENT_SYSTEM_APPEND, REVIEW_SYSTEM_APPEND]) {
      expect(text).not.toMatch(/[–—]/);
      expect(text).not.toContain(' - ');
      expect(text).toContain('never push');
      expect(text).toContain('SSH');
    }
  });

  it('planning forbids file changes and asks for questions or a plan', () => {
    expect(PLAN_SYSTEM_APPEND).toContain('Do not create, change or delete any file');
    expect(PLAN_SYSTEM_APPEND).toContain('superpowers:brainstorming');
    expect(PLAN_SYSTEM_APPEND).toContain('<questions>');
    expect(PLAN_SYSTEM_APPEND).toContain('<plan>');
  });

  it('only development commits', () => {
    expect(IMPLEMENT_SYSTEM_APPEND).toContain('Always commit your work');
    expect(PLAN_SYSTEM_APPEND).toContain('do not commit');
    expect(REVIEW_SYSTEM_APPEND).toContain('do not commit');
  });

  it('implementation no longer tells the agent to guess', () => {
    expect(IMPLEMENT_SYSTEM_APPEND).not.toContain('most reasonable reading');
    expect(IMPLEMENT_SYSTEM_APPEND).toContain('do not guess');
    expect(IMPLEMENT_SYSTEM_APPEND).toContain('report');
  });

  it('review asks for a verdict and never asks the user', () => {
    expect(REVIEW_SYSTEM_APPEND).toContain('<verdict>');
    expect(REVIEW_SYSTEM_APPEND).toContain('Never ask the user');
  });
});

describe('buildReviewPrompt', () => {
  it('starts with the skill command and names the report path', () => {
    const p = buildReviewPrompt(task, project, 'Plan Z', 'docs/reviews/task-390-run-5.md', { root: '/tmp/repo', branch: 'agent/task-390-x' }, 'main', 2);
    expect(p.startsWith('/attack-review implementation\n')).toBe(true);
    expect(p).toContain('docs/reviews/task-390-run-5.md');
    expect(p).toContain('Plan Z');
    expect(p).toContain('390');
    expect(p).toContain('commits on branch agent/task-390-x since main');
    expect(p).toContain('review 2 of at most 3');
  });
});

describe('buildFixPrompt', () => {
  it('gives the plan, the report path and every finding', () => {
    const p = buildFixPrompt({ ...task, name: 'X' }, comments, project, ctx, 'Plan Z', { cycle: 1, verdict: 'NOT READY', reportPath: 'docs/reviews/r.md', mustFix: 'R1 x', shouldImprove: null });
    expect(p).toContain('Approved plan:\n\nPlan Z');
    expect(p).toContain('Review 1 of this work gave the verdict NOT READY');
    expect(p).toContain('docs/reviews/r.md');
    expect(p).toContain('Must fix:\nR1 x');
    expect(p).toContain('Should improve:\nnone listed');
    expect(p).not.toMatch(/[\u2013\u2014]/);
  });
});
