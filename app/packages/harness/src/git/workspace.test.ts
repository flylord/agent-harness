import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitAll, hasChanges, prepareWorktree, runCheck } from './workspace.js';

let repo: string;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'harness-ws-'));
  git(repo, 'init', '-b', 'main');
  git(repo, 'config', 'user.name', 'Test User');
  git(repo, 'config', 'user.email', 'test@example.com');
  writeFileSync(join(repo, 'a.txt'), 'a');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-m', 'init');
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('prepareWorktree', () => {
  it('creates branch and worktree for a new task', async () => {
    const r = await prepareWorktree(repo, 'main', 7);
    expect(r.branch).toBe('agent/task-7');
    expect(r.path).toBe(join(repo, '.agent-worktrees', 'task-7'));
    expect(existsSync(join(r.path, 'a.txt'))).toBe(true);
    expect(git(r.path, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('agent/task-7');
  });

  it('is idempotent for the same task', async () => {
    const first = await prepareWorktree(repo, 'main', 7);
    const second = await prepareWorktree(repo, 'main', 7);
    expect(second).toEqual(first);
  });

  it('excludes .agent-worktrees/ via info/exclude once, not .gitignore', async () => {
    await prepareWorktree(repo, 'main', 7);
    await prepareWorktree(repo, 'main', 8);
    const exclude = readFileSync(join(repo, '.git', 'info', 'exclude'), 'utf8');
    expect(exclude.split('\n').filter((l) => l === '.agent-worktrees/')).toHaveLength(1);
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
    expect(git(repo, 'status', '--porcelain').trim()).toBe('');
  });

  it('reuses an existing branch without a worktree', async () => {
    git(repo, 'branch', 'agent/task-9');
    const r = await prepareWorktree(repo, 'main', 9);
    expect(git(r.path, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('agent/task-9');
  });

  it('recovers from a stale unregistered worktree directory', async () => {
    const r = await prepareWorktree(repo, 'main', 5);
    git(repo, 'worktree', 'remove', '--force', r.path);
    mkdirSync(r.path, { recursive: true });
    rmSync(r.path, { recursive: true, force: true });
    git(repo, 'branch', '-D', 'agent/task-5');
    const again = await prepareWorktree(repo, 'main', 5);
    expect(existsSync(join(again.path, 'a.txt'))).toBe(true);
  });

  it('recovers when the directory was deleted but is still registered', async () => {
    const r = await prepareWorktree(repo, 'main', 6);
    rmSync(r.path, { recursive: true, force: true });
    const again = await prepareWorktree(repo, 'main', 6);
    expect(existsSync(join(again.path, 'a.txt'))).toBe(true);
  });
});

describe('hasChanges and commitAll', () => {
  it('detects changes and commits them', async () => {
    const { path } = await prepareWorktree(repo, 'main', 7);
    expect(await hasChanges(path)).toBe(false);
    writeFileSync(join(path, 'b.txt'), 'b');
    expect(await hasChanges(path)).toBe(true);
    const hash = await commitAll(path, 'feat: b');
    expect(hash).toMatch(/^[0-9a-f]{40}$/);
    expect(await hasChanges(path)).toBe(false);
    expect(git(path, 'log', '-1', '--format=%an <%ae>').trim()).toBe('Test User <test@example.com>');
  });

  it('throws with git stderr when commit fails', async () => {
    const { path } = await prepareWorktree(repo, 'main', 7);
    await expect(commitAll(path, 'nothing')).rejects.toThrow(/nothing to commit|nothing added/);
  });
});

describe('runCheck', () => {
  it('null command means no check', async () => {
    expect(await runCheck(repo, null, 1000)).toEqual({ ok: true, output: 'bez provere' });
  });

  it('non-zero exit gives ok false', async () => {
    expect((await runCheck(repo, 'exit 3', 5000)).ok).toBe(false);
  });

  it('zero exit gives ok true with output, run in cwd', async () => {
    const r = await runCheck(repo, 'echo hi; ls', 5000);
    expect(r.ok).toBe(true);
    expect(r.output).toContain('hi');
    expect(r.output).toContain('a.txt');
  });

  it('truncates output to the last 4000 chars', async () => {
    const r = await runCheck(repo, 'head -c 10000 /dev/zero | tr "\\0" x; echo END', 5000);
    expect(r.output.length).toBeLessThanOrEqual(4000);
    expect(r.output.endsWith('END\n')).toBe(true);
  });

  it('kills the process group on timeout', async () => {
    const marker = join(repo, 'marker');
    const r = await runCheck(repo, `(sleep 2; touch ${marker}) & wait`, 300);
    expect(r.ok).toBe(false);
    expect(r.output).toMatch(/timeout/i);
    await new Promise((res) => setTimeout(res, 2500));
    expect(existsSync(marker)).toBe(false);
  });
});
