import type { Run } from '@harness/shared';

const MAX_COMMENT = 4900;
const MAX_SECTION = 1800;

const PHASE_NAMES: Record<Run['phase'], string> = { plan: 'planning', implement: 'development', review: 'review', read: 'reading', write: 'writing' };

function header(run: Run): string {
  const branch = run.branch === '' ? '' : `, branch ${run.branch}`;
  return `Run #${run.id} (${run.stepName ?? PHASE_NAMES[run.phase]}), model ${run.model}, effort ${run.effort}, directory ${run.worktreePath}${branch}.`;
}

function head(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n[truncated]`;
}

function tail(text: string, max: number): string {
  return text.length <= max ? text : `[truncated]\n${text.slice(-max)}`;
}

function join(parts: (string | null)[]): string {
  return head(parts.filter((p): p is string => p !== null).join('\n\n'), MAX_COMMENT);
}

export interface ReviewSummary {
  verdict: string;
  shouldImprove: string | null;
  reportPath: string | null;
  cycles: number;
  maxCycles: number;
}

export interface Publication {
  prUrl: string | null;
  prError: string | null;
}

export function successComment(
  run: Run,
  commitHash: string,
  checkOutput: string,
  agentReport: string,
  review: ReviewSummary | null,
  publication: Publication,
): string {
  return join([
    `The agent finished the task. ${header(run)}`,
    `Commit: ${commitHash}`,
    publication.prUrl !== null ? `Pull request: ${publication.prUrl}` : `The pull request was not created: ${head(publication.prError ?? 'unknown error', 600)}`,
    review === null ? null : `Review: ${review.verdict} after ${review.cycles} of ${review.maxCycles} development and review cycles.${review.reportPath === null ? '' : ` Report: ${review.reportPath}`}`,
    review?.shouldImprove == null ? null : `Should improve:\n${head(review.shouldImprove, 800)}`,
    `Agent report:\n${head(agentReport.trim() || 'no report', MAX_SECTION)}`,
    `Check output:\n${tail(checkOutput.trim() || 'empty', MAX_SECTION)}`,
  ]);
}

export function protectedAfterReason(paths: string[]): string {
  return `The agent changed protected Claude configuration files: ${paths.join(', ')}. The changes were not committed. Clean the project root by hand before unblocking the task.`;
}

export function protectedCommittedReason(commitHash: string, paths: string[]): string {
  return `Commit ${commitHash} contains protected Claude configuration files: ${paths.join(', ')}. The task was not moved to review. Revert the commit and clean the project root by hand before unblocking the task.`;
}

export function failureComment(run: Run, reason: string, checkOutput: string | null): string {
  return join([
    `The agent did not finish the task. ${header(run)}`,
    `Reason: ${head(reason, MAX_SECTION)}`,
    checkOutput === null ? null : `Check output:\n${tail(checkOutput.trim() || 'empty', MAX_SECTION)}`,
    'The task is blocked until it is released in the monitor.',
  ]);
}

export function shutdownComment(run: Run): string {
  return join([
    `The agent was stopped because the service shut down. ${header(run)}`,
    'The task is not blocked. It was moved back to the agent list and can be picked up again.',
  ]);
}

export function limitComment(resetsAt: number, run: Run): string {
  return join([
    `The agent hit its usage limit. ${header(run)}`,
    `All agent lists are paused until ${new Date(resetsAt * 1000).toISOString()}. The task is not blocked and will be picked up again.`,
  ]);
}

export function questionsComment(run: Run, questions: string): string {
  return join([
    `The agent has questions. ${header(run)}`,
    head(questions, MAX_COMMENT - 600),
    'Answer in a comment, then release the task in the monitor. The next run reads all comments.',
  ]);
}

export function planComment(run: Run, plan: string): string {
  return join([
    `The agent planned the task and starts the implementation. ${header(run)}`,
    `Plan:\n${head(plan, MAX_COMMENT - 600)}`,
  ]);
}

export function pullRequestBody(taskId: number, agentReport: string, review: { verdict: string; mustFix: string | null; shouldImprove: string | null; cycles: number; maxCycles: number } | null): string {
  return join([
    `PM task #${taskId}.`,
    review === null ? null : `Review: ${review.verdict} after ${review.cycles} of ${review.maxCycles} development and review cycles.`,
    review?.mustFix == null ? null : `Must fix still open:\n${head(review.mustFix, 1200)}`,
    review?.shouldImprove == null ? null : `Should improve still open:\n${head(review.shouldImprove, 1200)}`,
    `Agent report:\n${head(agentReport.trim() || 'no report', MAX_SECTION)}`,
  ]);
}
