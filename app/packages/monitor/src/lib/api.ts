import { useQuery } from '@tanstack/react-query';
import { defaultSteps } from './workflowEdit';
import type { Agent, CatalogJob, Lane, LaneSource, LedgerEntry, Project, Run, Workflow, WorkflowStep } from '@harness/shared';

export interface PmProject {
  id: number;
  name: string;
  repoUrl: string | null;
}

export interface RepoStatus {
  state: 'missing' | 'notGit' | 'noBranch' | 'ready';
  remote: string | null;
}

export interface PmTaskList {
  id: number;
  name: string;
  finishedTask: boolean;
  tasks: { id: number; name: string; position: number }[];
}

export interface Settings {
  workingHours: { start: string; end: string } | null;
  pausedUntil: number | null;
}

export interface Block {
  pmTaskId: number;
  runId: number;
  reason: string;
  createdAt: string;
}

export interface LaneBody {
  pmProjectId: number;
  name: string;
  enabled: boolean;
  workflowId: number;
  source: LaneSource;
  pmTaskListId: number | null;
  cron: string | null;
  cronInstructions: string | null;
}

export type AgentBody = Omit<Agent, 'id'>;

export interface WorkflowBody {
  pmProjectId: number;
  name: string;
  maxLoops: number;
  steps: Omit<WorkflowStep, 'id' | 'workflowId'>[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? 'GET',
      headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new Error('Server is unavailable.');
  }
  if (!res.ok) {
    let message = `Error ${res.status}.`;
    try {
      const data = (await res.json()) as { error?: unknown };
      if (typeof data.error === 'string') message = data.error;
    } catch {
      message = `Error ${res.status}.`;
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  runs: () => request<Run[]>('/api/runs'),
  run: (id: number) => request<Run>(`/api/runs/${id}`),
  stopRun: (id: number) => request<{ ok: true }>(`/api/runs/${id}/stop`, { method: 'POST' }),
  lanes: () => request<Lane[]>('/api/lanes'),
  createLane: (body: LaneBody) => request<Lane>('/api/lanes', { method: 'POST', body }),
  updateLane: (id: number, body: Partial<LaneBody>) => request<Lane>(`/api/lanes/${id}`, { method: 'PUT', body }),
  deleteLane: (id: number) => request<void>(`/api/lanes/${id}`, { method: 'DELETE' }),
  ledger: (laneId: number) => request<LedgerEntry[]>(`/api/lanes/${laneId}/ledger`),
  runLaneNow: (laneId: number) => request<{ ok: true }>(`/api/lanes/${laneId}/run`, { method: 'POST' }),
  agents: () => request<Agent[]>('/api/agents'),
  createAgent: (body: AgentBody) => request<Agent>('/api/agents', { method: 'POST', body }),
  updateAgent: (id: number, body: AgentBody) => request<Agent>(`/api/agents/${id}`, { method: 'PUT', body }),
  deleteAgent: (id: number) => request<void>(`/api/agents/${id}`, { method: 'DELETE' }),
  workflows: (pmProjectId: number) => request<Workflow[]>(`/api/projects/${pmProjectId}/workflows`),
  createWorkflow: (body: WorkflowBody) => request<Workflow>('/api/workflows', { method: 'POST', body }),
  updateWorkflow: (id: number, body: WorkflowBody) => request<Workflow>(`/api/workflows/${id}`, { method: 'PUT', body }),
  deleteWorkflow: (id: number) => request<void>(`/api/workflows/${id}`, { method: 'DELETE' }),
  projects: () => request<Project[]>('/api/projects'),
  projectCatalog: async (pmProjectId: number): Promise<{ markdown: string; file: string } | null> => {
    try {
      return await request<{ markdown: string; file: string }>(`/api/projects/${pmProjectId}/catalog`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  },
  catalogJob: (pmProjectId: number) => request<CatalogJob | null>(`/api/projects/${pmProjectId}/catalog/job`),
  syncCatalog: (pmProjectId: number) => request<CatalogJob>(`/api/projects/${pmProjectId}/catalog/sync`, { method: 'POST' }),
  saveProject: (body: Project) => request<Project>('/api/projects', { method: 'PUT', body }),
  repoStatus: (path: string, branch: string) =>
    request<RepoStatus>(`/api/repo-status?path=${encodeURIComponent(path)}&branch=${encodeURIComponent(branch)}`),
  initRepo: (body: { path: string; baseBranch: string; remoteUrl: string | null }) =>
    request<RepoStatus>('/api/repo-init', { method: 'POST', body }),
  setProjectEnabled: (pmProjectId: number, enabled: boolean) =>
    request<Project>(`/api/projects/${pmProjectId}/enabled`, { method: 'PUT', body: { enabled } }),
  pmProjects: () => request<PmProject[]>('/api/pm/projects'),
  pmLists: (projectId: number) => request<PmTaskList[]>(`/api/pm/projects/${projectId}/lists`),
  settings: () => request<Settings>('/api/settings'),
  saveSettings: (body: { workingHours?: { start: string; end: string } | null }) =>
    request<Settings>('/api/settings', { method: 'PUT', body }),
  blocks: () => request<Block[]>('/api/blocks'),
  unblock: (pmTaskId: number) => request<void>(`/api/blocks/${pmTaskId}`, { method: 'DELETE' }),
};

export const useRuns = () => useQuery({ queryKey: ['runs'], queryFn: api.runs, refetchInterval: 5000 });
export const useLanes = () => useQuery({ queryKey: ['lanes'], queryFn: api.lanes, refetchInterval: 10000 });
export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: api.projects });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: api.settings, refetchInterval: 10000 });
export const useBlocks = () => useQuery({ queryKey: ['blocks'], queryFn: api.blocks, refetchInterval: 10000 });
export const usePmLists = (projectId: number | undefined) =>
  useQuery({
    queryKey: ['pmLists', projectId],
    queryFn: () => api.pmLists(projectId as number),
    enabled: projectId !== undefined,
    refetchInterval: 10000,
  });
export const useAgents = () => useQuery({ queryKey: ['agents'], queryFn: api.agents });
export const useWorkflows = (pmProjectId: number) =>
  useQuery({ queryKey: ['workflows', pmProjectId], queryFn: () => api.workflows(pmProjectId) });
export const useLedger = (laneId: number) =>
  useQuery({ queryKey: ['ledger', laneId], queryFn: () => api.ledger(laneId), refetchInterval: 10000 });

export async function ensureWorkflow(pmProjectId: number): Promise<number> {
  const existing = await api.workflows(pmProjectId);
  if (existing.length > 0) {
    return existing[0]!.id;
  }
  const steps = defaultSteps(await api.agents());
  if (steps === null) {
    throw new Error('The project has no workflow. Create one in the Workflows tab.');
  }
  const created = await api.createWorkflow({ pmProjectId, name: 'Default', maxLoops: 3, steps });
  return created.id;
}
