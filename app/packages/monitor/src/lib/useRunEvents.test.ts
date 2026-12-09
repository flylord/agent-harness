// @vitest-environment jsdom
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunEvent } from '@harness/shared';
import { useRunEvents } from './useRunEvents';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((e: MessageEvent<string>) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
  emit(type: string, data: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn(new MessageEvent(type, { data }));
  }
  emitEvent(seq: number): void {
    this.emit('run-event', JSON.stringify(ev(seq)));
  }
}

const ev = (seq: number): RunEvent => ({ runId: 1, seq, ts: '2026-12-09T10:00:00.000Z', kind: 'assistant', text: `e${seq}`, raw: null });

type Result = ReturnType<typeof useRunEvents>;
let root: Root;
let result: Result;

function Probe({ runId }: { runId: number }) {
  result = useRunEvents(runId);
  return null;
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.useFakeTimers();
  root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe, { runId: 1 })));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useRunEvents', () => {
  it('appends events in order', () => {
    const es = FakeEventSource.instances[0]!;
    act(() => {
      es.emitEvent(1);
      es.emitEvent(2);
    });
    expect(result.events.map((e) => e.seq)).toEqual([1, 2]);
  });

  it('does not duplicate events replayed after reconnecting', () => {
    const first = FakeEventSource.instances[0]!;
    act(() => {
      first.emitEvent(1);
      first.emitEvent(2);
      first.readyState = 2;
      first.onerror?.();
    });
    act(() => vi.advanceTimersByTime(1000));
    const second = FakeEventSource.instances[1]!;
    expect(second.url).toContain('after=2');
    act(() => {
      second.emitEvent(2);
      second.emitEvent(3);
      second.emitEvent(1);
    });
    expect(result.events.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it('marks the stream ended and closes on the end event', () => {
    const es = FakeEventSource.instances[0]!;
    act(() => {
      es.emitEvent(1);
      es.emit('end', '{}');
    });
    expect(result.ended).toBe(true);
    expect(es.closed).toBe(true);
  });
});
