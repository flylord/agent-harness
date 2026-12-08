import type { RunEvent } from '@harness/shared';

export interface ParsedEvent {
  kind: RunEvent['kind'];
  text: string;
  raw: unknown;
}

export interface Outcome {
  status: 'succeeded' | 'failed' | 'limited' | 'canceled';
  error: string | null;
  costUsd: number | null;
  resetsAt: number | null;
  sessionId: string | null;
}

type Obj = Record<string, unknown>;

const INPUT_LIMIT = 300;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function blocks(raw: Obj): Obj[] {
  const message = raw.message;
  if (!isObj(message) || !Array.isArray(message.content)) return [];
  return message.content.filter(isObj);
}

function stringify(v: unknown): string {
  return (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, INPUT_LIMIT);
}

function resultContentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(isObj).map((b) => (typeof b.text === 'string' ? b.text : '')).join('');
}

function parseAssistant(raw: Obj): ParsedEvent {
  const parts: string[] = [];
  let hasToolUse = false;
  for (const b of blocks(raw)) {
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
    else if (b.type === 'tool_use') {
      hasToolUse = true;
      parts.push(`${String(b.name)} ${stringify(b.input)}`);
    }
  }
  return { kind: hasToolUse ? 'tool_use' : 'assistant', text: parts.join('\n'), raw };
}

function parseUser(raw: Obj): ParsedEvent | null {
  const results = blocks(raw).filter((b) => b.type === 'tool_result');
  if (results.length === 0) return null;
  return { kind: 'tool_result', text: results.map((b) => resultContentText(b.content)).join('\n'), raw };
}

function resultText(raw: Obj): string {
  if (typeof raw.result === 'string') return raw.result;
  if (Array.isArray(raw.errors)) return raw.errors.map(String).join('\n');
  return '';
}

export function parseLine(line: string): ParsedEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObj(raw)) return null;
  switch (raw.type) {
    case 'system':
      return { kind: 'system', text: typeof raw.subtype === 'string' ? raw.subtype : '', raw };
    case 'assistant':
      return parseAssistant(raw);
    case 'user':
      return parseUser(raw);
    case 'result':
      return { kind: 'result', text: resultText(raw), raw };
    case 'rate_limit_event': {
      const info = isObj(raw.rate_limit_info) ? raw.rate_limit_info : {};
      return { kind: 'rate_limit', text: [info.status, info.rateLimitType].filter((v) => typeof v === 'string').join(' '), raw };
    }
    default:
      return null;
  }
}

export class OutcomeTracker {
  private result: Obj | null = null;
  private rejectedResetsAt: number | null | undefined;
  private sessionId: string | null = null;

  push(raw: unknown): void {
    if (!isObj(raw)) return;
    if (typeof raw.session_id === 'string') this.sessionId = raw.session_id;
    if (raw.type === 'result') this.result = raw;
    else if (raw.type === 'rate_limit_event' && isObj(raw.rate_limit_info) && raw.rate_limit_info.status === 'rejected') {
      const at = raw.rate_limit_info.resetsAt;
      this.rejectedResetsAt = typeof at === 'number' ? at : null;
    }
  }

  finish(exitCode: number | null, timedOut: boolean, canceled: boolean): Outcome {
    const costUsd = typeof this.result?.total_cost_usd === 'number' ? this.result.total_cost_usd : null;
    const base = { costUsd, resetsAt: null, sessionId: this.sessionId };
    if (canceled) return { ...base, status: 'canceled', error: 'canceled' };
    if (timedOut) return { ...base, status: 'failed', error: 'timeout 45 min' };
    if (exitCode === 0 && this.result && this.result.is_error !== true) return { ...base, status: 'succeeded', error: null };
    if (this.rejectedResetsAt !== undefined) {
      return { ...base, status: 'limited', error: this.failureText(exitCode), resetsAt: this.rejectedResetsAt };
    }
    return { ...base, status: 'failed', error: this.failureText(exitCode) };
  }

  private failureText(exitCode: number | null): string {
    const text = this.result ? resultText(this.result) : '';
    if (text) return text;
    return this.result ? 'claude reported an error' : `exit code ${exitCode ?? 'null'}`;
  }
}
