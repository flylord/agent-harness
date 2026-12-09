import type { Lane, Project, Run, RunEvent } from '@harness/shared';

export interface ProjectRuns {
  pmProjectId: number;
  name: string;
  runs: Run[];
}

export function groupActiveRuns(runs: Run[], lanes: Lane[], projects: Project[]): ProjectRuns[] {
  const laneProject = new Map(lanes.map((l) => [l.id, l.pmProjectId]));
  const names = new Map(projects.map((p) => [p.pmProjectId, p.name]));
  const groups = new Map<number, ProjectRuns>();
  const active = runs.filter((r) => r.status === 'running').sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const run of active) {
    const pmProjectId = laneProject.get(run.laneId) ?? -1;
    let group = groups.get(pmProjectId);
    if (group === undefined) {
      group = { pmProjectId, name: names.get(pmProjectId) ?? (pmProjectId === -1 ? 'Deleted list' : `#${pmProjectId}`), runs: [] };
      groups.set(pmProjectId, group);
    }
    group.runs.push(run);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function tailEvents(events: RunEvent[], count: number): RunEvent[] {
  return events.filter((e) => e.text.trim() !== '').slice(-count);
}

export function oneLine(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3)}...`;
}
