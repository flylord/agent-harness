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
  it('step2 rejects duplicate lists', () => {
    expect(stepErrors(2, v({ agentListId: 1, inProgressListId: 1, inReviewListId: 3 }), lists).length).toBeGreaterThan(0);
    expect(stepErrors(2, v({ agentListId: 1, inProgressListId: 2, inReviewListId: 3 }), lists)).toEqual([]);
  });
  it('step2 rejects finished list', () => {
    expect(stepErrors(2, v({ agentListId: 4, inProgressListId: 2, inReviewListId: 3 }), lists).length).toBeGreaterThan(0);
  });
  it('step3 has no errors with defaults', () => {
    expect(stepErrors(3, v({}), lists)).toEqual([]);
  });
});

describe('stepErrors with existing agent lists', () => {
  it('rejects status list held by another agent list', () => {
    const ctx = { otherAgentLists: [2], editedAgentList: undefined, currentStatusLists: [] };
    expect(stepErrors(2, v({ agentListId: 1, inProgressListId: 2, inReviewListId: 3 }), lists, ctx)).toContain('Lista In Progress je već lista za agenta u ovom projektu.');
  });
  it('rejects swapping agent list with a status list in one step', () => {
    const ctx = { otherAgentLists: [], editedAgentList: 1, currentStatusLists: [2, 3] };
    expect(stepErrors(2, v({ agentListId: 2, inProgressListId: 1, inReviewListId: 3 }), lists, ctx)).toContain(
      'Lista za agenta i statusna lista ne mogu se zameniti u jednom koraku. Prvo izaberi neku treću listu.',
    );
  });
  it('allows keeping the same lists when editing', () => {
    const ctx = { otherAgentLists: [], editedAgentList: 1, currentStatusLists: [2, 3] };
    expect(stepErrors(2, v({ agentListId: 1, inProgressListId: 2, inReviewListId: 3 }), lists, ctx)).toEqual([]);
  });
});
