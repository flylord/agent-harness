import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, useBlocks, useSettings } from '../lib/api';
import { formatDateTime, formatEpochSeconds } from '../lib/format';
import { ErrorText, Loading, button, input, td, th } from '../lib/ui';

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
      <h1 className="text-xl font-semibold">Podešavanja</h1>
      <Loading query={settings} />
      {s && (
        <section className="flex flex-col gap-3 rounded border border-gray-300 bg-white p-4">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.enabled} disabled={save.isPending} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
            Glavni prekidač (harness pokreće runove)
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={limitHours} onChange={(e) => setLimitHours(e.target.checked)} />
              Ograniči na radno vreme
            </label>
            <input className={input} type="time" value={start} onChange={(e) => setStart(e.target.value)} disabled={!limitHours} />
            <span>do</span>
            <input className={input} type="time" value={end} onChange={(e) => setEnd(e.target.value)} disabled={!limitHours} />
            <button className={button} disabled={save.isPending} onClick={() => save.mutate({ workingHours: limitHours ? { start, end } : null })}>
              Sačuvaj radno vreme
            </button>
          </div>
          <p>
            Pauza do:{' '}
            {s.pausedUntil == null ? 'nema pauze' : `${formatEpochSeconds(s.pausedUntil)}${paused ? '' : ' (isteklo)'}`}
          </p>
          <ErrorText error={save.error} />
        </section>
      )}

      <section>
        <h2 className="mb-2 font-semibold">Blokirani taskovi</h2>
        <Loading query={blocks} />
        {blocks.data && blocks.data.length === 0 && <p className="text-gray-600">Nema blokiranih taskova.</p>}
        {blocks.data && blocks.data.length > 0 && (
          <table className="w-full border-collapse bg-white">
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
                <tr key={b.pmTaskId}>
                  <td className={td}>#{b.pmTaskId}</td>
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
        )}
        <ErrorText error={unblock.error} />
      </section>
    </div>
  );
}
