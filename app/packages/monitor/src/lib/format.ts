import type { RunStatus } from '@harness/shared';

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  canceled: 'Canceled',
  lost: 'Lost',
  limited: 'Limited',
  blocked: 'Needs answer',
};

export const formatDateTime = (iso: string): string => new Date(iso).toLocaleString('en-GB');

export const formatEpochSeconds = (seconds: number): string => new Date(seconds * 1000).toLocaleString('en-GB');

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function runDuration(startedAt: string, finishedAt: string | null, now: number): number {
  const end = finishedAt ? new Date(finishedAt).getTime() : now;
  return end - new Date(startedAt).getTime();
}
