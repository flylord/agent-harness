import type { Lane } from '@harness/shared';
import type { PmClient, PmTask } from '../pm/client.js';

async function predecessorsFinished(pm: PmClient, task: PmTask): Promise<boolean> {
  for (const id of task.predecessorIds) {
    try {
      if (!(await pm.getTask(id)).isFinished) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export async function pickTask(
  pm: PmClient,
  lane: Lane,
  blocked: Set<number>,
  busyTaskIds: Set<number>,
): Promise<PmTask | null> {
  const lists = await pm.listTaskLists(lane.pmProjectId);
  const list = lists.find((l) => l.id === lane.pmTaskListId);
  if (!list) return null;

  const candidates = [...list.tasks].sort((a, b) => a.position - b.position);
  for (const entry of candidates) {
    if (blocked.has(entry.id) || busyTaskIds.has(entry.id)) continue;
    const task = await pm.getTask(entry.id);
    if (await predecessorsFinished(pm, task)) return task;
  }
  return null;
}
