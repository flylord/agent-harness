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
      errors.push('Izaberi PM projekat.');
    }
    if (!v.repoPath.trim().startsWith('/')) {
      errors.push('Putanja mora biti apsolutna, npr. /home/korisnik/projects/ime.');
    }
    if (v.baseBranch.trim() === '') {
      errors.push('Upiši osnovnu granu.');
    }
  }
  if (step === 2) {
    if (v.agentListId === undefined || v.inProgressListId === undefined || v.inReviewListId === undefined) {
      errors.push('Izaberi sve tri liste.');
    } else if (v.inProgressListId === v.inReviewListId) {
      errors.push('Lista dok radi i lista za pregled moraju biti različite.');
    }
    if ([v.inProgressListId, v.inReviewListId].some((id) => lists.find((l) => l.id === id)?.finishedTask)) {
      errors.push('Lista završenih taskova ne može biti lista dok radi ni lista za pregled.');
    }
  }
  return errors;
}
