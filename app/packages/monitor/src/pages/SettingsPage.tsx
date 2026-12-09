import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, useBlocks, useSettings } from '../lib/api';
import { formatDateTime, formatEpochSeconds } from '../lib/format';
import { Card, Empty, ErrorText, Loading, PageHeader, button, checkbox, input, muted, row, table, tableWrap, td, th } from '../lib/ui';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const settings = useSettings();
  const blocks = useBlocks();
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
      <PageHeader title="Podešavanja" description="Rad harness servisa i blokirani taskovi." />
      <Loading query={settings} />
      {s && (
        <Card title="Rad servisa">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input className={checkbox} type="checkbox" checked={s.enabled} disabled={save.isPending} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
            Glavni prekidač (harness pokreće runove)
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input className={checkbox} type="checkbox" checked={limitHours} onChange={(e) => setLimitHours(e.target.checked)} />
              Ograniči na radno vreme
            </label>
            <input className={input} type="time" value={start} onChange={(e) => setStart(e.target.value)} disabled={!limitHours} />
            <span className={`text-sm ${muted}`}>do</span>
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
              Sačuvaj radno vreme
            </button>
          </div>
          <p className="text-sm">
            <span className={muted}>Pauza do:</span> {s.pausedUntil == null ? 'nema pauze' : `${formatEpochSeconds(s.pausedUntil)}${paused ? '' : ' (isteklo)'}`}
          </p>
          <ErrorText error={save.error} />
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Blokirani taskovi</h2>
        <Loading query={blocks} />
        {blocks.data && blocks.data.length === 0 && <Empty>Nema blokiranih taskova.</Empty>}
        {blocks.data && blocks.data.length > 0 && (
          <div className={tableWrap}>
            <table className={table}>
              <thead>
                <tr>
                  <th className={th}>PM task</th>
                  <th className={th}>Razlog</th>
                  <th className={th}>Blokiran</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {blocks.data.map((b) => (
                  <tr key={b.pmTaskId} className={row}>
                    <td className={`${td} font-mono`}>#{b.pmTaskId}</td>
                    <td className={td}>{b.reason}</td>
                    <td className={td}>{formatDateTime(b.createdAt)}</td>
                    <td className={td}>
                      <button className={button} disabled={unblock.isPending} onClick={() => unblock.mutate(b.pmTaskId)}>
                        Pusti
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ErrorText error={unblock.error} />
      </section>
    </div>
  );
}
