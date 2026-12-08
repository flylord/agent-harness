import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OutcomeTracker, parseLine } from './parseClaude.js';

const fixture = readFileSync(new URL('../../test/fixtures/claude-ok.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter(Boolean);

function track(lines: string[]): OutcomeTracker {
  const t = new OutcomeTracker();
  for (const l of lines) {
    const p = parseLine(l);
    if (p) t.push(p.raw);
  }
  return t;
}

const rateLimit = (status: string) =>
  JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status, resetsAt: 1796786400, rateLimitType: 'five_hour' } });
const result = (extra: object) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'OK', total_cost_usd: 0.5, session_id: 's1', ...extra });

describe('parseLine', () => {
  it('maps the fixture to event kinds', () => {
    const events = fixture.map((l) => parseLine(l));
    expect(events.map((e) => e?.kind)).toEqual(['system', 'assistant', 'rate_limit', 'result']);
    expect(events[1]?.text).toBe('OK');
    expect(events[3]?.text).toBe('OK');
  });

  it('returns null for invalid JSON, blanks and non objects', () => {
    expect(parseLine('{not json')).toBeNull();
    expect(parseLine('')).toBeNull();
    expect(parseLine('42')).toBeNull();
    expect(parseLine('null')).toBeNull();
  });

  it('returns null for unknown event types', () => {
    expect(parseLine('{"type":"stream_event"}')).toBeNull();
  });

  it('maps tool_use with name, truncated input and sibling text', () => {
    const long = 'x'.repeat(500);
    const line = JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'text', text: 'running' }, { type: 'tool_use', name: 'Bash', input: { command: long } }] },
    });
    const e = parseLine(line)!;
    expect(e.kind).toBe('tool_use');
    expect(e.text.startsWith('running\nBash ')).toBe(true);
    expect(e.text.length).toBeLessThan('running\nBash '.length + 301);
    expect(e.text).not.toContain('x'.repeat(301));
  });

  it('maps tool_result inside a user message', () => {
    const line = JSON.stringify({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'done', is_error: false }] },
    });
    expect(parseLine(line)).toMatchObject({ kind: 'tool_result', text: 'done' });
  });

  it('joins array tool_result content', () => {
    const line = JSON.stringify({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 't', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] },
    });
    expect(parseLine(line)?.text).toBe('ab');
  });

  it('uses errors for error results', () => {
    const line = JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom', 'bang'] });
    expect(parseLine(line)).toMatchObject({ kind: 'result', text: 'boom\nbang' });
  });
});

describe('OutcomeTracker', () => {
  it('succeeds on the fixture', () => {
    expect(track(fixture).finish(0, false, false)).toEqual({
      status: 'succeeded',
      error: null,
      costUsd: 0.2799434,
      resetsAt: null,
      sessionId: '6d27c254-542d-4ae4-b2cf-22c405eeba73',
    });
  });

  it('fails when result is_error with exit 0', () => {
    const o = track([result({ is_error: true, subtype: 'error_max_turns', result: undefined, errors: ['too many turns'] })]).finish(0, false, false);
    expect(o.status).toBe('failed');
    expect(o.error).toBe('too many turns');
  });

  it('fails on exit 1 without result', () => {
    const o = track([]).finish(1, false, false);
    expect(o).toMatchObject({ status: 'failed', error: 'exit code 1', costUsd: null });
  });

  it('fails on exit 0 without result', () => {
    expect(track([]).finish(0, false, false).status).toBe('failed');
  });

  it('is limited with resetsAt on a rejected rate limit', () => {
    const o = track([rateLimit('rejected'), result({ is_error: true })]).finish(1, false, false);
    expect(o).toMatchObject({ status: 'limited', resetsAt: 1796786400 });
  });

  it('ignores an allowed rate limit', () => {
    const o = track([rateLimit('allowed'), rateLimit('allowed_warning'), result({})]).finish(0, false, false);
    expect(o).toMatchObject({ status: 'succeeded', resetsAt: null });
  });

  it('still succeeds when a system line follows result', () => {
    const o = track([result({}), '{"type":"system","subtype":"x"}']).finish(0, false, false);
    expect(o.status).toBe('succeeded');
  });

  it('reports timeout', () => {
    expect(track([]).finish(null, true, false)).toMatchObject({ status: 'failed', error: 'timeout 45 min' });
  });

  it('lets canceled override everything', () => {
    const t = track([rateLimit('rejected'), result({})]);
    expect(t.finish(0, true, true)).toMatchObject({ status: 'canceled', error: 'canceled' });
  });
});
