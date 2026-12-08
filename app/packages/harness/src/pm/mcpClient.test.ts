import { describe, expect, it } from 'vitest';
import { createMcpCaller, createPmClientFromCaller } from './mcpClient.js';

const task390 = {
  id: 390,
  taskListId: 103,
  taskList: { id: 103, name: 'Completed', color: 'green' },
  project: { id: 23, name: 'Kasa za apoteku' },
  name: 'Odluke 34 do 42',
  description: 'Plan: x',
  predecessorIds: [],
  isFinished: true,
};

function recorder(result: unknown) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const call = async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    return result;
  };
  return { calls, call };
}

describe('pm client', () => {
  it('maps get_task JSON to PmTask', async () => {
    const { calls, call } = recorder(task390);
    const task = await createPmClientFromCaller(call).getTask(390);
    expect(calls).toEqual([{ name: 'get_task', args: { id: 390 } }]);
    expect(task).toEqual({
      id: 390,
      name: 'Odluke 34 do 42',
      description: 'Plan: x',
      taskListId: 103,
      projectId: 23,
      predecessorIds: [],
      isFinished: true,
    });
  });

  it('moveTask sends id as list and taskId', async () => {
    const { calls, call } = recorder({});
    await createPmClientFromCaller(call).moveTask(5, 9);
    expect(calls).toEqual([{ name: 'move_task', args: { id: 9, taskId: 5 } }]);
  });

  it('addComment truncates to 5000 chars', async () => {
    const { calls, call } = recorder({});
    await createPmClientFromCaller(call).addComment(5, 'a'.repeat(6000));
    expect(calls[0]?.name).toBe('add_comment');
    expect((calls[0]?.args.content as string).length).toBe(5000);
    expect(calls[0]?.args.taskId).toBe(5);
  });

  it('listTaskLists maps lists and tasks', async () => {
    const { calls, call } = recorder([
      { id: 100, name: 'To Do', finishedTask: false, color: 'gray', tasks: [{ id: 397, name: 'Open', position: 0, extra: 1 }] },
    ]);
    const lists = await createPmClientFromCaller(call).listTaskLists(23);
    expect(calls[0]).toEqual({ name: 'list_task_lists', args: { projectId: 23 } });
    expect(lists).toEqual([{ id: 100, name: 'To Do', finishedTask: false, tasks: [{ id: 397, name: 'Open', position: 0 }] }]);
  });

  it('listProjects keeps id and name', async () => {
    const { call } = recorder([{ id: 1, name: 'Project Manager', other: true }]);
    expect(await createPmClientFromCaller(call).listProjects()).toEqual([{ id: 1, name: 'Project Manager' }]);
  });

  it('listComments maps defensively and sorts ascending', async () => {
    const { calls, call } = recorder([
      { author: { displayName: 'b' }, body: 'second', createdAt: '2026-01-02' },
      { createdBy: { displayName: 'c' }, content: 'first', createdAt: '2026-01-01' },
      { content: 'x' },
    ]);
    const comments = await createPmClientFromCaller(call).listComments(390);
    expect(calls[0]).toEqual({ name: 'list_comments', args: { taskId: 390 } });
    expect(comments).toEqual([
      { author: 'nepoznat', content: 'x', createdAt: '' },
      { author: 'c', content: 'first', createdAt: '2026-01-01' },
      { author: 'b', content: 'second', createdAt: '2026-01-02' },
    ]);
  });
});

describe('createMcpCaller', () => {
  it('parses JSON text content', async () => {
    const call = createMcpCaller(async () => ({ content: [{ type: 'text', text: '{"id":1}' }] }));
    expect(await call('get_task', { id: 1 })).toEqual({ id: 1 });
  });

  it('turns isError into an Error with the tool text', async () => {
    const call = createMcpCaller(async () => ({ isError: true, content: [{ type: 'text', text: 'Task not found' }] }));
    await expect(call('get_task', { id: 1 })).rejects.toThrow('Task not found');
  });

  it('returns plain text when it is not JSON', async () => {
    const call = createMcpCaller(async () => ({ content: [{ type: 'text', text: 'Moved.' }] }));
    expect(await call('move_task', {})).toBe('Moved.');
  });
});
