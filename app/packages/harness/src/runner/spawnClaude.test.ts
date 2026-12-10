import { mkdtempSync, rmSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ParsedEvent } from './parseClaude.js';
import { buildClaudeArgs, childEnv, writeMcpConfig } from './claudeArgs.js';
import { runClaude } from './spawnClaude.js';

const fake = new URL('../../test/fake-claude.mjs', import.meta.url).pathname;
const dirs: string[] = [];
afterEach(() => {
  delete process.env.FAKE_MODE;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function run(mode: string, opts: { timeoutMs?: number; shouldCancel?: () => boolean } = {}) {
  process.env.FAKE_MODE = mode;
  const events: ParsedEvent[] = [];
  const promise = runClaude({
    bin: process.execPath,
    cwd: tmpdir(),
    args: [fake],
    timeoutMs: opts.timeoutMs ?? 10_000,
    onEvent: (e) => events.push(e),
    shouldCancel: opts.shouldCancel ?? (() => false),
  });
  return { promise, events };
}

function pidOf(events: ParsedEvent[], tag: string): number {
  const line = events.find((e) => e.kind === 'stderr' && e.text.startsWith(`${tag} `));
  return Number(line?.text.split(' ')[1]);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('buildClaudeArgs', () => {
  const args = buildClaudeArgs({ mode: 'write', skill: null, model: 'opus', effort: 'high', prompt: 'do it', mcpConfigPath: '/x/mcp.json', systemAppend: 'sys' });

  it('has no --bare and ends with the prompt after --', () => {
    expect(args).not.toContain('--bare');
    expect(args.at(-1)).toBe('do it');
    expect(args.at(-2)).toBe('--');
  });

  it('passes model, effort and mcp config', () => {
    expect(args.slice(0, 8)).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--model', 'opus', '--effort', 'high']);
    expect(args[args.indexOf('--mcp-config') + 1]).toBe('/x/mcp.json');
    expect(args).toContain('--strict-mcp-config');
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe('sys');
  });
});

describe('childEnv', () => {
  it('drops the API credentials', () => {
    expect(childEnv({ ANTHROPIC_API_KEY: 'x', ANTHROPIC_AUTH_TOKEN: 'y', PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });
});

describe('writeMcpConfig', () => {
  it('creates the dir, writes the config with mode 0600', () => {
    const base = mkdtempSync(join(tmpdir(), 'mcp-'));
    dirs.push(base);
    const path = writeMcpConfig(join(base, 'nested', 'dir'), 'http://127.0.0.1:1/mcp', 'tok');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      mcpServers: { pm: { type: 'http', url: 'http://127.0.0.1:1/mcp', headers: { Authorization: 'Bearer tok' } } },
    });
  });
});

describe('runClaude', () => {
  it('ok run succeeds and emits events', async () => {
    const { promise, events } = run('ok');
    const outcome = await promise;
    expect(outcome.status).toBe('succeeded');
    expect(outcome.sessionId).toBe('fake-session-0001');
    expect(events.length).toBeGreaterThan(0);
  });

  it('error run fails', async () => {
    const outcome = await run('error').promise;
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toBe('boom');
  });

  it('limit run is limited with resetsAt', async () => {
    const outcome = await run('limit').promise;
    expect(outcome.status).toBe('limited');
    expect(outcome.resetsAt).toBe(1796786400);
  });

  it('missing binary resolves failed', async () => {
    const outcome = await runClaude({
      bin: '/nonexistent/claude', cwd: tmpdir(), args: [], timeoutMs: 10_000, onEvent: () => {}, shouldCancel: () => false,
    });
    expect(outcome.status).toBe('failed');
  });

  it('timeout kills the whole process group', async () => {
    const { promise, events } = run('hang', { timeoutMs: 500 });
    const outcome = await promise;
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toContain('timeout');
    const grandchild = pidOf(events, 'GRANDCHILD');
    const self = pidOf(events, 'SELF');
    expect(Number.isInteger(grandchild)).toBe(true);
    expect(Number.isInteger(self)).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    expect(alive(grandchild)).toBe(false);
    expect(alive(self)).toBe(false);
  });

  it('shouldCancel yields canceled and kills the group', async () => {
    let cancel = false;
    const { promise, events } = run('hang', { shouldCancel: () => cancel });
    setTimeout(() => (cancel = true), 300);
    const outcome = await promise;
    expect(outcome.status).toBe('canceled');
    const grandchild = pidOf(events, 'GRANDCHILD');
    const self = pidOf(events, 'SELF');
    expect(Number.isInteger(grandchild)).toBe(true);
    expect(Number.isInteger(self)).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    expect(alive(grandchild)).toBe(false);
    expect(alive(self)).toBe(false);
  });

  it('escalates to SIGKILL when SIGTERM is ignored and still resolves', async () => {
    const started = Date.now();
    const outcome = await run('stubborn', { timeoutMs: 300 }).promise;
    expect(outcome.status).toBe('failed');
    expect(Date.now() - started).toBeGreaterThanOrEqual(5000);
  }, 15_000);

  it('resolves failed when onEvent throws', async () => {
    process.env.FAKE_MODE = 'hang';
    const outcome = await runClaude({
      bin: process.execPath, cwd: tmpdir(), args: [fake], timeoutMs: 10_000,
      onEvent: () => { throw new Error('sink broke'); },
      shouldCancel: () => false,
    });
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toBe('sink broke');
  });

  it('resolves failed when shouldCancel throws', async () => {
    process.env.FAKE_MODE = 'hang';
    const outcome = await runClaude({
      bin: process.execPath, cwd: tmpdir(), args: [fake], timeoutMs: 10_000,
      onEvent: () => {},
      shouldCancel: () => { throw new Error('cancel check broke'); },
    });
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toBe('cancel check broke');
  });

  it('a timeout firing between exit and settle does not relabel a successful run', async () => {
    const outcome = await run('lingering', { timeoutMs: 200 }).promise;
    expect(outcome.status).toBe('succeeded');
    expect(outcome.error).toBeNull();
  });
});
