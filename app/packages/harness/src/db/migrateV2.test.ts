import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from './schema.js';
import { openStore } from './store.js';

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'harness-migrate-'));
  path = join(dir, 'db.sqlite');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function seedOld(withLanes: boolean): void {
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  if (withLanes) {
    db.exec(`INSERT INTO projects (pm_project_id, name, repo_path, base_branch, in_progress_list_name, in_review_list_name) VALUES
      (1, 'A', '/a', 'main', '', ''), (2, 'B', '/b', 'main', '', '')`);
    db.exec(`INSERT INTO lanes (id, pm_project_id, pm_task_list_id, name, model, effort, enabled) VALUES
      (1, 1, 100, 'a1', 'opus', 'high', 1), (2, 1, 101, 'a2', 'opus', 'high', 0), (3, 2, 200, 'b1', 'sonnet', 'low', 1)`);
    db.exec(`INSERT INTO runs (id, phase, lane_id, pm_task_id, task_name, model, effort, status, started_at, branch, worktree_path, cost_usd) VALUES
      (5, 'plan', 1, 7, 'T', 'opus', 'high', 'succeeded', '2026-12-09T10:00:00Z', 'b', '/a', 0.5),
      (9, 'review', 3, 8, 'U', 'sonnet', 'low', 'failed', '2026-12-09T11:00:00Z', 'b', '/b', 1.25)`);
  }
  db.close();
}

describe('migrateV2', () => {
  it('moves lanes to default agents and one workflow per project', () => {
    seedOld(true);
    const store = openStore(path);
    const agents = store.listAgents();
    expect(agents.map((a) => a.name)).toEqual(['Planer', 'Developer', 'Attack reviewer']);
    for (const a of agents) {
      expect(a).toMatchObject({ model: 'opus', effort: 'high' });
    }
    expect(agents[2]).toMatchObject({ skill: 'attack-review', mode: 'read' });
    const [planer, developer, reviewer] = agents;

    for (const pmProjectId of [1, 2]) {
      const wfs = store.listWorkflows(pmProjectId);
      expect(wfs).toHaveLength(1);
      expect(wfs[0]).toMatchObject({ name: 'Podrazumevani', maxLoops: 3 });
      expect(wfs[0]!.steps.map(({ id: _i, workflowId: _w, ...s }) => s)).toEqual([
        { position: 0, agentId: planer!.id, inLoop: false, isGate: false, postComment: true, saveReport: false },
        { position: 1, agentId: developer!.id, inLoop: true, isGate: false, postComment: false, saveReport: false },
        { position: 2, agentId: reviewer!.id, inLoop: true, isGate: true, postComment: false, saveReport: true },
      ]);
    }

    const lanes = store.listLanes();
    expect(lanes.map((l) => [l.id, l.pmTaskListId, l.source, l.workflowId])).toEqual([
      [1, 100, 'pm_list', store.listWorkflows(1)[0]!.id],
      [2, 101, 'pm_list', store.listWorkflows(1)[0]!.id],
      [3, 200, 'pm_list', store.listWorkflows(2)[0]!.id],
    ]);
    expect(lanes[1]!.enabled).toBe(false);

    expect(store.getRun(5)).toMatchObject({ id: 5, phase: 'plan', model: 'opus', costUsd: 0.5, stepId: null, stepName: null, pmTaskId: 7 });
    expect(store.getRun(9)).toMatchObject({ id: 9, phase: 'review', model: 'sonnet', costUsd: 1.25, stepId: null });

    const again = openStore(path);
    expect(again.listAgents()).toHaveLength(3);
    expect(again.listWorkflows()).toHaveLength(2);
  });

  it('gives an empty database sonnet/high agents and no workflow', () => {
    seedOld(false);
    const store = openStore(path);
    expect(store.listAgents()).toHaveLength(3);
    expect(store.listAgents().every((a) => a.model === 'sonnet' && a.effort === 'high')).toBe(true);
    expect(store.listWorkflows()).toEqual([]);
  });
});
