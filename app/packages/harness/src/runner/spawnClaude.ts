import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { childEnv } from './claudeArgs.js';
import { OutcomeTracker, parseLine, type Outcome, type ParsedEvent } from './parseClaude.js';

const CANCEL_POLL_MS = 1000;
const KILL_GRACE_MS = 5000;
const DRAIN_GRACE_MS = 500;

export interface RunClaudeOptions {
  bin: string;
  cwd: string;
  args: string[];
  timeoutMs: number;
  onEvent: (e: ParsedEvent) => void;
  shouldCancel: () => boolean;
}

function signalGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, signal);
  } catch {
    return;
  }
}

export function runClaude(o: RunClaudeOptions): Promise<Outcome> {
  return new Promise((resolve) => {
    const tracker = new OutcomeTracker();
    let timedOut = false;
    let canceled = false;
    let terminating = false;
    let settled = false;
    let exited = false;
    let exitCode: number | null = null;
    let failure: string | undefined;
    let timers: NodeJS.Timeout[] = [];

    const child = spawn(o.bin, o.args, {
      cwd: o.cwd,
      env: childEnv(process.env),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const pid = child.pid;

    const settle = (spawnError?: string): void => {
      if (settled) return;
      settled = true;
      for (const t of timers) clearTimeout(t);
      clearInterval(poll);
      timers = [];
      child.stdout?.destroy();
      child.stderr?.destroy();
      const outcome = tracker.finish(exitCode, timedOut, canceled);
      if (failure) resolve({ ...outcome, status: 'failed', error: failure });
      else if (spawnError && outcome.status === 'failed') resolve({ ...outcome, error: spawnError });
      else resolve(outcome);
    };

    const terminate = (): void => {
      if (terminating || exited) return;
      terminating = true;
      signalGroup(pid, 'SIGTERM');
      timers.push(
        setTimeout(() => {
          signalGroup(pid, 'SIGKILL');
          timers.push(setTimeout(() => settle(), DRAIN_GRACE_MS));
        }, KILL_GRACE_MS),
      );
    };

    const fail = (err: unknown): void => {
      failure ??= err instanceof Error ? err.message : String(err);
      terminate();
    };

    timers.push(
      setTimeout(() => {
        if (exited) return;
        timedOut = true;
        terminate();
      }, o.timeoutMs),
    );
    const poll = setInterval(() => {
      if (exited || canceled || terminating) return;
      try {
        if (o.shouldCancel()) {
          canceled = true;
          terminate();
        }
      } catch (err) {
        fail(err);
      }
    }, CANCEL_POLL_MS);

    createInterface({ input: child.stdout! }).on('line', (line) => {
      const event = parseLine(line);
      if (!event) return;
      tracker.push(event.raw);
      try {
        o.onEvent(event);
      } catch (err) {
        fail(err);
      }
    });
    createInterface({ input: child.stderr! }).on('line', (line) => {
      if (!line.trim()) return;
      try {
        o.onEvent({ kind: 'stderr', text: line, raw: line });
      } catch (err) {
        fail(err);
      }
    });

    child.on('error', (err) => {
      exitCode = null;
      settle(err.message);
    });
    child.on('exit', (code) => {
      exited = true;
      exitCode = code;
      clearInterval(poll);
      for (const t of timers) clearTimeout(t);
      timers = [];
      signalGroup(pid, 'SIGKILL');
      timers.push(setTimeout(() => settle(), DRAIN_GRACE_MS));
    });
    child.on('close', () => settle());
  });
}
