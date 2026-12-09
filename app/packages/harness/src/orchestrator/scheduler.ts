import type { Lane } from '@harness/shared';
import type { Store } from '../db/store.js';
import { runLaneOnce, type Deps } from './runLane.js';

const DEFAULT_INTERVAL_MS = 120_000;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const minutes = (hhmm: string): number => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function isActive(store: Store, now: Date): boolean {
  if (!store.getSetting<boolean>('enabled', false)) return false;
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
    store.finishRun(run.id, 'lost', 'harness restartovan', null);
    store.block(run.pmTaskId, run.id, 'harness restartovan');
    const lane = lanes.find((l) => l.id === run.laneId);
    if (!lane) continue;
    try {
      await pm.moveTask(run.pmTaskId, lane.pmTaskListId);
      await pm.addComment(
        run.pmTaskId,
        `Run #${run.id} je prekinut jer je harness restartovan. Task je vraćen u listu linije i blokiran dok se ne pusti iz GUI.`,
      );
    } catch (err) {
      console.error(`oporavak runa ${run.id} nije uspeo: ${message(err)}`);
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
      this.tick().catch((err) => console.error(`tick nije uspeo: ${message(err)}`));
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
    if (!isActive(store, this.deps.now())) return;
    for (const lane of store.listLanes()) {
      if (!lane.enabled || this.inFlight.has(lane.id) || store.runningRunForLane(lane.id)) continue;
      this.launch(lane);
    }
  }

  private launch(lane: Lane): void {
    const busy = new Set(this.deps.store.runningRuns().map((r) => r.pmTaskId));
    const promise = runLaneOnce(this.deps, lane, busy)
      .then(() => undefined)
      .catch((err) => console.error(`linija ${lane.id} nije uspela: ${message(err)}`))
      .finally(() => this.inFlight.delete(lane.id));
    this.inFlight.set(lane.id, promise);
  }
}
