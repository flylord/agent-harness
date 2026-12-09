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

export interface Lane {
  id: number;
  pmProjectId: number;
  pmTaskListId: number;
  name: string;
  model: Model;
  effort: Effort;
  enabled: boolean;
}

export const RUN_PHASES = ['plan', 'implement', 'review'] as const;
export type RunPhase = (typeof RUN_PHASES)[number];

export interface Run {
  id: number;
  phase: RunPhase;
  laneId: number;
  pmTaskId: number;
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
