import { join } from 'node:path';
import type { Lane, Project, Run, RunEvent, RunStatus } from '@harness/shared';
import type { Store } from '../db/store.js';
import type { PmClient, PmTaskList } from '../pm/client.js';
import type { HarnessConfig } from '../config.js';
import { pickTask } from '../scheduler/pickTask.js';
import { buildClaudeArgs, writeMcpConfig } from '../runner/claudeArgs.js';
import { buildPrompt, parseQuestions, SYSTEM_APPEND } from '../runner/prompt.js';
import type { runClaude } from '../runner/spawnClaude.js';
import type { Outcome } from '../runner/parseClaude.js';
import type { commitAll, hasChanges, prepareWorktree, protectedChanges, runCheck } from '../git/workspace.js';
import { failureComment, limitComment, questionsComment, protectedAfterReason, protectedBeforeReason, protectedCommittedReason, shutdownComment, successComment } from './comments.js';

export const RUN_TIMEOUT_MS = 2_700_000;
export const CHECK_TIMEOUT_MS = 600_000;
const LIMIT_FALLBACK_S = 3600;

export interface Deps {
  store: Store;
  pm: PmClient;
  runClaude: typeof runClaude;
  git: {
    prepareWorktree: typeof prepareWorktree;
    hasChanges: typeof hasChanges;
    protectedChanges: typeof protectedChanges;
    runCheck: typeof runCheck;
    commitAll: typeof commitAll;
  };
  config: HarnessConfig;
  now: () => Date;
  onEvent: (e: RunEvent) => void;
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function resolveStatusLists(lists: PmTaskList[], project: Project): { inProgress: number; inReview: number } {
  const find = (id: number | null, name: string): number => {
    const list = id !== null ? lists.find((l) => l.id === id) : lists.find((l) => l.name === name);
    if (!list) {
      throw new Error(`list "${name}" does not exist in project ${project.name}`);
    }
    return list.id;
  };
  return {
    inProgress: find(project.inProgressListId, project.inProgressListName),
    inReview: find(project.inReviewListId, project.inReviewListName),
  };
}

type Verdict =
  | { kind: 'success'; commitHash: string; checkOutput: string }
  | { kind: 'failure'; status: RunStatus; reason: string; checkOutput: string | null }
  | { kind: 'questions'; questions: string }
  | { kind: 'limited'; resetsAt: number }
  | { kind: 'shutdown' };

export async function runLaneOnce(deps: Deps, lane: Lane, busyTaskIds: Set<number>): Promise<Run | null> {
  const { store, pm, git } = deps;
  const project = store.getProject(lane.pmProjectId);
  if (!project) {
    throw new Error(`project ${lane.pmProjectId} is not configured`);
  }

  const picked = await pickTask(pm, lane, store.blockedTaskIds(), busyTaskIds);
  if (!picked) return null;
  const task = await pm.getTask(picked.id);
  if (task.taskListId !== lane.pmTaskListId) return null;
  const lists = resolveStatusLists(await pm.listTaskLists(lane.pmProjectId), project);
  const taskComments = await pm.listComments(task.id);

  await pm.moveTask(task.id, lists.inProgress);
  const blockedList = project.blockedListId ?? lane.pmTaskListId;

  const emit = (runId: number, kind: RunEvent['kind'], text: string, raw: unknown = null): void => {
    deps.onEvent(store.appendEvent({ runId, ts: deps.now().toISOString(), kind, text, raw }));
  };
  const pmErrors: string[] = [];
  const pmWrite = async (runId: number, label: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      const text = `PM error (${label}): ${message(err)}`;
      pmErrors.push(text);
      try {
        emit(runId, 'harness', text);
      } catch {
        return;
      }
    }
  };
  const newRun = (branch: string, worktreePath: string): Run =>
    store.createRun({
      laneId: lane.id,
      pmTaskId: task.id,
      taskName: task.name,
      model: lane.model,
      effort: lane.effort,
      startedAt: deps.now().toISOString(),
      branch,
      worktreePath,
    });

  let worktree: { path: string; branch: string };
  try {
    worktree = await git.prepareWorktree(project.repoPath, project.baseBranch, task.id);
  } catch (err) {
    const reason = `could not create the worktree: ${message(err)}`;
    const run = newRun(`agent/task-${task.id}`, join(project.repoPath, '.agent-worktrees', `task-${task.id}`));
    store.block(task.id, run.id, reason);
    await pmWrite(run.id, 'moving the task to the blocked list', () => pm.moveTask(task.id, blockedList));
    await pmWrite(run.id, 'comment', () => pm.addComment(task.id, failureComment(run, reason, null)));
    store.finishRun(run.id, 'failed', [reason, ...pmErrors].join('\n'), null);
    return store.getRun(run.id);
  }

  const run = newRun(worktree.branch, worktree.path);
  let outcome: Outcome = { status: 'failed', error: null, costUsd: null, resetsAt: null, sessionId: null };
  let agentReport = '';
  let verdict: Verdict;
  try {
    emit(run.id, 'harness', `task moved to list ${project.inProgressListName}`);
    emit(run.id, 'harness', `worktree ready: ${worktree.path}`);
    const preExisting = await git.protectedChanges(worktree.path, project.baseBranch);
    if (preExisting.length > 0) {
      verdict = { kind: 'failure', status: 'failed', reason: protectedBeforeReason(preExisting), checkOutput: null };
    } else {
      const mcpConfigPath = writeMcpConfig(join(deps.config.dataDir, 'mcp', `run-${run.id}`), deps.config.pmUrl, deps.config.pmToken);
      outcome = await deps.runClaude({
        bin: deps.config.claudeBin,
        cwd: worktree.path,
        args: buildClaudeArgs({
          model: lane.model,
          effort: lane.effort,
          prompt: buildPrompt(task, taskComments, project),
          mcpConfigPath,
          systemAppend: SYSTEM_APPEND,
        }),
        timeoutMs: RUN_TIMEOUT_MS,
        onEvent: (e) => {
          if (e.kind === 'result') agentReport = e.text;
          emit(run.id, e.kind, e.text, e.raw);
        },
        shouldCancel: () => store.isCancelRequested(run.id),
      });
      const questions = outcome.status === 'succeeded' || outcome.status === 'failed' ? parseQuestions(agentReport) : null;
      verdict = questions !== null ? { kind: 'questions', questions } : await judge(deps, project, task, run.id, worktree.path, outcome, (t) => emit(run.id, 'harness', t));
    }
  } catch (err) {
    verdict = { kind: 'failure', status: 'failed', reason: message(err), checkOutput: null };
  }

  let status: RunStatus = 'failed';
  let error: string | null = null;
  let writeError: string | null = null;
  const noteWriteError = (err: unknown): void => {
    writeError = [writeError, `saving the state failed: ${message(err)}`].filter(Boolean).join('\n');
  };
  const guard = (fn: () => void): void => {
    try {
      fn();
    } catch (err) {
      noteWriteError(err);
    }
  };
  try {
    if (verdict.kind === 'success') {
      status = 'succeeded';
      await pmWrite(run.id, 'moving to review', () => pm.moveTask(task.id, lists.inReview));
      await pmWrite(run.id, 'comment', () =>
        pm.addComment(task.id, successComment(run, verdict.commitHash, verdict.checkOutput, agentReport)),
      );
    } else if (verdict.kind === 'questions') {
      status = 'blocked';
      error = 'the agent has questions';
      guard(() => store.block(task.id, run.id, 'the agent has questions'));
      await pmWrite(run.id, 'moving the task to the blocked list', () => pm.moveTask(task.id, blockedList));
      await pmWrite(run.id, 'comment', () => pm.addComment(task.id, questionsComment(run, verdict.questions)));
    } else if (verdict.kind === 'limited') {
      status = 'limited';
      error = outcome.error;
      guard(() => store.setSetting('pausedUntil', verdict.resetsAt));
      await pmWrite(run.id, 'moving the task back', () => pm.moveTask(task.id, lane.pmTaskListId));
      await pmWrite(run.id, 'comment', () => pm.addComment(task.id, limitComment(verdict.resetsAt, run)));
    } else if (verdict.kind === 'shutdown') {
      status = 'canceled';
      error = 'service stopped';
      await pmWrite(run.id, 'moving the task back', () => pm.moveTask(task.id, lane.pmTaskListId));
      await pmWrite(run.id, 'comment', () => pm.addComment(task.id, shutdownComment(run)));
    } else {
      status = verdict.status;
      error = verdict.reason;
      guard(() => store.block(task.id, run.id, verdict.reason));
      await pmWrite(run.id, 'moving the task to the blocked list', () => pm.moveTask(task.id, blockedList));
      await pmWrite(run.id, 'comment', () => pm.addComment(task.id, failureComment(run, verdict.reason, verdict.checkOutput)));
    }
  } catch (err) {
    noteWriteError(err);
  } finally {
    const fullError = [error, writeError, ...pmErrors].filter((e): e is string => !!e).join('\n') || null;
    store.finishRun(run.id, status, fullError, outcome.costUsd);
  }
  return store.getRun(run.id);
}

async function judge(
  deps: Deps,
  project: Project,
  task: { id: number; name: string },
  runId: number,
  path: string,
  outcome: Outcome,
  note: (text: string) => void,
): Promise<Verdict> {
  if (outcome.status === 'canceled') {
    if (deps.store.cancelReason(runId) === 'shutdown') return { kind: 'shutdown' };
    return { kind: 'failure', status: 'canceled', reason: 'stopped by hand', checkOutput: null };
  }
  if (outcome.status === 'limited') {
    const resetsAt = outcome.resetsAt ?? Math.floor(deps.now().getTime() / 1000) + LIMIT_FALLBACK_S;
    return { kind: 'limited', resetsAt };
  }
  if (outcome.status === 'failed') {
    return { kind: 'failure', status: 'failed', reason: outcome.error ?? 'the agent failed', checkOutput: null };
  }

  const protectedPaths = await deps.git.protectedChanges(path, project.baseBranch);
  if (protectedPaths.length > 0) {
    return { kind: 'failure', status: 'failed', reason: protectedAfterReason(protectedPaths), checkOutput: null };
  }
  if (!(await deps.git.hasChanges(path))) {
    return { kind: 'failure', status: 'failed', reason: 'the agent did not change any file', checkOutput: null };
  }
  const check = await deps.git.runCheck(path, project.checkCommand, CHECK_TIMEOUT_MS);
  note(`check ${check.ok ? 'passed' : 'failed'}`);
  if (!check.ok) {
    return { kind: 'failure', status: 'failed', reason: 'the project check failed', checkOutput: check.output };
  }
  const beforeCommit = await deps.git.protectedChanges(path, project.baseBranch);
  if (beforeCommit.length > 0) {
    return { kind: 'failure', status: 'failed', reason: protectedAfterReason(beforeCommit), checkOutput: check.output };
  }
  const commitHash = await deps.git.commitAll(path, `agent: ${task.name} (#${task.id})`);
  note(`commit ${commitHash}`);
  const committed = await deps.git.protectedChanges(path, project.baseBranch);
  if (committed.length > 0) {
    return { kind: 'failure', status: 'failed', reason: protectedCommittedReason(commitHash, committed), checkOutput: check.output };
  }
  return { kind: 'success', commitHash, checkOutput: check.output };
}
