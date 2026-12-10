import type { Agent, Lane, Project, Run, RunEvent, RunStatus, Workflow, WorkflowStep } from '@harness/shared';
import type { Store } from '../db/store.js';
import type { PmClient, PmTaskList } from '../pm/client.js';
import type { HarnessConfig } from '../config.js';
import { pickTask } from '../scheduler/pickTask.js';
import type { runClaude } from '../runner/spawnClaude.js';
import type { Outcome } from '../runner/parseClaude.js';
import { taskBranchName, type commitIfChanged, type currentBranch, type ensureGitignoreLine, type hasChanges, type headCommit, type openPullRequest, type protectedChanges, type pullRequestState, type protectedSnapshot, type pushBranch, type runCheck, type startTaskBranch, type switchBranch, type writeReport, type ProtectedSnapshot } from '../git/workspace.js';
import { failureComment, limitComment, pullRequestBody, questionsComment, shutdownComment, successComment, type Publication, type ReviewSummary } from './comments.js';
import { agentOfStep, failure, newStepRun, REVIEWS_DIR, runWorkflow } from './workflow.js';

export { CHECK_TIMEOUT_MS, REVIEWS_DIR, RUN_TIMEOUT_MS } from './workflow.js';

export interface Deps {
  store: Store;
  pm: PmClient;
  runClaude: typeof runClaude;
  git: {
    currentBranch: typeof currentBranch;
    hasChanges: typeof hasChanges;
    protectedSnapshot: typeof protectedSnapshot;
    protectedChanges: typeof protectedChanges;
    runCheck: typeof runCheck;
    commitIfChanged: typeof commitIfChanged;
    ensureGitignoreLine: typeof ensureGitignoreLine;
    headCommit: typeof headCommit;
    startTaskBranch: typeof startTaskBranch;
    switchBranch: typeof switchBranch;
    pushBranch: typeof pushBranch;
    openPullRequest: typeof openPullRequest;
    pullRequestState: typeof pullRequestState;
    writeReport: typeof writeReport;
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

export type Verdict =
  | { kind: 'success'; commitHash: string; checkOutput: string; review: ReviewSummary | null; publication: Publication }
  | { kind: 'failure'; status: RunStatus; reason: string; checkOutput: string | null }
  | { kind: 'questions'; questions: string }
  | { kind: 'limited'; resetsAt: number }
  | { kind: 'shutdown' };

export const dirtyRootReason = (root: string): string =>
  `The project root ${root} has uncommitted changes. The run did not start. Commit or stash them before unblocking the task.`;

export function loadWorkflow(store: Store, lane: Lane): { workflow: Workflow; agents: Map<number, Agent>; firstStep: WorkflowStep } {
  const workflow = store.getWorkflow(lane.workflowId);
  if (!workflow || workflow.steps.length === 0) {
    throw new Error(`workflow ${lane.workflowId} of lane ${lane.id} does not exist or has no steps`);
  }
  const agents = new Map<number, Agent>();
  for (const step of workflow.steps) {
    const agent = store.getAgent(step.agentId);
    if (!agent) {
      throw new Error(`workflow ${workflow.id} uses unknown agent ${step.agentId}`);
    }
    agents.set(agent.id, agent);
  }
  const firstStep = [...workflow.steps].sort((a, b) => a.position - b.position)[0]!;
  return { workflow, agents, firstStep };
}

export async function startBranch(deps: Deps, root: string, baseBranch: string, branch: string, suffix: string, note: (text: string) => void): Promise<ProtectedSnapshot> {
  await deps.git.startTaskBranch(root, baseBranch, branch);
  const snapshot = await deps.git.protectedSnapshot(root);
  if (await deps.git.ensureGitignoreLine(root, REVIEWS_DIR)) {
    const hash = await deps.git.commitIfChanged(root, `chore: ignore ${REVIEWS_DIR}${suffix}`);
    note(`added ${REVIEWS_DIR} to .gitignore, commit ${hash}`);
  }
  return snapshot;
}

export async function backToBase(deps: Deps, root: string, baseBranch: string, branch: string, note: (text: string) => void): Promise<void> {
  try {
    if (await deps.git.hasChanges(root)) {
      note(`the root has uncommitted changes, it stays on branch ${branch}`);
      return;
    }
    await deps.git.switchBranch(root, baseBranch);
    note(`switched the root back to ${baseBranch}`);
  } catch (err) {
    note(`could not switch the root back to ${baseBranch}: ${message(err)}`);
  }
}

export async function runLaneOnce(deps: Deps, lane: Lane, busyTaskIds: Set<number>): Promise<Run | null> {
  const { store, pm, git } = deps;
  const project = store.getProject(lane.pmProjectId);
  if (!project) {
    throw new Error(`project ${lane.pmProjectId} is not configured`);
  }
  const laneList = lane.pmTaskListId;
  if (laneList === null) {
    return null;
  }
  const { workflow, agents, firstStep } = loadWorkflow(store, lane);

  const picked = await pickTask(pm, lane, store.blockedTaskIds(), busyTaskIds);
  if (!picked) {
    return null;
  }
  const task = await pm.getTask(picked.id);
  if (task.taskListId !== laneList) {
    return null;
  }
  const lists = resolveStatusLists(await pm.listTaskLists(lane.pmProjectId), project);
  const taskComments = await pm.listComments(task.id);

  await pm.moveTask(task.id, lists.inProgress);
  const blockedList = project.blockedListId ?? laneList;
  const root = project.repoPath;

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
      } catch (inner) {
        if (!(inner instanceof Error)) {
          throw inner;
        }
      }
    }
  };
  const runCtx = { deps, lane, pmTaskId: task.id, taskName: task.name, root };
  const firstRunOn = (branch: string): Run => newStepRun(runCtx, firstStep, agentOfStep(agents, firstStep), branch);

  const taskBranch = taskBranchName(task.id, task.name);
  let snapshot: ProtectedSnapshot;
  let dirty: boolean;
  try {
    await git.currentBranch(root);
    dirty = await git.hasChanges(root);
  } catch (err) {
    const run = firstRunOn('');
    return finalize(deps, run, task, lane, lists, blockedList, failure(`could not read the project root: ${message(err)}`), null, '', pmWrite, pmErrors);
  }

  const firstRun = firstRunOn(taskBranch);
  emit(firstRun.id, 'harness', `task moved to list ${project.inProgressListName}`);
  if (dirty) {
    return finalize(deps, firstRun, task, lane, lists, blockedList, failure(dirtyRootReason(root)), null, '', pmWrite, pmErrors);
  }
  try {
    snapshot = await startBranch(deps, root, project.baseBranch, taskBranch, ` (#${task.id})`, (t) => emit(firstRun.id, 'harness', t));
  } catch (err) {
    return finalize(deps, firstRun, task, lane, lists, blockedList, failure(`could not start branch ${taskBranch} from ${project.baseBranch}: ${message(err)}`), null, '', pmWrite, pmErrors);
  }
  emit(firstRun.id, 'harness', `working in ${root} on branch ${taskBranch} from ${project.baseBranch}`);

  const end = async (run: Run, verdict: Verdict, outcome: Outcome | null, report: string): Promise<Run | null> => {
    await backToBase(deps, root, project.baseBranch, taskBranch, (t) => emit(run.id, 'harness', t));
    return finalize(deps, run, task, lane, lists, blockedList, verdict, outcome, report, pmWrite, pmErrors);
  };

  const result = await runWorkflow({
    deps,
    project,
    lane,
    workflow,
    agents,
    source: { kind: 'task', task, comments: taskComments },
    root,
    branch: taskBranch,
    snapshot,
    pmTaskId: task.id,
    taskName: task.name,
    emit,
    pmWrite,
    firstRun,
  });
  if (result.kind === 'stop') {
    return end(result.run, result.verdict, result.outcome, result.report);
  }
  if (result.kind === 'no_work') {
    return end(result.lastRun, failure('the agent found no work to do'), result.outcome, result.report);
  }
  const gate = result.gate;
  const review = gate === null || gate.verdict === null ? null : { verdict: gate.verdict, mustFix: gate.mustFix, shouldImprove: gate.shouldImprove, cycles: gate.rounds, maxCycles: workflow.maxLoops };
  let verdict: Verdict;
  try {
    const commitHash = await git.headCommit(root);
    const publication = await publish(deps, project, task, root, taskBranch, result.lastWriteReport, review, (t) => emit(result.lastRun.id, 'harness', t));
    verdict = {
      kind: 'success',
      commitHash,
      checkOutput: result.checkOutput,
      publication,
      review: review === null ? null : { verdict: review.verdict, shouldImprove: review.shouldImprove, reportPath: gate!.reportPath, cycles: review.cycles, maxCycles: review.maxCycles },
    };
  } catch (err) {
    verdict = failure(message(err), result.checkOutput);
  }
  return end(result.lastRun, verdict, result.outcome, result.lastWriteReport);
}

async function publish(
  deps: Deps,
  project: Project,
  task: { id: number; name: string },
  root: string,
  branch: string,
  devReport: string,
  review: { verdict: string; mustFix: string | null; shouldImprove: string | null; cycles: number; maxCycles: number } | null,
  note: (text: string) => void,
): Promise<Publication> {
  try {
    await deps.git.pushBranch(root, branch);
    note(`pushed ${branch}`);
    const prUrl = await deps.git.openPullRequest(root, project.baseBranch, branch, task.name, pullRequestBody(task.id, devReport, review));
    note(`pull request ${prUrl}`);
    return { prUrl, prError: null };
  } catch (err) {
    note(`pull request failed: ${message(err)}`);
    return { prUrl: null, prError: message(err) };
  }
}

export async function finalize(
  deps: Deps,
  run: Run,
  task: { id: number },
  lane: Lane,
  lists: { inReview: number },
  blockedList: number,
  verdict: Verdict,
  outcome: Outcome | null,
  agentReport: string,
  pmWrite: (runId: number, label: string, fn: () => Promise<void>) => Promise<void>,
  pmErrors: string[],
): Promise<Run | null> {
  const { store, pm } = deps;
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
        pm.addComment(task.id, successComment(run, verdict.commitHash, verdict.checkOutput, agentReport, verdict.review, verdict.publication)),
      );
    } else if (verdict.kind === 'questions') {
      status = 'blocked';
      error = 'the agent has questions';
      guard(() => store.block(task.id, run.id, 'the agent has questions'));
      await pmWrite(run.id, 'moving the task to the blocked list', () => pm.moveTask(task.id, blockedList));
      await pmWrite(run.id, 'comment', () => pm.addComment(task.id, questionsComment(run, verdict.questions)));
    } else if (verdict.kind === 'limited') {
      status = 'limited';
      error = outcome?.error ?? null;
      guard(() => store.setSetting('pausedUntil', verdict.resetsAt));
      await pmWrite(run.id, 'moving the task back', () => pm.moveTask(task.id, lane.pmTaskListId ?? blockedList));
      await pmWrite(run.id, 'comment', () => pm.addComment(task.id, limitComment(verdict.resetsAt, run)));
    } else if (verdict.kind === 'shutdown') {
      status = 'canceled';
      error = 'service stopped';
      await pmWrite(run.id, 'moving the task back', () => pm.moveTask(task.id, lane.pmTaskListId ?? blockedList));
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
    store.finishRun(run.id, status, fullError, outcome?.costUsd ?? null);
  }
  return store.getRun(run.id);
}
