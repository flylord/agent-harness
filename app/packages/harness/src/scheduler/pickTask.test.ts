import { beforeEach, describe, expect, it } from 'vitest';
import type { Lane } from '@harness/shared';
import type { PmTask } from '../pm/client.js';
import { FakePmClient } from '../pm/fakeClient.js';
import { pickTask } from './pickTask.js';

const lane: Lane = {
  id: 1,
  pmProjectId: 10,
  pmTaskListId: 100,
  name: 'lane',
  enabled: true,
  workflowId: 1,
  source: 'pm_list',
  cron: null,
  cronInstructions: null,
};

function task(id: number, over: Partial<PmTask> = {}): PmTask {
  return {
    id,
    name: `t${id}`,
    description: null,
    taskListId: 100,
    projectId: 10,
    predecessorIds: [],
    isFinished: false,
    ...over,
  };
}

let pm: FakePmClient;

function setup(entries: { id: number; position: number }[], tasks: PmTask[]) {
  pm.taskLists.set(10, [
    {
      id: 100,
      name: 'list',
      finishedTask: false,
      tasks: entries.map((e) => ({ ...e, name: `t${e.id}` })),
    },
    { id: 200, name: 'other', finishedTask: false, tasks: [{ id: 99, name: 't99', position: 0 }] },
  ]);
  for (const t of tasks) pm.tasks.set(t.id, t);
}

const getTaskCalls = () => pm.calls.filter((c) => c.method === 'getTask').map((c) => c.args[0]);

beforeEach(() => {
  pm = new FakePmClient();
});

describe('pickTask', () => {
  it('returns the task with the lowest position', async () => {
    setup(
      [
        { id: 2, position: 5 },
        { id: 1, position: 1 },
      ],
      [task(1), task(2)],
    );
    expect((await pickTask(pm, lane, new Set(), new Set()))?.id).toBe(1);
  });

  it('skips blocked tasks without reading them', async () => {
    setup(
      [
        { id: 1, position: 1 },
        { id: 2, position: 2 },
      ],
      [task(1), task(2)],
    );
    expect((await pickTask(pm, lane, new Set([1]), new Set()))?.id).toBe(2);
    expect(getTaskCalls()).not.toContain(1);
  });

  it('skips tasks already running on a lane without reading them', async () => {
    setup(
      [
        { id: 1, position: 1 },
        { id: 2, position: 2 },
      ],
      [task(1), task(2)],
    );
    expect((await pickTask(pm, lane, new Set(), new Set([1])))?.id).toBe(2);
    expect(getTaskCalls()).not.toContain(1);
  });

  it('skips a task whose predecessor is unfinished', async () => {
    setup(
      [
        { id: 1, position: 1 },
        { id: 2, position: 2 },
      ],
      [task(1, { predecessorIds: [50] }), task(2), task(50, { isFinished: false })],
    );
    expect((await pickTask(pm, lane, new Set(), new Set()))?.id).toBe(2);
  });

  it('picks a task whose predecessors are all finished', async () => {
    setup(
      [{ id: 1, position: 1 }],
      [task(1, { predecessorIds: [50, 51] }), task(50, { isFinished: true }), task(51, { isFinished: true })],
    );
    expect((await pickTask(pm, lane, new Set(), new Set()))?.id).toBe(1);
  });

  it('treats an unloadable predecessor as unfinished and skips the candidate', async () => {
    setup(
      [
        { id: 1, position: 1 },
        { id: 2, position: 2 },
      ],
      [task(1, { predecessorIds: [404] }), task(2)],
    );
    expect((await pickTask(pm, lane, new Set(), new Set()))?.id).toBe(2);
  });

  it('returns null for an empty list', async () => {
    setup([], []);
    expect(await pickTask(pm, lane, new Set(), new Set())).toBeNull();
  });

  it('returns null when the list is missing', async () => {
    expect(await pickTask(pm, lane, new Set(), new Set())).toBeNull();
  });

  it('does not write to PM', async () => {
    setup([{ id: 1, position: 1 }], [task(1)]);
    await pickTask(pm, lane, new Set(), new Set());
    expect(pm.calls.map((c) => c.method).every((m) => m === 'listTaskLists' || m === 'getTask')).toBe(true);
  });
});
