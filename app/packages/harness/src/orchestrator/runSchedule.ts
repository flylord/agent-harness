import type { Lane, LedgerEntry, LedgerOutcome, Run, RunEvent, RunStatus } from '@harness/shared';
import { cronBranchName, type ProtectedSnapshot } from '../git/workspace.js';
import type { Outcome } from '../runner/parseClaude.js';
import { backToBase, loadWorkflow, startBranch, type Deps, type Verdict } from './runLane.js';
import { agentOfStep, failure, newStepRun, runWorkflow } from './workflow.js';

const LEDGER_REFRESH = 20;
const LEDGER_PROMPT = 10;
const SUMMARY_CHARS = 500;
const UNKNOWN_PR_AFTER_MS = 7 * 24 * 3600 * 1000;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function hasOpenPullRequest(deps: Deps, lane: Lane, root: string): Promise<boolean> {
  let open = false;
  for (const entry of deps.store.listLedger(lane.id, LEDGER_REFRESH)) {
    if (entry.prState !== 'OPEN' || entry.prUrl === null) {
      continue;
    }
    try {
      const state = await deps.git.pullRequestState(root, entry.prUrl);
      if (state !== 'OPEN') {
        deps.store.setLedgerPrState(entry.id, state);
        continue;
      }
    } catch (err) {
      console.error(`lane ${lane.id}: could not read ${entry.prUrl}: ${message(err)}`);
      if (deps.now().getTime() - Date.parse(entry.createdAt) > UNKNOWN_PR_AFTER_MS) {
        continue;
      }
    }
    open = true;
  }
  return open;
}

interface Ending {
  status: RunStatus;
  error: string | null;
  ledger: LedgerOutcome;
  prUrl: string | null;
}

function endingOf(verdict: Verdict): Ending {
  if (verdict.kind === 'questions') {
    return { status: 'failed', error: 'the agent has questions', ledger: 'questions', prUrl: null };
  }
  if (verdict.kind === 'limited') {
    return { status: 'limited', error: 'usage limit reached', ledger: 'error', prUrl: null };
  }
  if (verdict.kind === 'shutdown') {
    return { status: 'canceled', error: 'service stopped', ledger: 'error', prUrl: null };
  }
  if (verdict.kind === 'failure') {
    return { status: verdict.status, error: verdict.reason, ledger: verdict.reason.includes('NOT READY') ? 'not_ready' : 'error', prUrl: null };
  }
  return { status: 'succeeded', error: null, ledger: 'pr', prUrl: verdict.publication.prUrl };
}

export async function runScheduleOnce(deps: Deps, lane: Lane, firedAt: Date): Promise<Run | null> {
  const { store, git } = deps;
  const project = store.getProject(lane.pmProjectId);
  if (!project) {
    throw new Error(`project ${lane.pmProjectId} is not configured`);
  }
  const { workflow, agents, firstStep } = loadWorkflow(store, lane);
  const root = project.repoPath;
  const skip = (why: string): null => {
    console.log(`lane ${lane.id}: scheduled run skipped, ${why}`);
    return null;
  };
  if (store.runningRunForProject(lane.pmProjectId)) {
    return skip('the project has an active run');
  }
  if (await hasOpenPullRequest(deps, lane, root)) {
    return skip('an earlier pull request is still open');
  }
  try {
    if (await git.hasChanges(root)) {
      return skip(`the root ${root} has uncommitted changes`);
    }
  } catch (err) {
    return skip(`could not read the root ${root}: ${message(err)}`);
  }

  const branch = cronBranchName(workflow.name, firedAt);
  const emit = (runId: number, kind: RunEvent['kind'], text: string, raw: unknown = null): void => {
    deps.onEvent(store.appendEvent({ runId, ts: deps.now().toISOString(), kind, text, raw }));
  };
  const runCtx = { deps, lane, pmTaskId: null, taskName: workflow.name, root };
  const firstRun = newStepRun(runCtx, firstStep, agentOfStep(agents, firstStep), branch);

  const finish = async (run: Run, ending: Ending, outcome: Outcome | null, report: string): Promise<Run | null> => {
    await backToBase(deps, root, project.baseBranch, branch, (t) => emit(run.id, 'harness', t));
    const errors: string[] = ending.error === null ? [] : [ending.error];
    try {
      store.addLedger({
        laneId: lane.id,
        runId: run.id,
        createdAt: firedAt.toISOString(),
        outcome: ending.ledger,
        summary: (report.trim() || ending.error || '').slice(0, SUMMARY_CHARS),
        prUrl: ending.prUrl,
        prState: ending.prUrl === null ? null : 'OPEN',
      });
    } catch (err) {
      errors.push(`saving the ledger failed: ${message(err)}`);
    }
    store.finishRun(run.id, ending.status, errors.join('\n') || null, outcome?.costUsd ?? null);
    return store.getRun(run.id);
  };
  const stop = (run: Run, verdict: Verdict, outcome: Outcome | null, report: string): Promise<Run | null> => {
    if (verdict.kind === 'limited') {
      store.setSetting('pausedUntil', verdict.resetsAt);
    }
    return finish(run, endingOf(verdict), outcome, report);
  };

  let snapshot: ProtectedSnapshot;
  try {
    snapshot = await startBranch(deps, root, project.baseBranch, branch, '', (t) => emit(firstRun.id, 'harness', t));
  } catch (err) {
    return stop(firstRun, failure(`could not start branch ${branch} from ${project.baseBranch}: ${message(err)}`), null, '');
  }
  emit(firstRun.id, 'harness', `scheduled run of ${workflow.name} in ${root} on branch ${branch} from ${project.baseBranch}`);

  const ledger: LedgerEntry[] = store.listLedger(lane.id, LEDGER_PROMPT);
  const result = await runWorkflow({
    deps,
    project,
    lane,
    workflow,
    agents,
    source: { kind: 'cron', instructions: lane.cronInstructions ?? '', ledger },
    root,
    branch,
    snapshot,
    pmTaskId: null,
    taskName: workflow.name,
    emit,
    pmWrite: async () => undefined,
    firstRun,
  });
  if (result.kind === 'stop') {
    return stop(result.run, result.verdict, result.outcome, result.report);
  }
  if (result.kind === 'no_work') {
    return finish(result.lastRun, { status: 'succeeded', error: null, ledger: 'no_work', prUrl: null }, result.outcome, result.report);
  }
  const note = (t: string): void => emit(result.lastRun.id, 'harness', t);
  try {
    await git.pushBranch(root, branch);
    note(`pushed ${branch}`);
    const body = `Scheduled run of workflow ${workflow.name}, lane ${lane.name}.\n\n${result.lastWriteReport}`;
    const prUrl = await git.openPullRequest(root, project.baseBranch, branch, workflow.name, body, true);
    note(`draft pull request ${prUrl}`);
    return finish(result.lastRun, { status: 'succeeded', error: null, ledger: 'pr', prUrl }, result.outcome, result.lastWriteReport);
  } catch (err) {
    note(`pull request failed: ${message(err)}`);
    return finish(result.lastRun, { status: 'failed', error: `pull request failed: ${message(err)}`, ledger: 'error', prUrl: null }, result.outcome, result.lastWriteReport);
  }
}
