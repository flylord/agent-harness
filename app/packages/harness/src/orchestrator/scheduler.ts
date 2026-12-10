import type { Lane } from '@harness/shared';
import type { Store } from '../db/store.js';
import { runLaneOnce, type Deps } from './runLane.js';
import { runScheduleOnce } from './runSchedule.js';
import { cronDue } from '../scheduler/cronDue.js';

const DEFAULT_INTERVAL_MS = 120_000;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const minutes = (hhmm: string): number => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function isActive(store: Store, now: Date): boolean {
  const pausedUntil = store.getSetting<number | null>('pausedUntil', null);
  if (pausedUntil !== null && now.getTime() / 1000 < pausedUntil) return false;
  const hours = store.getSetting<{ start: string; end: string } | null>('workingHours', null);
  if (!hours) return true;
  const start = minutes(hours.start);
  const end = minutes(hours.end);
  if (start === end) return true;
  const current = now.getHours() * 60 + now.getMinutes();
  return start < end ? current >= start && current < end : current >= start || current < end;
}

export async function recoverLostRuns(deps: Deps): Promise<number> {
  const { store, pm } = deps;
  const runs = store.runningRuns();
  const lanes = store.listLanes();
  for (const run of runs) {
    store.finishRun(run.id, 'lost', 'service restarted', null);
    const pmTaskId = run.pmTaskId;
    if (pmTaskId === null) continue;
    store.block(pmTaskId, run.id, 'service restarted');
    const lane = lanes.find((l) => l.id === run.laneId);
    if (!lane) continue;
    try {
      const target = store.getProject(lane.pmProjectId)?.blockedListId ?? lane.pmTaskListId;
      if (target !== null) {
        await pm.moveTask(pmTaskId, target);
      }
      await pm.addComment(
        pmTaskId,
        `Run #${run.id} was stopped because the service restarted. The task is blocked until it is released in the monitor.`,
      );
    } catch (err) {
      console.error(`recovery of run ${run.id} failed: ${message(err)}`);
    }
  }
  return runs.length;
}

export class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private readonly inFlight = new Map<number, Promise<void>>();

  constructor(
    private readonly deps: Deps,
    private readonly intervalMs = DEFAULT_INTERVAL_MS,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch((err) => console.error(`tick failed: ${message(err)}`));
    }, this.intervalMs);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await Promise.all([...this.inFlight.values()]);
  }

  async tick(): Promise<void> {
    const { store } = this.deps;
    if (this.stopped) return;
    const now = this.deps.now();
    if (!isActive(store, now)) return;
    const enabledProjects = new Set(store.listProjects().filter((p) => p.enabled).map((p) => p.pmProjectId));
    const lanes = store.listLanes();
    const projectsInFlight = new Set([...this.inFlight.keys()].map((id) => lanes.find((l) => l.id === id)?.pmProjectId));
    const ordered = [...lanes.filter((l) => l.source === 'cron'), ...lanes.filter((l) => l.source !== 'cron')];
    for (const lane of ordered) {
      if (!lane.enabled || !enabledProjects.has(lane.pmProjectId)) {
        continue;
      }
      let firedAt: Date | null = null;
      if (lane.source === 'cron') {
        firedAt = this.dueSlot(lane, now);
        if (firedAt === null) {
          continue;
        }
      }
      if (this.inFlight.has(lane.id) || store.runningRunForLane(lane.id) || projectsInFlight.has(lane.pmProjectId) || store.runningRunForProject(lane.pmProjectId)) {
        if (firedAt !== null) {
          console.log(`lane ${lane.id}: scheduled run skipped, the project has an active run`);
        }
        continue;
      }
      projectsInFlight.add(lane.pmProjectId);
      this.launch(lane, firedAt ?? now);
    }
  }

  runNow(laneId: number): 'started' | 'busy' | 'missing' {
    const { store } = this.deps;
    const lanes = store.listLanes();
    const lane = lanes.find((l) => l.id === laneId);
    if (!lane) return 'missing';
    const projectBusy = [...this.inFlight.keys()].some((id) => lanes.find((l) => l.id === id)?.pmProjectId === lane.pmProjectId);
    if (this.stopped || this.inFlight.has(lane.id) || projectBusy || store.runningRunForProject(lane.pmProjectId)) {
      return 'busy';
    }
    this.launch(lane, this.deps.now());
    return 'started';
  }

  private dueSlot(lane: Lane, now: Date): Date | null {
    const { store } = this.deps;
    if (lane.cron === null) return null;
    let slot: Date | null;
    try {
      slot = cronDue(lane.cron, now, store.lastCronFire(lane.id), 2 * this.intervalMs);
    } catch (err) {
      console.error(`lane ${lane.id}: invalid cron expression "${lane.cron}": ${message(err)}`);
      return null;
    }
    if (slot !== null) {
      store.setLastCronFire(lane.id, slot.toISOString());
    }
    return slot;
  }

  private launch(lane: Lane, firedAt: Date): void {
    const busy = new Set(this.deps.store.runningRuns().flatMap((r) => (r.pmTaskId === null ? [] : [r.pmTaskId])));
    const work = lane.source === 'cron' ? runScheduleOnce(this.deps, lane, firedAt) : runLaneOnce(this.deps, lane, busy);
    const promise = work
      .then(() => undefined)
      .catch((err) => console.error(`lane ${lane.id} failed: ${message(err)}`))
      .finally(() => this.inFlight.delete(lane.id));
    this.inFlight.set(lane.id, promise);
  }
}
