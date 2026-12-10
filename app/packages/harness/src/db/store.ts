import { DatabaseSync } from 'node:sqlite';
import type { Agent, AgentMode, CatalogJob, Effort, Lane, LaneSource, LedgerEntry, Model, Project, Run, RunEvent, RunPhase, RunStatus, Workflow, WorkflowStep } from '@harness/shared';
import { migrateV2 } from './migrateV2.js';
import { SCHEMA } from './schema.js';

type Row = Record<string, any>;

export interface Block {
  pmTaskId: number;
  runId: number;
  reason: string;
  createdAt: string;
}

export type CancelReason = 'manual' | 'shutdown';

export type NewRun = Omit<Run, 'id' | 'finishedAt' | 'error' | 'costUsd' | 'status' | 'stepId' | 'stepName'> & { stepId?: number | null; stepName?: string | null };
export type LaneInput = Omit<Lane, 'id'> & { id?: number };
export type AgentInput = Omit<Agent, 'id'> & { id?: number };
export type WorkflowInput = Omit<Workflow, 'id' | 'steps'> & { id?: number; steps: Omit<WorkflowStep, 'id' | 'workflowId'>[] };
export type LedgerInput = Omit<LedgerEntry, 'id'>;

export interface Store {
  upsertProject(p: Project): void;
  listProjects(): Project[];
  getProject(id: number): Project | null;
  saveLane(l: LaneInput): Lane;
  listLanes(): Lane[];
  deleteLane(id: number): void;
  saveAgent(a: AgentInput): Agent;
  listAgents(): Agent[];
  getAgent(id: number): Agent | null;
  deleteAgent(id: number): void;
  saveWorkflow(w: WorkflowInput): Workflow;
  listWorkflows(pmProjectId?: number): Workflow[];
  getWorkflow(id: number): Workflow | null;
  deleteWorkflow(id: number): void;
  addLedger(e: LedgerInput): LedgerEntry;
  listLedger(laneId: number, limit: number): LedgerEntry[];
  setLedgerPrState(id: number, state: LedgerEntry['prState']): void;
  lastCronFire(laneId: number): string | null;
  setLastCronFire(laneId: number, iso: string): void;
  createRun(r: NewRun): Run;
  finishRun(id: number, status: RunStatus, error: string | null, costUsd: number | null): void;
  getRun(id: number): Run | null;
  listRuns(limit: number): Run[];
  runningRunForLane(laneId: number): Run | null;
  runningRunForProject(pmProjectId: number): Run | null;
  runningRuns(): Run[];
  appendEvent(e: Omit<RunEvent, 'seq'>): RunEvent;
  eventsAfter(runId: number, seq: number): RunEvent[];
  requestCancel(runId: number, reason?: CancelReason): void;
  isCancelRequested(runId: number): boolean;
  cancelReason(runId: number): CancelReason | null;
  block(pmTaskId: number, runId: number, reason: string): void;
  unblock(pmTaskId: number): void;
  blockedTaskIds(): Set<number>;
  listBlocks(): Block[];
  getSetting<T>(key: string, fallback: T): T;
  setSetting(key: string, value: unknown): void;
  setProjectEnabled(pmProjectId: number, enabled: boolean): void;
  saveCatalogJob(job: CatalogJob): void;
  getCatalogJob(pmProjectId: number): CatalogJob | null;
  failRunningCatalogJobs(reason: string): void;
}

const toProject = (r: Row): Project => ({
  pmProjectId: r.pm_project_id,
  name: r.name,
  repoPath: r.repo_path,
  baseBranch: r.base_branch,
  checkCommand: r.check_command,
  inProgressListName: r.in_progress_list_name,
  inReviewListName: r.in_review_list_name,
  inProgressListId: r.in_progress_list_id ?? null,
  inReviewListId: r.in_review_list_id ?? null,
  blockedListId: r.blocked_list_id ?? null,
  enabled: r.enabled === 1,
});

const toLane = (r: Row): Lane => ({
  id: r.id,
  pmProjectId: r.pm_project_id,
  name: r.name,
  enabled: r.enabled === 1,
  workflowId: r.workflow_id,
  source: r.source as LaneSource,
  pmTaskListId: r.pm_task_list_id ?? null,
  cron: r.cron ?? null,
  cronInstructions: r.cron_instructions ?? null,
});

const toAgent = (r: Row): Agent => ({
  id: r.id,
  name: r.name,
  instructions: r.instructions,
  model: r.model as Model,
  effort: r.effort as Effort,
  skill: r.skill ?? null,
  mode: r.mode as AgentMode,
});

const toStep = (r: Row): WorkflowStep => ({
  id: r.id,
  workflowId: r.workflow_id,
  position: r.position,
  agentId: r.agent_id,
  inLoop: r.in_loop === 1,
  isGate: r.is_gate === 1,
  postComment: r.post_comment === 1,
  saveReport: r.save_report === 1,
});

const toLedger = (r: Row): LedgerEntry => ({
  id: r.id,
  laneId: r.lane_id,
  runId: r.run_id,
  createdAt: r.created_at,
  outcome: r.outcome,
  summary: r.summary,
  prUrl: r.pr_url ?? null,
  prState: r.pr_state ?? null,
});

const toRun = (r: Row): Run => ({
  id: r.id,
  phase: r.phase as RunPhase,
  laneId: r.lane_id,
  stepId: r.step_id ?? null,
  stepName: r.step_name ?? null,
  pmTaskId: r.pm_task_id ?? null,
  taskName: r.task_name,
  model: r.model as Model,
  effort: r.effort as Effort,
  status: r.status as RunStatus,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  error: r.error,
  branch: r.branch,
  worktreePath: r.worktree_path,
  costUsd: r.cost_usd,
});

const toEvent = (r: Row): RunEvent => ({
  runId: r.run_id,
  seq: r.seq,
  ts: r.ts,
  kind: r.kind,
  text: r.text,
  raw: JSON.parse(r.raw),
});

export function openStore(path: string): Store {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec(SCHEMA);
  const projectColumns = new Set((db.prepare('PRAGMA table_info(projects)').all() as Row[]).map((c) => c.name));
  for (const col of ['in_progress_list_id', 'in_review_list_id', 'blocked_list_id']) {
    if (!projectColumns.has(col)) db.exec(`ALTER TABLE projects ADD COLUMN ${col} INTEGER`);
  }
  const runColumns = new Set((db.prepare('PRAGMA table_info(runs)').all() as Row[]).map((c) => c.name));
  if (!runColumns.has('phase')) db.exec(`ALTER TABLE runs ADD COLUMN phase TEXT NOT NULL DEFAULT 'implement'`);
  if (!projectColumns.has('enabled')) {
    db.exec('ALTER TABLE projects ADD COLUMN enabled INTEGER NOT NULL DEFAULT 0');
    const global = db.prepare(`SELECT value FROM settings WHERE key = 'enabled'`).get() as { value: string } | undefined;
    if (global?.value === 'true') {
      db.exec('UPDATE projects SET enabled = 1');
    }
  }
  migrateV2(db);

  const all = (sql: string, ...args: any[]): Row[] => db.prepare(sql).all(...args) as Row[];
  const one = (sql: string, ...args: any[]): Row | null => (db.prepare(sql).get(...args) as Row | undefined) ?? null;
  const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);

  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
  const toWorkflow = (r: Row): Workflow => ({
    id: r.id,
    pmProjectId: r.pm_project_id,
    name: r.name,
    maxLoops: r.max_loops,
    steps: all('SELECT * FROM workflow_steps WHERE workflow_id = ? ORDER BY position, id', r.id).map(toStep),
  });
  const getWorkflow = (id: number): Workflow | null => {
    const r = one('SELECT * FROM workflows WHERE id = ?', id);
    return r ? toWorkflow(r) : null;
  };
  const cronKey = (laneId: number) => `cronFired:${laneId}`;

  const getRun = (id: number): Run | null => {
    const r = one('SELECT * FROM runs WHERE id = ?', id);
    return r ? toRun(r) : null;
  };

  return {
    upsertProject(p) {
      run(
        `INSERT INTO projects (pm_project_id, name, repo_path, base_branch, check_command, in_progress_list_name, in_review_list_name, in_progress_list_id, in_review_list_id, blocked_list_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(pm_project_id) DO UPDATE SET name = excluded.name, repo_path = excluded.repo_path,
           base_branch = excluded.base_branch, check_command = excluded.check_command,
           in_progress_list_name = excluded.in_progress_list_name, in_review_list_name = excluded.in_review_list_name,
           in_progress_list_id = excluded.in_progress_list_id, in_review_list_id = excluded.in_review_list_id, blocked_list_id = excluded.blocked_list_id`,
        p.pmProjectId, p.name, p.repoPath, p.baseBranch, p.checkCommand, p.inProgressListName, p.inReviewListName, p.inProgressListId, p.inReviewListId, p.blockedListId ?? null,
      );
    },
    saveCatalogJob(j) {
      run(
        `INSERT INTO catalog_jobs (pm_project_id, status, started_at, finished_at, error) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(pm_project_id) DO UPDATE SET status = excluded.status, started_at = excluded.started_at,
           finished_at = excluded.finished_at, error = excluded.error`,
        j.pmProjectId, j.status, j.startedAt, j.finishedAt, j.error,
      );
    },
    getCatalogJob(pmProjectId) {
      const r = one('SELECT * FROM catalog_jobs WHERE pm_project_id = ?', pmProjectId);
      return r ? { pmProjectId: r.pm_project_id, status: r.status, startedAt: r.started_at, finishedAt: r.finished_at ?? null, error: r.error ?? null } : null;
    },
    failRunningCatalogJobs(reason) {
      run(`UPDATE catalog_jobs SET status = 'failed', error = ? WHERE status = 'running'`, reason);
    },
    setProjectEnabled(pmProjectId, enabled) {
      run('UPDATE projects SET enabled = ? WHERE pm_project_id = ?', enabled ? 1 : 0, pmProjectId);
    },
    listProjects: () => all('SELECT * FROM projects ORDER BY pm_project_id').map(toProject),
    getProject(id) {
      const r = one('SELECT * FROM projects WHERE pm_project_id = ?', id);
      return r ? toProject(r) : null;
    },

    saveLane(l) {
      if (l.id === undefined) {
        const res = run(
          'INSERT INTO lanes (pm_project_id, name, enabled, workflow_id, source, pm_task_list_id, cron, cron_instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          l.pmProjectId, l.name, l.enabled ? 1 : 0, l.workflowId, l.source, l.pmTaskListId, l.cron, l.cronInstructions,
        );
        return { ...l, id: Number(res.lastInsertRowid) };
      }
      run(
        'UPDATE lanes SET pm_project_id = ?, name = ?, enabled = ?, workflow_id = ?, source = ?, pm_task_list_id = ?, cron = ?, cron_instructions = ? WHERE id = ?',
        l.pmProjectId, l.name, l.enabled ? 1 : 0, l.workflowId, l.source, l.pmTaskListId, l.cron, l.cronInstructions, l.id,
      );
      return { ...l, id: l.id };
    },
    listLanes: () => all('SELECT * FROM lanes ORDER BY id').map(toLane),
    deleteLane(id) {
      run('DELETE FROM lanes WHERE id = ?', id);
    },

    saveAgent(a) {
      if (a.id === undefined) {
        const res = run(
          'INSERT INTO agents (name, instructions, model, effort, skill, mode) VALUES (?, ?, ?, ?, ?, ?)',
          a.name, a.instructions, a.model, a.effort, a.skill, a.mode,
        );
        return { ...a, id: Number(res.lastInsertRowid) };
      }
      run('UPDATE agents SET name = ?, instructions = ?, model = ?, effort = ?, skill = ?, mode = ? WHERE id = ?', a.name, a.instructions, a.model, a.effort, a.skill, a.mode, a.id);
      return { ...a, id: a.id };
    },
    listAgents: () => all('SELECT * FROM agents ORDER BY id').map(toAgent),
    getAgent(id) {
      const r = one('SELECT * FROM agents WHERE id = ?', id);
      return r ? toAgent(r) : null;
    },
    deleteAgent(id) {
      run('DELETE FROM agents WHERE id = ?', id);
    },

    saveWorkflow(w) {
      const id = tx(() => {
        let wfId: number;
        if (w.id === undefined) {
          wfId = Number(run('INSERT INTO workflows (pm_project_id, name, max_loops) VALUES (?, ?, ?)', w.pmProjectId, w.name, w.maxLoops).lastInsertRowid);
        } else {
          wfId = w.id;
          run('UPDATE workflows SET pm_project_id = ?, name = ?, max_loops = ? WHERE id = ?', w.pmProjectId, w.name, w.maxLoops, wfId);
          run('DELETE FROM workflow_steps WHERE workflow_id = ?', wfId);
        }
        for (const s of w.steps) {
          run(
            'INSERT INTO workflow_steps (workflow_id, position, agent_id, in_loop, is_gate, post_comment, save_report) VALUES (?, ?, ?, ?, ?, ?, ?)',
            wfId, s.position, s.agentId, s.inLoop ? 1 : 0, s.isGate ? 1 : 0, s.postComment ? 1 : 0, s.saveReport ? 1 : 0,
          );
        }
        return wfId;
      });
      return getWorkflow(id)!;
    },
    listWorkflows(pmProjectId) {
      const rows = pmProjectId === undefined
        ? all('SELECT * FROM workflows ORDER BY id')
        : all('SELECT * FROM workflows WHERE pm_project_id = ? ORDER BY id', pmProjectId);
      return rows.map(toWorkflow);
    },
    getWorkflow,
    deleteWorkflow(id) {
      tx(() => {
        run('DELETE FROM workflow_steps WHERE workflow_id = ?', id);
        run('DELETE FROM workflows WHERE id = ?', id);
      });
    },

    addLedger(e) {
      const res = run(
        'INSERT INTO ledger (lane_id, run_id, created_at, outcome, summary, pr_url, pr_state) VALUES (?, ?, ?, ?, ?, ?, ?)',
        e.laneId, e.runId, e.createdAt, e.outcome, e.summary, e.prUrl, e.prState,
      );
      return { ...e, id: Number(res.lastInsertRowid) };
    },
    listLedger: (laneId, limit) => all('SELECT * FROM ledger WHERE lane_id = ? ORDER BY id DESC LIMIT ?', laneId, limit).map(toLedger),
    setLedgerPrState(id, state) {
      run('UPDATE ledger SET pr_state = ? WHERE id = ?', state, id);
    },
    lastCronFire(laneId) {
      const r = one('SELECT value FROM settings WHERE key = ?', cronKey(laneId));
      return r ? (JSON.parse(r.value) as string) : null;
    },
    setLastCronFire(laneId, iso) {
      run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', cronKey(laneId), JSON.stringify(iso));
    },

    createRun(r) {
      const res = run(
        `INSERT INTO runs (phase, lane_id, step_id, step_name, pm_task_id, task_name, model, effort, status, started_at, branch, worktree_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)`,
        r.phase, r.laneId, r.stepId ?? null, r.stepName ?? null, r.pmTaskId, r.taskName, r.model, r.effort, r.startedAt, r.branch, r.worktreePath,
      );
      return getRun(Number(res.lastInsertRowid))!;
    },
    finishRun(id, status, error, costUsd) {
      run('UPDATE runs SET status = ?, error = ?, cost_usd = ?, finished_at = ? WHERE id = ?', status, error, costUsd, new Date().toISOString(), id);
    },
    getRun,
    listRuns: (limit) => all('SELECT * FROM runs ORDER BY id DESC LIMIT ?', limit).map(toRun),
    runningRunForLane(laneId) {
      const r = one("SELECT * FROM runs WHERE lane_id = ? AND status = 'running' ORDER BY id DESC LIMIT 1", laneId);
      return r ? toRun(r) : null;
    },
    runningRunForProject(pmProjectId) {
      const r = one(
        "SELECT runs.* FROM runs JOIN lanes ON lanes.id = runs.lane_id WHERE lanes.pm_project_id = ? AND runs.status = 'running' ORDER BY runs.id DESC LIMIT 1",
        pmProjectId,
      );
      return r ? toRun(r) : null;
    },
    runningRuns: () => all("SELECT * FROM runs WHERE status = 'running' ORDER BY id").map(toRun),

    appendEvent(e) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const next = one('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM run_events WHERE run_id = ?', e.runId)!.seq as number;
        run('INSERT INTO run_events (run_id, seq, ts, kind, text, raw) VALUES (?, ?, ?, ?, ?, ?)', e.runId, next, e.ts, e.kind, e.text, JSON.stringify(e.raw ?? null));
        db.exec('COMMIT');
        return { ...e, seq: next };
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    eventsAfter: (runId, seq) => all('SELECT * FROM run_events WHERE run_id = ? AND seq > ? ORDER BY seq', runId, seq).map(toEvent),

    requestCancel(runId, reason = 'manual') {
      run('UPDATE runs SET cancel_requested = ? WHERE id = ?', reason === 'shutdown' ? 2 : 1, runId);
    },
    isCancelRequested: (runId) => (one('SELECT cancel_requested FROM runs WHERE id = ?', runId)?.cancel_requested ?? 0) > 0,
    cancelReason(runId) {
      const v = one('SELECT cancel_requested FROM runs WHERE id = ?', runId)?.cancel_requested;
      return v === 2 ? 'shutdown' : v === 1 ? 'manual' : null;
    },

    block(pmTaskId, runId, reason) {
      run(
        `INSERT INTO blocks (pm_task_id, run_id, reason, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(pm_task_id) DO UPDATE SET run_id = excluded.run_id, reason = excluded.reason, created_at = excluded.created_at`,
        pmTaskId, runId, reason, new Date().toISOString(),
      );
    },
    unblock(pmTaskId) {
      run('DELETE FROM blocks WHERE pm_task_id = ?', pmTaskId);
    },
    blockedTaskIds: () => new Set(all('SELECT pm_task_id FROM blocks').map((r) => r.pm_task_id as number)),
    listBlocks: () =>
      all('SELECT * FROM blocks ORDER BY created_at').map((r) => ({ pmTaskId: r.pm_task_id, runId: r.run_id, reason: r.reason, createdAt: r.created_at })),

    getSetting<T>(key: string, fallback: T): T {
      const r = one('SELECT value FROM settings WHERE key = ?', key);
      return r ? (JSON.parse(r.value) as T) : fallback;
    },
    setSetting(key, value) {
      run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value ?? null));
    },
  };
}
