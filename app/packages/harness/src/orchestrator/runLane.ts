import { join } from 'node:path';
import type { Agent, Lane, Project, Run, RunEvent, RunPhase, RunStatus, WorkflowStep } from '@harness/shared';
import type { Store } from '../db/store.js';
import type { PmClient, PmTaskList } from '../pm/client.js';
import type { HarnessConfig } from '../config.js';
import { pickTask } from '../scheduler/pickTask.js';
import { buildClaudeArgs, writeMcpConfig } from '../runner/claudeArgs.js';
import { buildFixPrompt, buildPrompt, buildReviewPrompt, IMPLEMENT_SYSTEM_APPEND, parsePlan, parseQuestions, parseReview, PLAN_SYSTEM_APPEND, REVIEW_SYSTEM_APPEND, type PreviousReview, type ReviewResult, type WorkContext } from '../runner/prompt.js';
import type { runClaude } from '../runner/spawnClaude.js';
import type { Outcome } from '../runner/parseClaude.js';
import { taskBranchName, type commitIfChanged, type currentBranch, type ensureGitignoreLine, type hasChanges, type headCommit, type openPullRequest, type protectedChanges, type protectedSnapshot, type pushBranch, type runCheck, type startTaskBranch, type switchBranch, type ProtectedSnapshot } from '../git/workspace.js';
import { failureComment, limitComment, planComment, pullRequestBody, questionsComment, protectedAfterReason, shutdownComment, successComment, type Publication } from './comments.js';

export const RUN_TIMEOUT_MS = 2_700_000;
export const CHECK_TIMEOUT_MS = 600_000;
const LIMIT_FALLBACK_S = 3600;
export const REVIEWS_DIR = 'docs/reviews/';
export const MAX_CYCLES = 3;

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
  | { kind: 'success'; commitHash: string; checkOutput: string; review: ReviewSummary; publication: Publication }
  | { kind: 'failure'; status: RunStatus; reason: string; checkOutput: string | null }
  | { kind: 'questions'; questions: string }
  | { kind: 'limited'; resetsAt: number }
  | { kind: 'shutdown' };

interface ReviewSummary {
  verdict: string;
  shouldImprove: string | null;
  reportPath: string;
  cycles: number;
}

interface PhaseResult {
  outcome: Outcome;
  report: string;
}

const failure = (reason: string, checkOutput: string | null = null): Verdict => ({ kind: 'failure', status: 'failed', reason, checkOutput });

export const dirtyRootReason = (root: string): string =>
  `The project root ${root} has uncommitted changes. The run did not start. Commit or stash them before unblocking the task.`;

function workflowPhaseAgents(store: Store, lane: Lane): (phase: RunPhase) => Agent {
  const workflow = store.getWorkflow(lane.workflowId);
  const agentOf = (step: WorkflowStep | undefined): Agent | null => (step ? store.getAgent(step.agentId) : null);
  const agents: Partial<Record<RunPhase, Agent | null>> = {
    plan: agentOf(workflow?.steps[0]),
    implement: agentOf(workflow?.steps.find((s) => store.getAgent(s.agentId)?.mode === 'write')),
    review: agentOf(workflow?.steps.find((s) => s.isGate)),
  };
  for (const phase of ['plan', 'implement', 'review'] as const) {
    if (!agents[phase]) {
      throw new Error(`workflow ${lane.workflowId} of lane ${lane.id} has no agent for the ${phase} phase`);
    }
  }
  return (phase) => agents[phase] ?? agents.implement!;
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
  const phaseAgent = workflowPhaseAgents(store, lane);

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
  const newRun = (phase: RunPhase, branch: string): Run =>
    store.createRun({
      phase,
      laneId: lane.id,
      pmTaskId: task.id,
      taskName: task.name,
      model: phaseAgent(phase).model,
      effort: phaseAgent(phase).effort,
      startedAt: deps.now().toISOString(),
      branch,
      worktreePath: root,
    });

  const taskBranch = taskBranchName(task.id, task.name);
  let ctx: WorkContext = { root, branch: taskBranch };
  let snapshot: ProtectedSnapshot;
  let dirty: boolean;
  try {
    await git.currentBranch(root);
    dirty = await git.hasChanges(root);
  } catch (err) {
    const run = newRun('plan', '');
    return finalize(deps, run, task, lane, lists, blockedList, failure(`could not read the project root: ${message(err)}`), null, '', pmWrite, pmErrors);
  }

  const planRun = newRun('plan', taskBranch);
  emit(planRun.id, 'harness', `task moved to list ${project.inProgressListName}`);
  if (dirty) {
    return finalize(deps, planRun, task, lane, lists, blockedList, failure(dirtyRootReason(root)), null, '', pmWrite, pmErrors);
  }
  try {
    await git.startTaskBranch(root, project.baseBranch, taskBranch);
    snapshot = await git.protectedSnapshot(root);
    if (await git.ensureGitignoreLine(root, REVIEWS_DIR)) {
      const hash = await git.commitIfChanged(root, `chore: ignore ${REVIEWS_DIR} (#${task.id})`);
      emit(planRun.id, 'harness', `added ${REVIEWS_DIR} to .gitignore, commit ${hash}`);
    }
  } catch (err) {
    return finalize(deps, planRun, task, lane, lists, blockedList, failure(`could not start branch ${taskBranch} from ${project.baseBranch}: ${message(err)}`), null, '', pmWrite, pmErrors);
  }
  emit(planRun.id, 'harness', `working in ${root} on branch ${taskBranch} from ${project.baseBranch}`);

  const backToBase = async (runId: number): Promise<void> => {
    try {
      if (await git.hasChanges(root)) {
        emit(runId, 'harness', `the root has uncommitted changes, it stays on branch ${taskBranch}`);
        return;
      }
      await git.switchBranch(root, project.baseBranch);
      emit(runId, 'harness', `switched the root back to ${project.baseBranch}`);
    } catch (err) {
      emit(runId, 'harness', `could not switch the root back to ${project.baseBranch}: ${message(err)}`);
    }
  };
  const end = async (run: Run, verdict: Verdict, outcome: Outcome | null, report: string): Promise<Run | null> => {
    await backToBase(run.id);
    return finalize(deps, run, task, lane, lists, blockedList, verdict, outcome, report, pmWrite, pmErrors);
  };

  const runPhase = async (run: Run, prompt: string, systemAppend: string): Promise<PhaseResult> => {
    let report = '';
    const mcpConfigPath = writeMcpConfig(join(deps.config.dataDir, 'mcp', `run-${run.id}`), deps.config.pmUrl, deps.config.pmToken);
    const outcome = await deps.runClaude({
      bin: deps.config.claudeBin,
      cwd: root,
      args: buildClaudeArgs({ mode: phaseAgent(run.phase).mode, skill: phaseAgent(run.phase).skill, model: run.model, effort: run.effort, prompt, mcpConfigPath, systemAppend }),
      timeoutMs: RUN_TIMEOUT_MS,
      onEvent: (e) => {
        if (e.kind === 'result') {
          report = e.text;
        }
        emit(run.id, e.kind, e.text, e.raw);
      },
      shouldCancel: () => store.isCancelRequested(run.id),
    });
    return { outcome, report };
  };

  let plan: string;
  {
    let verdict: Verdict | null = null;
    let result: PhaseResult = { outcome: emptyOutcome(), report: '' };
    try {
      result = await runPhase(planRun, buildPrompt(task, taskComments, project, ctx, null), PLAN_SYSTEM_APPEND);
      verdict = await afterPlan(deps, root, snapshot, planRun.id, result);
    } catch (err) {
      verdict = failure(message(err));
    }
    const parsed = verdict === null ? parsePlan(result.report) : null;
    if (verdict !== null || parsed === null) {
      return end(planRun, verdict ?? failure('the planning run returned neither questions nor a plan'), result.outcome, result.report);
    }
    plan = parsed;
    await pmWrite(planRun.id, 'comment', () => pm.addComment(task.id, planComment(planRun, plan)));
    store.finishRun(planRun.id, 'succeeded', null, result.outcome.costUsd);
  }

  let previous: PreviousReview | null = null;
  let devReport = '';
  let checkOutput = '';
  for (let cycle = 1; cycle <= MAX_CYCLES; cycle++) {
    const devRun = newRun('implement', taskBranch);
    emit(devRun.id, 'harness', `cycle ${cycle} of ${MAX_CYCLES}: development`);
    {
      let verdict: Verdict | null = null;
      let result: PhaseResult = { outcome: emptyOutcome(), report: '' };
      try {
        const startHead = await git.headCommit(root);
        const prompt = previous === null ? buildPrompt(task, taskComments, project, ctx, plan) : buildFixPrompt(task, taskComments, project, ctx, plan, previous);
        result = await runPhase(devRun, prompt, IMPLEMENT_SYSTEM_APPEND);
        const judged = await afterDevelop(deps, project, task, root, taskBranch, snapshot, devRun.id, result, cycle, startHead, (t) => emit(devRun.id, 'harness', t));
        verdict = judged.verdict;
        checkOutput = judged.checkOutput;
      } catch (err) {
        verdict = failure(message(err), checkOutput || null);
      }
      if (verdict !== null) {
        return end(devRun, verdict, result.outcome, result.report);
      }
      devReport = result.report;
      store.finishRun(devRun.id, 'succeeded', null, result.outcome.costUsd);
    }

    const reviewRun = newRun('review', taskBranch);
    emit(reviewRun.id, 'harness', `cycle ${cycle} of ${MAX_CYCLES}: review`);
    const reportPath = `${REVIEWS_DIR}task-${task.id}-cycle-${cycle}-run-${reviewRun.id}.md`;
    let result: PhaseResult = { outcome: emptyOutcome(), report: '' };
    let review: ReviewResult;
    try {
      result = await runPhase(reviewRun, buildReviewPrompt(task, project, plan, reportPath, ctx, project.baseBranch, cycle), REVIEW_SYSTEM_APPEND);
      const judged = await afterReview(deps, root, snapshot, reviewRun.id, result, reportPath, checkOutput, (t) => emit(reviewRun.id, 'harness', t));
      if (judged.kind === 'verdict') {
        return end(reviewRun, judged.verdict, result.outcome, devReport);
      }
      review = judged.review;
    } catch (err) {
      return end(reviewRun, failure(message(err), checkOutput), result.outcome, devReport);
    }
    const verdictText = review.verdict!;
    previous = { cycle, verdict: verdictText, reportPath, mustFix: review.mustFix, shouldImprove: review.shouldImprove };
    if (verdictText !== 'READY' && cycle < MAX_CYCLES) {
      store.finishRun(reviewRun.id, 'succeeded', null, result.outcome.costUsd);
      continue;
    }
    if (verdictText === 'NOT READY') {
      return end(
        reviewRun,
        failure(`the review found the work NOT READY after ${MAX_CYCLES} development and review cycles. The work is committed on branch ${taskBranch}, no pull request was created. Report: ${reportPath}\nMust fix:\n${review.mustFix ?? 'not listed'}`, checkOutput),
        result.outcome,
        devReport,
      );
    }
    let verdict: Verdict;
    try {
      const commitHash = await git.headCommit(root);
      const publication = await publish(deps, project, task, root, taskBranch, devReport, { verdict: verdictText, mustFix: review.mustFix, shouldImprove: review.shouldImprove, cycles: cycle }, (t) => emit(reviewRun.id, 'harness', t));
      verdict = { kind: 'success', commitHash, checkOutput, publication, review: { verdict: verdictText, shouldImprove: review.shouldImprove, reportPath, cycles: cycle } };
    } catch (err) {
      verdict = failure(message(err), checkOutput);
    }
    return end(reviewRun, verdict, result.outcome, devReport);
  }
  throw new Error('unreachable');
}

async function publish(
  deps: Deps,
  project: Project,
  task: { id: number; name: string },
  root: string,
  branch: string,
  devReport: string,
  review: { verdict: string; mustFix: string | null; shouldImprove: string | null; cycles: number },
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

function emptyOutcome(): Outcome {
  return { status: 'failed', error: null, costUsd: null, resetsAt: null, sessionId: null };
}

async function finalize(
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

function judgeOutcome(deps: Deps, runId: number, outcome: Outcome): Verdict | null {
  if (outcome.status === 'canceled') {
    if (deps.store.cancelReason(runId) === 'shutdown') {
      return { kind: 'shutdown' };
    }
    return { kind: 'failure', status: 'canceled', reason: 'stopped by hand', checkOutput: null };
  }
  if (outcome.status === 'limited') {
    const resetsAt = outcome.resetsAt ?? Math.floor(deps.now().getTime() / 1000) + LIMIT_FALLBACK_S;
    return { kind: 'limited', resetsAt };
  }
  if (outcome.status === 'failed') {
    return failure(outcome.error ?? 'the agent failed');
  }
  return null;
}

function questionsOf(result: PhaseResult): Verdict | null {
  if (result.outcome.status !== 'succeeded' && result.outcome.status !== 'failed') {
    return null;
  }
  const questions = parseQuestions(result.report);
  return questions === null ? null : { kind: 'questions', questions };
}

async function afterPlan(deps: Deps, root: string, snapshot: ProtectedSnapshot, runId: number, result: PhaseResult): Promise<Verdict | null> {
  const outcomeVerdict = judgeOutcome(deps, runId, result.outcome);
  if (outcomeVerdict !== null && outcomeVerdict.kind !== 'failure') {
    return outcomeVerdict;
  }
  const changed = await deps.git.protectedChanges(root, snapshot);
  if (changed.length > 0) {
    return failure(protectedAfterReason(changed));
  }
  if (await deps.git.hasChanges(root)) {
    return failure('the planning run changed files in the project root. Clean the project root by hand before unblocking the task.');
  }
  return questionsOf(result) ?? outcomeVerdict;
}

async function afterDevelop(
  deps: Deps,
  project: Project,
  task: { id: number; name: string },
  root: string,
  branch: string,
  snapshot: ProtectedSnapshot,
  runId: number,
  result: PhaseResult,
  cycle: number,
  startHead: string,
  note: (text: string) => void,
): Promise<{ verdict: Verdict | null; checkOutput: string }> {
  const changed = await deps.git.protectedChanges(root, snapshot);
  if (changed.length > 0) {
    return { verdict: failure(protectedAfterReason(changed)), checkOutput: '' };
  }
  const now = await deps.git.currentBranch(root);
  if (now !== branch) {
    return { verdict: failure(`the agent left branch ${branch} for ${now}. Clean the project root by hand before unblocking the task.`), checkOutput: '' };
  }
  const early = questionsOf(result) ?? judgeOutcome(deps, runId, result.outcome);
  let check = { ok: true, output: '' };
  if (early === null) {
    check = await deps.git.runCheck(root, project.checkCommand, CHECK_TIMEOUT_MS);
    note(`check ${check.ok ? 'passed' : 'failed'}`);
    const afterCheck = await deps.git.protectedChanges(root, snapshot);
    if (afterCheck.length > 0) {
      return { verdict: failure(protectedAfterReason(afterCheck), check.output), checkOutput: check.output };
    }
  }
  const subject = cycle === 1 ? `agent: ${task.name} (#${task.id})` : `agent: fixes after review ${cycle - 1}, ${task.name} (#${task.id})`;
  const hash = await deps.git.commitIfChanged(root, subject);
  if (hash !== null) {
    note(`commit ${hash} of the files the agent left uncommitted`);
  }
  if (early !== null) {
    return { verdict: early, checkOutput: '' };
  }
  if (!check.ok) {
    return { verdict: failure('the project check failed', check.output), checkOutput: check.output };
  }
  if (cycle === 1 && (await deps.git.headCommit(root)) === startHead) {
    return { verdict: failure('the agent did not change any file'), checkOutput: check.output };
  }
  return { verdict: null, checkOutput: check.output };
}

async function afterReview(
  deps: Deps,
  root: string,
  snapshot: ProtectedSnapshot,
  runId: number,
  result: PhaseResult,
  reportPath: string,
  checkOutput: string,
  note: (text: string) => void,
): Promise<{ kind: 'verdict'; verdict: Verdict } | { kind: 'review'; review: ReviewResult }> {
  const outcomeVerdict = judgeOutcome(deps, runId, result.outcome);
  if (outcomeVerdict !== null) {
    return { kind: 'verdict', verdict: outcomeVerdict };
  }
  const changed = await deps.git.protectedChanges(root, snapshot);
  if (changed.length > 0) {
    return { kind: 'verdict', verdict: failure(protectedAfterReason(changed), checkOutput) };
  }
  if (await deps.git.hasChanges(root)) {
    return { kind: 'verdict', verdict: failure('the review changed files in the project root. Clean the project root by hand before unblocking the task.', checkOutput) };
  }
  const review = parseReview(result.report);
  note(`review verdict: ${review.verdict ?? 'missing'}`);
  if (review.verdict === null) {
    return { kind: 'verdict', verdict: failure(`the review returned no verdict. Report: ${reportPath}`, checkOutput) };
  }
  return { kind: 'review', review };
}
