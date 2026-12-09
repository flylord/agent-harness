import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RunEvent } from '@harness/shared';
import { api } from '../lib/api';
import { formatDateTime, formatDuration, runDuration } from '../lib/format';
import { useNow } from '../lib/useNow';
import { useRunEvents } from '../lib/useRunEvents';
import { Card, ErrorText, Loading, StatusBadge, dangerButton, link, muted } from '../lib/ui';

const KIND_COLOR: Record<RunEvent['kind'], string> = {
  system: 'text-gray-500 dark:text-gray-400',
  assistant: 'text-gray-900 dark:text-gray-100',
  tool_use: 'text-blue-700 dark:text-blue-400',
  tool_result: 'text-teal-700 dark:text-teal-400',
  result: 'font-semibold text-green-700 dark:text-green-400',
  rate_limit: 'text-orange-600 dark:text-orange-400',
  harness: 'text-purple-700 dark:text-purple-400',
  stderr: 'text-red-600 dark:text-red-400',
};

export function RunPage() {
  const runId = Number(useParams().id);
  const queryClient = useQueryClient();
  const run = useQuery({
    queryKey: ['run', runId],
    queryFn: () => api.run(runId),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 3000 : false),
  });
  const { events, ended, connected } = useRunEvents(runId);
  const running = run.data?.status === 'running';
  const now = useNow(running);
  const stop = useMutation({
    mutationFn: () => api.stopRun(runId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['run', runId] });
      void queryClient.invalidateQueries({ queryKey: ['runs'] });
    },
  });
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ended) {
      void queryClient.invalidateQueries({ queryKey: ['run', runId] });
      void queryClient.invalidateQueries({ queryKey: ['runs'] });
    }
  }, [ended, queryClient, runId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [events.length]);

  const r = run.data;
  return (
    <div>
      <p className="mb-4 text-sm">
        <Link className={link} to="/runs">
          ← Back to run history
        </Link>
      </p>
      <Loading query={run} />
      {r && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-white">{r.taskName}</h1>
            {running && (
              <button className={dangerButton} disabled={stop.isPending} onClick={() => stop.mutate()}>
                Stop
              </button>
            )}
          </div>
          <Card>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className={muted}>Phase</dt>
              <dd>{r.phase}</dd>
              <dt className={muted}>Status</dt>
              <dd>
                <StatusBadge status={r.status} />
              </dd>
              <dt className={muted}>Model and effort</dt>
              <dd>
                {r.model} / {r.effort}
              </dd>
              <dt className={muted}>Start</dt>
              <dd>{formatDateTime(r.startedAt)}</dd>
              <dt className={muted}>Duration</dt>
              <dd className="font-mono">{formatDuration(runDuration(r.startedAt, r.finishedAt, now))}</dd>
              <dt className={muted}>Branch</dt>
              <dd className="font-mono">{r.branch}</dd>
              <dt className={muted}>Directory</dt>
              <dd className="font-mono">{r.worktreePath}</dd>
              {r.error && (
                <>
                  <dt className={muted}>Error</dt>
                  <dd className="text-red-700 dark:text-red-400">{r.error}</dd>
                </>
              )}
            </dl>
            <ErrorText error={stop.error} />
          </Card>
        </>
      )}
      <p className={`mt-6 mb-2 flex items-center gap-2 text-sm ${muted}`}>
        <span className={`size-2 rounded-full ${ended ? 'bg-gray-400' : connected ? 'animate-pulse bg-green-500' : 'bg-amber-500'}`} />
        {ended ? 'Stream ended.' : connected ? 'Connected, events arrive live.' : 'Connecting...'}
      </p>
      <div className="max-h-[60vh] overflow-auto rounded-xl border border-gray-200 bg-white p-4 font-mono text-xs leading-relaxed shadow-sm dark:border-gray-800 dark:bg-gray-900">
        {events.length === 0 && <span className={muted}>No events.</span>}
        {events.map((e) => (
          <div key={e.seq} className={`whitespace-pre-wrap break-words ${KIND_COLOR[e.kind]}`}>
            <span className="mr-2 text-gray-400 dark:text-gray-500">{new Date(e.ts).toLocaleTimeString('en-GB')}</span>
            <span className="mr-2 uppercase">{e.kind}</span>
            {e.text}
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
