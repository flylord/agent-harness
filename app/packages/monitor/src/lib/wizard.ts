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

export interface WizardContext {
  otherAgentLists: number[];
  editedAgentList: number | undefined;
  currentStatusLists: number[];
}

const noContext: WizardContext = { otherAgentLists: [], editedAgentList: undefined, currentStatusLists: [] };

export function stepErrors(step: 1 | 2 | 3, v: WizardValues, lists: PmTaskList[], ctx: WizardContext = noContext): string[] {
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
    const ids = [v.agentListId, v.inProgressListId, v.inReviewListId];
    if (ids.some((id) => id === undefined)) {
      errors.push('Izaberi sve tri liste.');
    } else if (new Set(ids).size !== 3) {
      errors.push('Sve tri liste moraju biti različite.');
    }
    if (ids.some((id) => lists.find((l) => l.id === id)?.finishedTask)) {
      errors.push('Završna lista ne može biti izabrana.');
    }
    for (const id of [v.inProgressListId, v.inReviewListId]) {
      if (id !== undefined && ctx.otherAgentLists.includes(id)) {
        errors.push(`Lista ${lists.find((l) => l.id === id)?.name ?? id} je već lista za agenta u ovom projektu.`);
      }
    }
    const statusTakesOwn = ctx.editedAgentList !== undefined && [v.inProgressListId, v.inReviewListId].includes(ctx.editedAgentList);
    const agentTakesStatus = v.agentListId !== undefined && ctx.currentStatusLists.includes(v.agentListId);
    if (statusTakesOwn && agentTakesStatus) {
      errors.push('Lista za agenta i statusna lista ne mogu se zameniti u jednom koraku. Prvo izaberi neku treću listu.');
    }
  }
  return errors;
}
