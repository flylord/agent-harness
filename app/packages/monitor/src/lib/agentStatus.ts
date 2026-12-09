import type { Lane, Project, Run } from '@harness/shared';
import type { Settings } from './api';

export type AgentStatus =
  | { kind: 'disabled' }
  | { kind: 'noLanes' }
  | { kind: 'paused'; until: Date }
  | { kind: 'offHours'; start: string; end: string; resumesAt: string }
  | { kind: 'working'; runs: Run[] }
  | { kind: 'ready' };

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function inWorkingHours(hours: { start: string; end: string } | null, now: Date): boolean {
  if (!hours) {
    return true;
  }
  const start = minutes(hours.start);
  const end = minutes(hours.end);
  if (start === end) {
    return true;
  }
  const current = now.getHours() * 60 + now.getMinutes();
  return start < end ? current >= start && current < end : current >= start || current < end;
}

export function agentStatus(settings: Settings, projects: Project[], lanes: Lane[], runs: Run[], now: Date): AgentStatus {
  const on = new Set(projects.filter((p) => p.enabled).map((p) => p.pmProjectId));
  if (on.size === 0) {
    return { kind: 'disabled' };
  }
  if (!lanes.some((l) => l.enabled && on.has(l.pmProjectId))) {
    return { kind: 'noLanes' };
  }
  if (settings.pausedUntil !== null && settings.pausedUntil * 1000 > now.getTime()) {
    return { kind: 'paused', until: new Date(settings.pausedUntil * 1000) };
  }
  const hours = settings.workingHours;
  if (hours && !inWorkingHours(hours, now)) {
    return { kind: 'offHours', start: hours.start, end: hours.end, resumesAt: hours.start };
  }
  const running = runs.filter((r) => r.status === 'running');
  if (running.length > 0) {
    return { kind: 'working', runs: running };
  }
  return { kind: 'ready' };
}
