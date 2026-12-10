export const MODELS = ['opus', 'sonnet', 'haiku'] as const;
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export type Model = (typeof MODELS)[number];
export type Effort = (typeof EFFORTS)[number];
export type RunStatus = 'running' | 'succeeded' | 'failed' | 'canceled' | 'lost' | 'limited' | 'blocked';

export interface Project {
  pmProjectId: number;
  name: string;
  repoPath: string;
  baseBranch: string;
  checkCommand: string | null;
  inProgressListName: string;
  inReviewListName: string;
  inProgressListId: number | null;
  inReviewListId: number | null;
  blockedListId?: number | null;
  enabled?: boolean;
}

export interface CatalogJob {
  pmProjectId: number;
  status: 'running' | 'succeeded' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
}

export const AGENT_MODES = ['read', 'write'] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

export interface Agent {
  id: number;
  name: string;
  instructions: string;
  model: Model;
  effort: Effort;
  skill: string | null;
  mode: AgentMode;
}

export interface WorkflowStep {
  id: number;
  workflowId: number;
  position: number;
  agentId: number;
  inLoop: boolean;
  isGate: boolean;
  postComment: boolean;
  saveReport: boolean;
}

export interface Workflow {
  id: number;
  pmProjectId: number;
  name: string;
  maxLoops: number;
  steps: WorkflowStep[];
}

export type LaneSource = 'pm_list' | 'cron';

export interface Lane {
  id: number;
  pmProjectId: number;
  name: string;
  enabled: boolean;
  workflowId: number;
  source: LaneSource;
  pmTaskListId: number | null;
  cron: string | null;
  cronInstructions: string | null;
}

export type LedgerOutcome = 'pr' | 'no_work' | 'questions' | 'not_ready' | 'error';
export type PrState = 'OPEN' | 'MERGED' | 'CLOSED';

export interface LedgerEntry {
  id: number;
  laneId: number;
  runId: number;
  createdAt: string;
  outcome: LedgerOutcome;
  summary: string;
  prUrl: string | null;
  prState: PrState | null;
}

export const RUN_PHASES = ['plan', 'implement', 'review', 'read', 'write'] as const;
export type RunPhase = (typeof RUN_PHASES)[number];

export interface Run {
  id: number;
  phase: RunPhase;
  laneId: number;
  stepId: number | null;
  stepName: string | null;
  pmTaskId: number | null;
  taskName: string;
  model: Model;
  effort: Effort;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  branch: string;
  worktreePath: string;
  costUsd: number | null;
}

export interface RunEvent {
  runId: number;
  seq: number;
  ts: string;
  kind: 'system' | 'assistant' | 'tool_use' | 'tool_result' | 'result' | 'rate_limit' | 'harness' | 'stderr';
  text: string;
  raw: unknown;
}

export function isModel(x: unknown): x is Model {
  return typeof x === 'string' && (MODELS as readonly string[]).includes(x);
}

export function isEffort(x: unknown): x is Effort {
  return typeof x === 'string' && (EFFORTS as readonly string[]).includes(x);
}
