import { join } from 'node:path';
import type { Agent, Lane, Project, Run, RunEvent, Workflow, WorkflowStep } from '@harness/shared';
import { buildClaudeArgs, writeMcpConfig } from '../runner/claudeArgs.js';
import { agentSystemAppend, buildStepPrompt, parseNoWork, parsePlan, parseQuestions, parseReview, type ReviewResult, type StepSource } from '../runner/prompt.js';
import type { Outcome } from '../runner/parseClaude.js';
import type { ProtectedSnapshot } from '../git/workspace.js';
import { loopRange } from '../workflow/validate.js';
import { planComment, protectedAfterReason } from './comments.js';
import type { Deps, Verdict } from './runLane.js';

export const RUN_TIMEOUT_MS = 2_700_000;
export const CHECK_TIMEOUT_MS = 600_000;
export const REVIEWS_DIR = 'docs/reviews/';
const LIMIT_FALLBACK_S = 3600;

export interface WorkflowRunContext {
  deps: Deps;
  project: Project;
  lane: Lane;
  workflow: Workflow;
  agents: Map<number, Agent>;
  source: StepSource;
  root: string;
  branch: string;
  snapshot: ProtectedSnapshot;
  pmTaskId: number | null;
  taskName: string;
  emit: (runId: number, kind: RunEvent['kind'], text: string, raw?: unknown) => void;
  pmWrite: (runId: number, label: string, fn: () => Promise<void>) => Promise<void>;
  firstRun?: Run;
}

export type WorkflowResult =
  | { kind: 'done'; lastRun: Run; outcome: Outcome; outputs: string[]; checkOutput: string; gate: (ReviewResult & { reportPath: string | null; rounds: number }) | null; lastWriteReport: string }
  | { kind: 'no_work'; lastRun: Run; outcome: Outcome; report: string }
  | { kind: 'stop'; run: Run; verdict: Verdict; outcome: Outcome | null; report: string };

interface PhaseResult {
  outcome: Outcome;
  report: string;
}

type StepResult =
  | { kind: 'ok'; run: Run; result: PhaseResult; review: ReviewResult | null; reportPath: string | null }
  | { kind: 'no_work'; run: Run; result: PhaseResult }
  | { kind: 'stop'; run: Run; verdict: Verdict; outcome: Outcome | null; report: string };

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export const failure = (reason: string, checkOutput: string | null = null): Verdict => ({ kind: 'failure', status: 'failed', reason, checkOutput });

export function emptyOutcome(): Outcome {
  return { status: 'failed', error: null, costUsd: null, resetsAt: null, sessionId: null };
}

export function agentOfStep(agents: Map<number, Agent>, step: WorkflowStep): Agent {
  const agent = agents.get(step.agentId);
  if (!agent) {
    throw new Error(`step ${step.position} uses unknown agent ${step.agentId}`);
  }
  return agent;
}

export function newStepRun(c: Pick<WorkflowRunContext, 'deps' | 'lane' | 'pmTaskId' | 'taskName' | 'root'>, step: WorkflowStep, agent: Agent, branch: string): Run {
  return c.deps.store.createRun({
    phase: agent.mode,
    laneId: c.lane.id,
    stepId: step.id,
    stepName: agent.name,
    pmTaskId: c.pmTaskId,
    taskName: c.taskName,
    model: agent.model,
    effort: agent.effort,
    startedAt: c.deps.now().toISOString(),
    branch,
    worktreePath: c.root,
  });
}

export function judgeOutcome(deps: Deps, runId: number, outcome: Outcome): Verdict | null {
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

async function afterRead(c: WorkflowRunContext, label: string, runId: number, result: PhaseResult, checkOutput: string | null, startHead: string, startBranch: string): Promise<Verdict | null> {
  const outcomeVerdict = judgeOutcome(c.deps, runId, result.outcome);
  if (outcomeVerdict !== null && outcomeVerdict.kind !== 'failure') {
    return outcomeVerdict;
  }
  const changed = await c.deps.git.protectedChanges(c.root, c.snapshot);
  if (changed.length > 0) {
    return failure(protectedAfterReason(changed), checkOutput);
  }
  if (await c.deps.git.hasChanges(c.root)) {
    return failure(`the ${label} changed files in the project root. Clean the project root by hand before unblocking the task.`, checkOutput);
  }
  const branch = await c.deps.git.currentBranch(c.root);
  if (branch !== startBranch || (await c.deps.git.headCommit(c.root)) !== startHead) {
    return failure(`the ${label} committed or switched branch in the project root. Clean the project root by hand before unblocking the task.`, checkOutput);
  }
  return questionsOf(result) ?? outcomeVerdict;
}

interface WriteJudgement {
  verdict: Verdict | null;
  check: { ok: boolean; output: string } | null;
  unchanged: boolean;
}

async function afterWrite(c: WorkflowRunContext, runId: number, result: PhaseResult, subject: string, startHead: string): Promise<WriteJudgement> {
  const { git } = c.deps;
  const note = (text: string): void => c.emit(runId, 'harness', text);
  const changed = await git.protectedChanges(c.root, c.snapshot);
  if (changed.length > 0) {
    return { verdict: failure(protectedAfterReason(changed)), check: null, unchanged: false };
  }
  const now = await git.currentBranch(c.root);
  if (now !== c.branch) {
    return { verdict: failure(`the agent left branch ${c.branch} for ${now}. Clean the project root by hand before unblocking the task.`), check: null, unchanged: false };
  }
  const early = questionsOf(result) ?? judgeOutcome(c.deps, runId, result.outcome);
  let check: { ok: boolean; output: string } | null = null;
  if (early === null) {
    check = await git.runCheck(c.root, c.project.checkCommand, CHECK_TIMEOUT_MS);
    note(`check ${check.ok ? 'passed' : 'failed'}`);
    const afterCheck = await git.protectedChanges(c.root, c.snapshot);
    if (afterCheck.length > 0) {
      return { verdict: failure(protectedAfterReason(afterCheck), check.output), check, unchanged: false };
    }
  }
  const hash = await git.commitIfChanged(c.root, subject);
  if (hash !== null) {
    note(`commit ${hash} of the files the agent left uncommitted`);
  }
  if (early !== null) {
    return { verdict: early, check: null, unchanged: false };
  }
  return { verdict: null, check, unchanged: (await git.headCommit(c.root)) === startHead };
}

export async function runWorkflow(c: WorkflowRunContext): Promise<WorkflowResult> {
  const { deps } = c;
  const steps = [...c.workflow.steps].sort((a, b) => a.position - b.position);
  const range = loopRange(steps);
  const max = c.workflow.maxLoops;
  const suffix = c.pmTaskId === null ? '' : ` (#${c.pmTaskId})`;

  let firstRun: Run | null = null;
  let firstOutput: string | null = null;
  let previousOutput: string | null = null;
  let previousIsFirst = false;
  const state: { check: { ok: boolean; output: string } | null; last: (StepResult & { kind: 'ok' }) | null } = { check: null, last: null };
  let firstWriteDone = false;
  let lastWriteReport = '';
  const outputs: string[] = [];

  const runPhase = async (run: Run, agent: Agent, prompt: string): Promise<PhaseResult> => {
    let report = '';
    const mcpConfigPath = writeMcpConfig(join(deps.config.dataDir, 'mcp', `run-${run.id}`), deps.config.pmUrl, deps.config.pmToken);
    const outcome = await deps.runClaude({
      bin: deps.config.claudeBin,
      cwd: c.root,
      args: buildClaudeArgs({ mode: agent.mode, skill: agent.skill, model: agent.model, effort: agent.effort, prompt, mcpConfigPath, systemAppend: agentSystemAppend(agent) }),
      timeoutMs: RUN_TIMEOUT_MS,
      onEvent: (e) => {
        if (e.kind === 'result') {
          report = e.text;
        }
        c.emit(run.id, e.kind, e.text, e.raw);
      },
      shouldCancel: () => deps.store.isCancelRequested(run.id),
    });
    return { outcome, report };
  };

  const runStep = async (index: number, round: number, inLoop: boolean): Promise<StepResult> => {
    const step = steps[index]!;
    const agent = agentOfStep(c.agents, step);
    let run: Run;
    if (firstRun === null && c.firstRun) {
      run = c.firstRun;
    } else {
      run = newStepRun(c, step, agent, c.branch);
    }
    firstRun ??= run;
    if (inLoop) {
      c.emit(run.id, 'harness', `round ${round} of ${max}: ${agent.name}`);
    }
    const checkOutput = state.check === null ? null : state.check.output;
    let result: PhaseResult = { outcome: emptyOutcome(), report: '' };
    try {
      const startHead = await deps.git.headCommit(c.root);
      const startBranch = agent.mode === 'read' ? await deps.git.currentBranch(c.root) : '';
      const prompt = buildStepPrompt({
        source: c.source,
        project: c.project,
        ctx: { root: c.root, branch: c.branch },
        baseBranch: c.project.baseBranch,
        agent,
        loop: inLoop ? { round, max } : null,
        firstOutput: index === 0 ? null : firstOutput,
        previousOutput: previousIsFirst ? null : previousOutput,
        checkOutput: state.check !== null && !state.check.ok ? state.check.output : null,
        writeRan: firstWriteDone,
      });
      result = await runPhase(run, agent, prompt);
      let review: ReviewResult | null = null;
      if (agent.mode === 'read') {
        const label = firstWriteDone ? 'review' : 'planning run';
        const verdict = await afterRead(c, label, run.id, result, checkOutput, startHead, startBranch);
        if (verdict !== null) {
          return { kind: 'stop', run, verdict, outcome: result.outcome, report: result.report };
        }
        if (result.report.trim() === '') {
          return { kind: 'stop', run, verdict: failure(`the ${label} returned no output`, checkOutput), outcome: result.outcome, report: result.report };
        }
      } else {
        const subject = round === 1 ? `agent: ${c.taskName}${suffix}` : `agent: fixes after review ${round - 1}, ${c.taskName}${suffix}`;
        const judged = await afterWrite(c, run.id, result, subject, startHead);
        if (judged.verdict !== null) {
          return { kind: 'stop', run, verdict: judged.verdict, outcome: result.outcome, report: result.report };
        }
        state.check = judged.check;
        const first = !firstWriteDone;
        firstWriteDone = true;
        if (first && judged.unchanged) {
          if (c.source.kind === 'cron') {
            return { kind: 'no_work', run, result };
          }
          return { kind: 'stop', run, verdict: failure('the agent did not change any file'), outcome: result.outcome, report: result.report };
        }
        lastWriteReport = result.report;
      }
      if (c.source.kind === 'cron' && parseNoWork(result.report)) {
        return { kind: 'no_work', run, result };
      }
      const output = agent.mode === 'read' ? (parsePlan(result.report) ?? result.report) : result.report;
      let reportPath: string | null = null;
      if (step.saveReport) {
        reportPath = `${REVIEWS_DIR}run-${firstRun.id}-step-${step.position}-loop-${round}.md`;
        await deps.git.writeReport(c.root, reportPath, output);
        c.emit(run.id, 'harness', `saved the output to ${reportPath}`);
      }
      if (step.isGate) {
        review = parseReview(result.report);
        c.emit(run.id, 'harness', `review verdict: ${review.verdict ?? 'missing'}`);
        if (review.verdict === null) {
          const where = reportPath === null ? '' : ` Report: ${reportPath}`;
          return { kind: 'stop', run, verdict: failure(`the review returned no verdict.${where}`, state.check === null ? null : state.check.output), outcome: result.outcome, report: result.report };
        }
      }
      const pmTaskId = c.pmTaskId;
      if (step.postComment && pmTaskId !== null) {
        await c.pmWrite(run.id, 'comment', () => deps.pm.addComment(pmTaskId, planComment(run, output)));
      }
      outputs.push(output);
      if (index === 0) {
        firstOutput = output;
      }
      previousIsFirst = index === 0;
      previousOutput = reportPath === null ? output : `${output}\n\nThe full output is saved at ${reportPath}.`;
      return { kind: 'ok', run, result, review, reportPath };
    } catch (err) {
      return { kind: 'stop', run, verdict: failure(message(err), state.check === null ? null : state.check.output), outcome: result.outcome, report: result.report };
    }
  };

  let gate: (ReviewResult & { reportPath: string | null; rounds: number }) | null = null;
  const finishPrevious = (): void => {
    if (state.last !== null) {
      deps.store.finishRun(state.last.run.id, 'succeeded', null, state.last.result.outcome.costUsd);
    }
  };
  const step = async (index: number, round: number, inLoop: boolean): Promise<WorkflowResult | null> => {
    finishPrevious();
    state.last = null;
    const r = await runStep(index, round, inLoop);
    if (r.kind === 'stop') {
      return r;
    }
    if (r.kind === 'no_work') {
      return { kind: 'no_work', lastRun: r.run, outcome: r.result.outcome, report: r.result.report };
    }
    state.last = r;
    return null;
  };

  const loopStart = range?.start ?? steps.length;
  const loopEnd = range?.end ?? steps.length - 1;
  let round = 1;
  for (let i = 0; i < loopStart; i++) {
    const stopped = await step(i, round, false);
    if (stopped) {
      return stopped;
    }
  }
  if (range !== null) {
    for (round = 1; round <= max; round++) {
      for (let i = range.start; i <= range.end; i++) {
        const stopped = await step(i, round, true);
        if (stopped) {
          return stopped;
        }
      }
      const done = state.last!;
      const review = done.review!;
      gate = { ...review, reportPath: done.reportPath, rounds: round };
      if (review.verdict === 'READY') {
        break;
      }
      if (round === max && review.verdict === 'READY WITH MINOR IMPROVEMENTS') {
        break;
      }
      if (round === max) {
        const where = done.reportPath === null ? '' : ` Report: ${done.reportPath}`;
        return {
          kind: 'stop',
          run: done.run,
          verdict: failure(`the review found the work NOT READY after ${max} development and review cycles. The work is committed on branch ${c.branch}, no pull request was created.${where}\nMust fix:\n${review.mustFix ?? 'not listed'}`, state.check === null ? null : state.check.output),
          outcome: done.result.outcome,
          report: done.result.report,
        };
      }
    }
    round = Math.min(round, max);
  }
  for (let i = loopEnd + 1; i < steps.length; i++) {
    const stopped = await step(i, round, false);
    if (stopped) {
      return stopped;
    }
  }
  const final = state.last!;
  if (state.check !== null && !state.check.ok) {
    return { kind: 'stop', run: final.run, verdict: failure('the project check failed', state.check.output), outcome: final.result.outcome, report: final.result.report };
  }
  return { kind: 'done', lastRun: final.run, outcome: final.result.outcome, outputs, checkOutput: state.check === null ? '' : state.check.output, gate, lastWriteReport };
}
