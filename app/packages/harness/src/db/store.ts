import { DatabaseSync } from 'node:sqlite';
import type { CatalogJob, Effort, Lane, Model, Project, Run, RunEvent, RunPhase, RunStatus } from '@harness/shared';
import { SCHEMA } from './schema.js';

type Row = Record<string, any>;

export interface Block {
  pmTaskId: number;
  runId: number;
  reason: string;
  createdAt: string;
}

export type CancelReason = 'manual' | 'shutdown';

export type NewRun = Omit<Run, 'id' | 'finishedAt' | 'error' | 'costUsd' | 'status'>;
export type LaneInput = Omit<Lane, 'id'> & { id?: number };

export interface Store {
  upsertProject(p: Project): void;
  listProjects(): Project[];
  getProject(id: number): Project | null;
  saveLane(l: LaneInput): Lane;
  listLanes(): Lane[];
  deleteLane(id: number): void;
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
  pmTaskListId: r.pm_task_list_id,
  name: r.name,
  model: r.model as Model,
  effort: r.effort as Effort,
  enabled: r.enabled === 1,
});

const toRun = (r: Row): Run => ({
  id: r.id,
  phase: r.phase as RunPhase,
  laneId: r.lane_id,
  pmTaskId: r.pm_task_id,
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

  const all = (sql: string, ...args: any[]): Row[] => db.prepare(sql).all(...args) as Row[];
  const one = (sql: string, ...args: any[]): Row | null => (db.prepare(sql).get(...args) as Row | undefined) ?? null;
  const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);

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
          'INSERT INTO lanes (pm_project_id, pm_task_list_id, name, model, effort, enabled) VALUES (?, ?, ?, ?, ?, ?)',
          l.pmProjectId, l.pmTaskListId, l.name, l.model, l.effort, l.enabled ? 1 : 0,
        );
        return { ...l, id: Number(res.lastInsertRowid) };
      }
      run(
        'UPDATE lanes SET pm_project_id = ?, pm_task_list_id = ?, name = ?, model = ?, effort = ?, enabled = ? WHERE id = ?',
        l.pmProjectId, l.pmTaskListId, l.name, l.model, l.effort, l.enabled ? 1 : 0, l.id,
      );
      return { ...l, id: l.id };
    },
    listLanes: () => all('SELECT * FROM lanes ORDER BY id').map(toLane),
    deleteLane(id) {
      run('DELETE FROM lanes WHERE id = ?', id);
    },

    createRun(r) {
      const res = run(
        `INSERT INTO runs (phase, lane_id, pm_task_id, task_name, model, effort, status, started_at, branch, worktree_path)
         VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)`,
        r.phase, r.laneId, r.pmTaskId, r.taskName, r.model, r.effort, r.startedAt, r.branch, r.worktreePath,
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
