import { useEffect, useState } from 'react';
import type { RunEvent } from '@harness/shared';

const RECONNECT_MS = 1000;

export function mergeEvent(events: RunEvent[], incoming: RunEvent): RunEvent[] {
  const last = events[events.length - 1];
  if (!last || incoming.seq > last.seq) return [...events, incoming];
  if (events.some((e) => e.seq === incoming.seq)) return events;
  return [...events, incoming].sort((a, b) => a.seq - b.seq);
}

export function useRunEvents(runId: number): { events: RunEvent[]; ended: boolean; connected: boolean } {
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [ended, setEnded] = useState(false);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    setEvents([]);
    setEnded(false);
    setConnected(false);
    let lastSeq = 0;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = (): void => {
      const url = `/api/runs/${runId}/events${lastSeq > 0 ? `?after=${lastSeq}` : ''}`;
      const es = new EventSource(url);
      source = es;
      es.onopen = () => setConnected(true);
      es.addEventListener('run-event', (msg) => {
        const event = JSON.parse((msg as MessageEvent<string>).data) as RunEvent;
        lastSeq = Math.max(lastSeq, event.seq);
        setEvents((prev) => mergeEvent(prev, event));
      });
      es.addEventListener('end', () => {
        es.close();
        setConnected(false);
        setEnded(true);
      });
      es.onerror = () => {
        setConnected(false);
        if (es.readyState !== 2 || disposed) return;
        es.close();
        timer = setTimeout(connect, RECONNECT_MS);
      };
    };

    connect();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      source?.close();
    };
  }, [runId]);

  return { events, ended, connected };
}
