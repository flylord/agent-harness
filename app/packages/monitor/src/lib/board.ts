import type { Lane, Project, Run } from '@harness/shared';
import type { Block, PmTaskList } from './api';

export interface BoardTask {
  id: number;
  name: string;
  listId: number;
  listName: string;
  next: boolean;
  run?: Run;
  block?: Block;
}

export interface Board {
  waiting: BoardTask[];
  working: BoardTask[];
  review: BoardTask[];
  blocked: BoardTask[];
}

export function projectOfBlock(block: Block, runs: Run[], lanes: Lane[]): number | null {
  const run = runs.find((r) => r.id === block.runId);
  const lane = run && lanes.find((l) => l.id === run.laneId);
  return lane ? lane.pmProjectId : null;
}

const latestRun = (runs: Run[], taskId: number): Run | undefined =>
  runs.filter((r) => r.pmTaskId === taskId).reduce<Run | undefined>((a, r) => (!a || r.id > a.id ? r : a), undefined);

export function classifyBoard(project: Project, lists: PmTaskList[], lanes: Lane[], runs: Run[], blocks: Block[]): Board {
  const projectLanes = lanes.filter((l) => l.pmProjectId === project.pmProjectId);
  const laneIds = new Set(projectLanes.map((l) => l.id));
  const agentListIds = new Set(projectLanes.map((l) => l.pmTaskListId));
  const projectRuns = runs.filter((r) => laneIds.has(r.laneId));
  const locate = new Map<number, { task: PmTaskList['tasks'][number]; list: PmTaskList }>();
  for (const list of lists) for (const task of list.tasks) locate.set(task.id, { task, list });

  const board: Board = { waiting: [], working: [], review: [], blocked: [] };
  const placed = new Set<number>();
  const make = (id: number, fallbackName: string, extra: Partial<BoardTask>): BoardTask => {
    const found = locate.get(id);
    return { id, name: found?.task.name ?? fallbackName, listId: found?.list.id ?? 0, listName: found?.list.name ?? '', next: false, ...extra };
  };

  const running = projectRuns.filter((r) => r.status === 'running');
  const taskListOf = (listId: number | null | undefined): PmTaskList['tasks'] =>
    [...(lists.find((l) => l.id === listId)?.tasks ?? [])].sort((a, b) => a.position - b.position);

  for (const task of taskListOf(project.inProgressListId)) {
    placed.add(task.id);
    board.working.push(make(task.id, task.name, { run: running.find((r) => r.pmTaskId === task.id) }));
  }
  for (const run of running) {
    if (run.pmTaskId === null || placed.has(run.pmTaskId)) {
      continue;
    }
    placed.add(run.pmTaskId);
    board.working.push(make(run.pmTaskId, run.taskName, { run }));
  }
  const projectBlocks = blocks.filter((b) => projectOfBlock(b, runs, lanes) === project.pmProjectId);
  for (const task of taskListOf(project.blockedListId)) {
    placed.add(task.id);
    const block = projectBlocks.find((b) => b.pmTaskId === task.id);
    board.blocked.push(make(task.id, task.name, { block, run: block ? runs.find((r) => r.id === block.runId) : undefined }));
  }
  for (const block of projectBlocks) {
    if (placed.has(block.pmTaskId)) {
      continue;
    }
    placed.add(block.pmTaskId);
    const run = runs.find((r) => r.id === block.runId);
    board.blocked.push(make(block.pmTaskId, run?.taskName ?? `#${block.pmTaskId}`, { block, run }));
  }
  const reviewList = lists.find((l) => l.id === project.inReviewListId);
  for (const task of [...(reviewList?.tasks ?? [])].sort((a, b) => a.position - b.position)) {
    if (placed.has(task.id)) {
      continue;
    }
    placed.add(task.id);
    board.review.push(make(task.id, task.name, { run: latestRun(projectRuns, task.id) }));
  }
  for (const list of lists.filter((l) => agentListIds.has(l.id))) {
    let first = true;
    for (const task of [...list.tasks].sort((a, b) => a.position - b.position)) {
      if (placed.has(task.id)) {
        continue;
      }
      placed.add(task.id);
      board.waiting.push(make(task.id, task.name, { next: first }));
      first = false;
    }
  }
  return board;
}

export function boardCounts(board: Board): { waiting: number; working: number; review: number; blocked: number } {
  return { waiting: board.waiting.length, working: board.working.length, review: board.review.length, blocked: board.blocked.length };
}
