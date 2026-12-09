import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RunEvent } from '@harness/shared';
import { api } from '../lib/api';
import { STATUS_LABEL, formatDateTime, formatDuration, runDuration } from '../lib/format';
import { useNow } from '../lib/useNow';
import { useRunEvents } from '../lib/useRunEvents';
import { ErrorText, Loading, dangerButton } from '../lib/ui';

const KIND_COLOR: Record<RunEvent['kind'], string> = {
  system: 'text-gray-500',
  assistant: 'text-gray-900',
  tool_use: 'text-blue-700',
  tool_result: 'text-teal-700',
  result: 'font-semibold text-green-700',
  rate_limit: 'text-orange-600',
  harness: 'text-purple-700',
  stderr: 'text-red-600',
};

export function RunPage() {
  const runId = Number(useParams().id);
  const queryClient = useQueryClient();
  const run = useQuery({ queryKey: ['run', runId], queryFn: () => api.run(runId), refetchInterval: (q) => (q.state.data?.status === 'running' ? 3000 : false) });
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
      <p className="mb-2">
        <Link className="underline" to="/">
          Nazad na runove
        </Link>
      </p>
      <Loading query={run} />
      {r && (
        <>
          <h1 className="text-xl font-semibold">{r.taskName}</h1>
          <dl className="my-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
            <dt className="text-gray-600">Status</dt>
            <dd>{STATUS_LABEL[r.status]}</dd>
            <dt className="text-gray-600">Model i effort</dt>
            <dd>
              {r.model} / {r.effort}
            </dd>
            <dt className="text-gray-600">Start</dt>
            <dd>{formatDateTime(r.startedAt)}</dd>
            <dt className="text-gray-600">Trajanje</dt>
            <dd className="font-mono">{formatDuration(runDuration(r.startedAt, r.finishedAt, now))}</dd>
            <dt className="text-gray-600">Grana</dt>
            <dd className="font-mono">{r.branch}</dd>
            <dt className="text-gray-600">Worktree</dt>
            <dd className="font-mono">{r.worktreePath}</dd>
            {r.error && (
              <>
                <dt className="text-gray-600">Greška</dt>
                <dd className="text-red-700">{r.error}</dd>
              </>
            )}
          </dl>
          {running && (
            <button className={dangerButton} disabled={stop.isPending} onClick={() => stop.mutate()}>
              Stop
            </button>
          )}
          <ErrorText error={stop.error} />
        </>
      )}
      <p className="mt-4 mb-1 text-sm text-gray-600">{ended ? 'Tok završen.' : connected ? 'Povezano, događaji stižu uživo.' : 'Povezivanje...'}</p>
      <div className="max-h-[60vh] overflow-auto rounded border border-gray-300 bg-white p-3 font-mono text-sm">
        {events.length === 0 && <span className="text-gray-500">Nema događaja.</span>}
        {events.map((e) => (
          <div key={e.seq} className={`whitespace-pre-wrap break-words ${KIND_COLOR[e.kind]}`}>
            <span className="mr-2 text-gray-400">{new Date(e.ts).toLocaleTimeString('sr-Latn-RS')}</span>
            <span className="mr-2 uppercase">{e.kind}</span>
            {e.text}
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
