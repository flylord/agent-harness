import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import type { Run } from '@harness/shared';
import { AgentStatusBanner } from '../components/AgentStatusBanner';
import { groupActiveRuns, oneLine, tailEvents } from '../lib/activeRuns';
import { useLanes, useProjects, useRuns } from '../lib/api';
import { KIND_COLOR } from '../lib/eventColors';
import { formatDuration, runDuration } from '../lib/format';
import { useNow } from '../lib/useNow';
import { useRunEvents } from '../lib/useRunEvents';
import { Empty, Loading, PageHeader, muted } from '../lib/ui';

const LOG_LINES = 5;

function ActiveRunCard({ run, now }: { run: Run; now: number }): ReactElement {
  const { events, connected } = useRunEvents(run.id);
  const tail = tailEvents(events, LOG_LINES);
  return (
    <Link
      to={`/runs/${run.id}`}
      className="block rounded-xl border border-gray-200 bg-white shadow-sm transition hover:border-indigo-300 hover:shadow dark:border-gray-800 dark:bg-gray-900 dark:hover:border-indigo-500/50"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-200 px-5 py-3 dark:border-gray-800">
        <span className={`size-2 rounded-full ${connected ? 'animate-pulse bg-green-500' : 'bg-amber-500'}`} />
        <span className="font-semibold text-gray-900 dark:text-white">{run.taskName}</span>
        {run.pmTaskId !== null && <span className={`text-xs ${muted}`}>PM #{run.pmTaskId}</span>}
        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">{run.stepName ?? run.phase}</span>
        <span className={`ml-auto text-xs ${muted}`}>
          {run.model} / {run.effort} · <span className="font-mono">{formatDuration(runDuration(run.startedAt, null, now))}</span>
        </span>
      </div>
      <div className="px-5 py-3 font-mono text-xs leading-relaxed">
        {tail.length === 0 && <span className={muted}>Waiting for events...</span>}
        {tail.map((e) => (
          <div key={e.seq} className={`truncate ${KIND_COLOR[e.kind]}`}>
            <span className="mr-2 text-gray-400 dark:text-gray-500">{new Date(e.ts).toLocaleTimeString('en-GB')}</span>
            <span className="mr-2 uppercase">{e.kind}</span>
            {oneLine(e.text)}
          </div>
        ))}
      </div>
    </Link>
  );
}

export function DashboardPage(): ReactElement {
  const runs = useRuns();
  const lanes = useLanes();
  const projects = useProjects();
  const groups = groupActiveRuns(runs.data ?? [], lanes.data ?? [], projects.data ?? []);
  const now = useNow(groups.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Dashboard" description="Runs the agent is working on right now, by project. Click a run to open its full log." />
      <AgentStatusBanner />
      <Loading query={runs} />
      {runs.data && groups.length === 0 && <Empty>No agent is working right now.</Empty>}
      {groups.map((g) => (
        <section key={g.pmProjectId} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">
            {g.pmProjectId === -1 ? g.name : <Link to={`/projects/${g.pmProjectId}`} className="hover:underline">{g.name}</Link>}
          </h2>
          {g.runs.map((r) => (
            <ActiveRunCard key={r.id} run={r} now={now} />
          ))}
        </section>
      ))}
    </div>
  );
}
