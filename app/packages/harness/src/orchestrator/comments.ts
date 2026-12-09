import type { Run } from '@harness/shared';

const MAX_COMMENT = 4900;
const MAX_SECTION = 1800;

function header(run: Run): string {
  return `Run #${run.id}, model ${run.model}, effort ${run.effort}, grana ${run.branch}.`;
}

function head(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n[skraćeno]`;
}

function tail(text: string, max: number): string {
  return text.length <= max ? text : `[skraćeno]\n${text.slice(-max)}`;
}

function join(parts: (string | null)[]): string {
  return head(parts.filter((p): p is string => p !== null).join('\n\n'), MAX_COMMENT);
}

export function successComment(run: Run, commitHash: string, checkOutput: string, agentReport: string): string {
  return join([
    `Agent je završio task. ${header(run)}`,
    `Commit: ${commitHash}`,
    `Izveštaj agenta:\n${head(agentReport.trim() || 'nema izveštaja', MAX_SECTION)}`,
    `Izlaz provere:\n${tail(checkOutput.trim() || 'prazno', MAX_SECTION)}`,
  ]);
}

export function protectedBeforeReason(paths: string[]): string {
  return `Agent je izmenio zaštićene fajlove Claude konfiguracije u worktree-u: ${paths.join(', ')}. Run nije pokrenut. Fajlove treba ručno očistiti pre odblokiranja.`;
}

export function protectedAfterReason(paths: string[]): string {
  return `Agent je izmenio zaštićene fajlove Claude konfiguracije: ${paths.join(', ')}. Izmene nisu komitovane. Worktree treba ručno očistiti pre odblokiranja.`;
}

export function protectedCommittedReason(commitHash: string, paths: string[]): string {
  return `Commit ${commitHash} sadrži zaštićene fajlove Claude konfiguracije: ${paths.join(', ')}. Task nije premešten u review. Commit treba ručno poništiti i worktree očistiti pre odblokiranja.`;
}

export function failureComment(run: Run, reason: string, checkOutput: string | null): string {
  return join([
    `Agent nije završio task. ${header(run)}`,
    `Razlog: ${head(reason, MAX_SECTION)}`,
    checkOutput === null ? null : `Izlaz provere:\n${tail(checkOutput.trim() || 'prazno', MAX_SECTION)}`,
    'Task je blokiran dok se ne pusti iz GUI.',
  ]);
}

export function shutdownComment(run: Run): string {
  return join([
    `Agent je prekinut jer je harness zaustavljen. ${header(run)}`,
    'Task nije blokiran, vraćen je u listu linije i može ponovo da se uzme.',
  ]);
}

export function limitComment(resetsAt: number, run: Run): string {
  return join([
    `Agent je potrošio limit. ${header(run)}`,
    `Sve linije pauziraju do ${new Date(resetsAt * 1000).toISOString()}. Task nije blokiran i biće ponovo uzet.`,
  ]);
}
