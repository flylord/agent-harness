import { Link } from 'react-router-dom';
import type { Run } from '@harness/shared';
import { useLanes, useProjects, useRuns } from '../lib/api';
import { formatDateTime, formatDuration, runDuration } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Empty, Loading, PageHeader, StatusBadge, link, muted, row, table, tableWrap, td, th } from '../lib/ui';

const PM_TASK_URL = import.meta.env.VITE_PM_TASK_URL as string | undefined;

const ordered = (runs: Run[]): Run[] =>
  [...runs].sort((a, b) => {
    const ar = a.status === 'running' ? 0 : 1;
    const br = b.status === 'running' ? 0 : 1;
    return ar - br || b.startedAt.localeCompare(a.startedAt);
  });

export function RunsPage() {
  const runs = useRuns();
  const lanes = useLanes();
  const projects = useProjects();
  const projectName = new Map((projects.data ?? []).map((p) => [p.pmProjectId, p.name]));
  const laneProject = new Map((lanes.data ?? []).map((l) => [l.id, projectName.get(l.pmProjectId) ?? `#${l.pmProjectId}`]));
  const anyRunning = (runs.data ?? []).some((r) => r.status === 'running');
  const now = useNow(anyRunning);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Run history" description="Every attempt by the agent to do a task. Click a row to open its log." />
      <Loading query={runs} />
      {runs.data && runs.data.length === 0 && <Empty>The agent has not worked on any task yet.</Empty>}
      {runs.data && runs.data.length > 0 && (
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr>
                <th className={th}>Task</th>
                <th className={th}>Project</th>
                <th className={th}>Step</th>
                <th className={th}>Model and effort</th>
                <th className={th}>Start</th>
                <th className={th}>Duration</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {ordered(runs.data).map((r) => (
                <tr key={r.id} className={`${row} ${r.status === 'running' ? 'bg-blue-50/60 dark:bg-blue-500/5' : ''}`}>
                  <td className={td}>
                    <Link className={link} to={`/runs/${r.id}`}>
                      {r.taskName}
                    </Link>
                    {PM_TASK_URL && r.pmTaskId !== null && (
                      <a className={`ml-2 text-xs hover:underline ${muted}`} href={PM_TASK_URL.replace('{id}', String(r.pmTaskId))} target="_blank" rel="noreferrer">
                        PM #{r.pmTaskId}
                      </a>
                    )}
                    {!PM_TASK_URL && r.pmTaskId !== null && <span className={`ml-2 text-xs ${muted}`}>PM #{r.pmTaskId}</span>}
                  </td>
                  <td className={td}>{laneProject.get(r.laneId) ?? 'deleted list'}</td>
                  <td className={`${td} ${muted}`}>{r.stepName ?? r.phase}</td>
                  <td className={`${td} ${muted}`}>
                    {r.model} / {r.effort}
                  </td>
                  <td className={td}>{formatDateTime(r.startedAt)}</td>
                  <td className={`${td} font-mono`}>{formatDuration(runDuration(r.startedAt, r.finishedAt, now))}</td>
                  <td className={td}>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
