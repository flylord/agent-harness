import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_AGENTS } from '../runner/defaultAgents.js';
import { LANES_V2, RUNS_V2, SCHEMA_V2_TABLES } from './schema.js';

type Row = Record<string, any>;

const DEFAULT_WORKFLOW = 'Podrazumevani';

export function migrateV2(db: DatabaseSync): void {
  const version = (db.prepare('PRAGMA user_version').get() as Row).user_version as number;
  if (version >= 2) {
    return;
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(SCHEMA_V2_TABLES);

    const pairs = db.prepare('SELECT model, effort, COUNT(*) AS n FROM lanes GROUP BY model, effort ORDER BY n DESC, MIN(id)').all() as Row[];
    const model = (pairs[0]?.model as string | undefined) ?? 'sonnet';
    const effort = (pairs[0]?.effort as string | undefined) ?? 'high';
    const insertAgent = db.prepare('INSERT INTO agents (name, instructions, model, effort, skill, mode) VALUES (?, ?, ?, ?, ?, ?)');
    const agentIds = new Map<string, number>();
    for (const a of DEFAULT_AGENTS) {
      agentIds.set(a.key, Number(insertAgent.run(a.name, a.instructions, model, effort, a.skill, a.mode).lastInsertRowid));
    }

    const projectIds = (db.prepare('SELECT pm_project_id FROM projects UNION SELECT pm_project_id FROM lanes ORDER BY 1').all() as Row[]).map(
      (r) => r.pm_project_id as number,
    );
    const insertWorkflow = db.prepare('INSERT INTO workflows (pm_project_id, name, max_loops) VALUES (?, ?, 3)');
    const insertStep = db.prepare(
      'INSERT INTO workflow_steps (workflow_id, position, agent_id, in_loop, is_gate, post_comment, save_report) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const workflowIds = new Map<number, number>();
    for (const pmProjectId of projectIds) {
      const wfId = Number(insertWorkflow.run(pmProjectId, DEFAULT_WORKFLOW).lastInsertRowid);
      workflowIds.set(pmProjectId, wfId);
      insertStep.run(wfId, 0, agentIds.get('planner')!, 0, 0, 1, 0);
      insertStep.run(wfId, 1, agentIds.get('developer')!, 1, 0, 0, 0);
      insertStep.run(wfId, 2, agentIds.get('reviewer')!, 1, 1, 0, 1);
    }

    const oldSeq = db.prepare(`SELECT name, seq FROM sqlite_sequence WHERE name IN ('lanes', 'runs')`).all() as Row[];
    db.exec(LANES_V2.replace('CREATE TABLE lanes', 'CREATE TABLE lanes_new'));
    db.exec(RUNS_V2.replace('CREATE TABLE runs', 'CREATE TABLE runs_new'));
    db.exec(`
INSERT INTO runs_new (id, phase, lane_id, pm_task_id, task_name, model, effort, status, started_at, finished_at, error, branch, worktree_path, cost_usd, cancel_requested)
  SELECT id, phase, lane_id, pm_task_id, task_name, model, effort, status, started_at, finished_at, error, branch, worktree_path, cost_usd, cancel_requested FROM runs;
DROP TABLE runs;
ALTER TABLE runs_new RENAME TO runs;
CREATE INDEX runs_lane_status ON runs (lane_id, status);
`);
    const insertLane = db.prepare(
      `INSERT INTO lanes_new (id, pm_project_id, name, enabled, workflow_id, source, pm_task_list_id) VALUES (?, ?, ?, ?, ?, 'pm_list', ?)`,
    );
    for (const l of db.prepare('SELECT * FROM lanes ORDER BY id').all() as Row[]) {
      insertLane.run(l.id, l.pm_project_id, l.name, l.enabled, workflowIds.get(l.pm_project_id)!, l.pm_task_list_id);
    }
    db.exec(`DROP TABLE lanes;
ALTER TABLE lanes_new RENAME TO lanes;
PRAGMA user_version = 2;`);
    const setSeq = db.prepare('UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = ?');
    for (const r of oldSeq) {
      setSeq.run(r.seq, r.name);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
