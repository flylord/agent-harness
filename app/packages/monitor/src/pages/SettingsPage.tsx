import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, useBlocks, useLanes, useRuns, useSettings } from '../lib/api';
import { projectOfBlock } from '../lib/board';
import { formatDateTime, formatEpochSeconds } from '../lib/format';
import { Card, ErrorText, Loading, PageHeader, button, checkbox, input, muted, row, table, tableWrap, td, th } from '../lib/ui';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const settings = useSettings();
  const blocks = useBlocks();
  const lanes = useLanes();
  const runs = useRuns();
  const orphans = (blocks.data ?? []).filter((b) => runs.data && lanes.data && projectOfBlock(b, runs.data, lanes.data) === null);
  const [limitHours, setLimitHours] = useState(false);
  const [start, setStart] = useState('08:00');
  const [end, setEnd] = useState('18:00');

  const hoursKey = JSON.stringify(settings.data?.workingHours ?? null);
  useEffect(() => {
    const w = settings.data?.workingHours;
    setLimitHours(w != null);
    if (w) {
      setStart(w.start);
      setEnd(w.end);
    }
  }, [hoursKey]);

  const save = useMutation({
    mutationFn: api.saveSettings,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings'] }),
  });
  const unblock = useMutation({
    mutationFn: api.unblock,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['blocks'] }),
  });

  const s = settings.data;
  const paused = s?.pausedUntil != null && s.pausedUntil * 1000 > Date.now();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="Settings" description="When the agent is allowed to work." />
      <Loading query={settings} />
      {s && (
        <Card title="Agent">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input className={checkbox} type="checkbox" checked={s.enabled} disabled={save.isPending} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
            Agent on
          </label>
          <p className={`-mt-2 text-xs ${muted}`}>Off: the agent takes no tasks from any project. A task already started is finished.</p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input className={checkbox} type="checkbox" checked={limitHours} onChange={(e) => setLimitHours(e.target.checked)} />
              Limit to working hours
            </label>
            <input className={input} type="time" value={start} onChange={(e) => setStart(e.target.value)} disabled={!limitHours} />
            <span className={`text-sm ${muted}`}>to</span>
            <input className={input} type="time" value={end} onChange={(e) => setEnd(e.target.value)} disabled={!limitHours} />
            <button
              className={button}
              disabled={save.isPending}
              onClick={() =>
                save.mutate({
                  workingHours: limitHours ? { start, end } : null,
                })
              }
            >
              Save working hours
            </button>
          </div>
          <p className={`-mt-2 text-xs ${muted}`}>Outside these hours the agent takes no new tasks; it finishes the one already started.</p>
          <p className="text-sm">
            <span className={muted}>Paused for the Claude account limit until:</span> {s.pausedUntil == null ? 'no pause' : `${formatEpochSeconds(s.pausedUntil)}${paused ? '' : ' (expired)'}`}
          </p>
          <ErrorText error={save.error} />
        </Card>
      )}

      <section className="flex flex-col gap-3">
        {orphans.length > 0 && (
          <>
            <h2 className="text-lg font-semibold">Blocked tasks without a project</h2>
            <p className={`text-sm ${muted}`}>The agent list these tasks were taken from was deleted. Other blocked tasks are on their project page.</p>
          <div className={tableWrap}>
            <table className={table}>
              <thead>
                <tr>
                  <th className={th}>PM task</th>
                  <th className={th}>Reason</th>
                  <th className={th}>Blocked</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {orphans.map((b) => (
                  <tr key={b.pmTaskId} className={row}>
                    <td className={`${td} font-mono`}>#{b.pmTaskId}</td>
                    <td className={td}>{b.reason}</td>
                    <td className={td}>{formatDateTime(b.createdAt)}</td>
                    <td className={td}>
                      <button className={button} disabled={unblock.isPending} onClick={() => unblock.mutate(b.pmTaskId)}>
                        Unblock
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        <ErrorText error={unblock.error} />
      </section>
    </div>
  );
}
