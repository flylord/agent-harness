import { describe, expect, it } from 'vitest';
import type { PmTaskList } from './api';
import { emptyWizard, stepErrors, type WizardValues } from './wizard';

const lists: PmTaskList[] = [
  { id: 1, name: 'Agent', finishedTask: false, tasks: [] },
  { id: 2, name: 'In Progress', finishedTask: false, tasks: [] },
  { id: 3, name: 'In Review', finishedTask: false, tasks: [] },
  { id: 4, name: 'Completed', finishedTask: true, tasks: [] },
];
const v = (o: Partial<WizardValues>): WizardValues => ({ ...emptyWizard, pmProjectId: 28, repoPath: '/home/x', baseBranch: 'master', ...o });

describe('stepErrors', () => {
  it('step1 requires absolute path', () => {
    expect(stepErrors(1, v({ repoPath: 'b2b' }), lists)).toHaveLength(1);
    expect(stepErrors(1, v({}), lists)).toEqual([]);
  });
  it('step2 rejects equal status lists', () => {
    expect(stepErrors(2, v({ agentListId: 1, inProgressListId: 3, inReviewListId: 3 }), lists).length).toBeGreaterThan(0);
    expect(stepErrors(2, v({ agentListId: 1, inProgressListId: 2, inReviewListId: 3 }), lists)).toEqual([]);
  });
  it('step2 rejects finished status list', () => {
    expect(stepErrors(2, v({ agentListId: 1, inProgressListId: 4, inReviewListId: 3 }), lists).length).toBeGreaterThan(0);
  });
  it('step3 has no errors with defaults', () => {
    expect(stepErrors(3, v({}), lists)).toEqual([]);
  });
});

describe('stepErrors any agent list', () => {
  it('allows status or finished list as agent list', () => {
    expect(stepErrors(2, v({ agentListId: 2, inProgressListId: 2, inReviewListId: 3 }), lists)).toEqual([]);
    expect(stepErrors(2, v({ agentListId: 4, inProgressListId: 2, inReviewListId: 3 }), lists)).toEqual([]);
  });
});
