import type { Effort, Model } from '@harness/shared';
import type { PmTaskList } from './api';

export interface WizardValues {
  pmProjectId?: number;
  repoPath: string;
  baseBranch: string;
  checkCommand: string;
  agentListId?: number;
  inProgressListId?: number;
  inReviewListId?: number;
  model: Model;
  effort: Effort;
  enabled: boolean;
}

export const emptyWizard: WizardValues = {
  repoPath: '',
  baseBranch: 'master',
  checkCommand: '',
  model: 'sonnet',
  effort: 'medium',
  enabled: true,
};

export function stepErrors(step: 1 | 2 | 3, v: WizardValues, lists: PmTaskList[]): string[] {
  const errors: string[] = [];
  if (step === 1) {
    if (v.pmProjectId === undefined) {
      errors.push('Choose a PM project.');
    }
    if (!v.repoPath.trim().startsWith('/')) {
      errors.push('The path must be absolute, e.g. /home/user/projects/name.');
    }
    if (v.baseBranch.trim() === '') {
      errors.push('Enter the base branch.');
    }
  }
  if (step === 2) {
    if (v.agentListId === undefined || v.inProgressListId === undefined || v.inReviewListId === undefined) {
      errors.push('Choose all three lists.');
    } else if (v.inProgressListId === v.inReviewListId) {
      errors.push('The in progress list and the review list must be different.');
    }
    if ([v.inProgressListId, v.inReviewListId].some((id) => lists.find((l) => l.id === id)?.finishedTask)) {
      errors.push('The finished tasks list cannot be the in progress list or the review list.');
    }
  }
  return errors;
}
