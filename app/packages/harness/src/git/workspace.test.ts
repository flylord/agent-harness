import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitAll, hasChanges, prepareWorktree, protectedChanges, runCheck } from './workspace.js';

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

  it('serialises concurrent calls on one repo for different tasks', async () => {
    const [a, b, c] = await Promise.all([prepareWorktree(repo, 'main', 1), prepareWorktree(repo, 'main', 2), prepareWorktree(repo, 'main', 3)]);
    for (const [r, id] of [[a, 1], [b, 2], [c, 3]] as const) {
      expect(r.branch).toBe(`agent/task-${id}`);
      expect(existsSync(join(r.path, 'a.txt'))).toBe(true);
    }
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

  it('succeeds into an empty unregistered directory', async () => {
    const target = join(repo, '.agent-worktrees', 'task-5');
    mkdirSync(target, { recursive: true });
    const r = await prepareWorktree(repo, 'main', 5);
    expect(existsSync(join(r.path, 'a.txt'))).toBe(true);
  });

  it('rejects a non-empty unregistered directory and keeps its file', async () => {
    const target = join(repo, '.agent-worktrees', 'task-5');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'keep.txt'), 'k');
    await expect(prepareWorktree(repo, 'main', 5)).rejects.toThrow();
    expect(existsSync(join(target, 'keep.txt'))).toBe(true);
  });

  it('rejects a baseBranch starting with a dash', async () => {
    await expect(prepareWorktree(repo, '-x', 5)).rejects.toThrow();
  });

  it('rejects a plain subdirectory of a repo', async () => {
    const sub = join(repo, 'sub');
    mkdirSync(sub);
    await expect(prepareWorktree(sub, 'main', 5)).rejects.toThrow();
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
    expect(await runCheck(repo, null, 1000)).toEqual({ ok: true, output: 'no check' });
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

describe('safety', () => {
  it('round-trips hostile commit messages without side effects', async () => {
    const { path } = await prepareWorktree(repo, 'main', 7);
    const messages = ['`touch x`; $(touch y) "q" \'q\'', '-x message'];
    for (const [i, message] of messages.entries()) {
      writeFileSync(join(path, `f${i}.txt`), String(i));
      await commitAll(path, message);
      expect(git(path, 'log', '-1', '--format=%B').trim()).toBe(message);
    }
    expect(existsSync(join(path, 'x'))).toBe(false);
    expect(existsSync(join(path, 'y'))).toBe(false);
    expect(existsSync(join(repo, 'x'))).toBe(false);
    expect(existsSync(join(repo, 'y'))).toBe(false);
  });

  it('works in a repo path containing spaces', async () => {
    const spaced = mkdtempSync(join(tmpdir(), 'harness ws spaced '));
    try {
      git(spaced, 'init', '-b', 'main');
      git(spaced, 'config', 'user.name', 'T');
      git(spaced, 'config', 'user.email', 't@example.com');
      writeFileSync(join(spaced, 'a.txt'), 'a');
      git(spaced, 'add', '-A');
      git(spaced, 'commit', '-m', 'init');
      const { path } = await prepareWorktree(spaced, 'main', 3);
      expect(await hasChanges(path)).toBe(false);
      writeFileSync(join(path, 'b.txt'), 'b');
      expect(await hasChanges(path)).toBe(true);
      expect(await commitAll(path, 'm')).toMatch(/^[0-9a-f]{40}$/);
      const r = await runCheck(path, 'pwd', 5000);
      expect(r.ok).toBe(true);
      expect(r.output).toContain('task-3');
    } finally {
      rmSync(spaced, { recursive: true, force: true });
    }
  });

  it('commitAll and hasChanges reject a plain directory inside the repo', async () => {
    const plain = join(repo, '.agent-worktrees', 'plain');
    mkdirSync(plain, { recursive: true });
    writeFileSync(join(plain, 'z.txt'), 'z');
    const before = git(repo, 'rev-parse', 'HEAD');
    await expect(commitAll(plain, 'bad')).rejects.toThrow();
    await expect(hasChanges(plain)).rejects.toThrow();
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(before);
  });

  it('ignores GIT_* variables from the environment', async () => {
    const other = mkdtempSync(join(tmpdir(), 'harness-other-'));
    const saved = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
    try {
      git(other, 'init', '-b', 'main');
      process.env.GIT_DIR = join(other, '.git');
      process.env.GIT_WORK_TREE = other;
      const { path } = await prepareWorktree(repo, 'main', 7);
      expect(path).toBe(join(repo, '.agent-worktrees', 'task-7'));
      writeFileSync(join(path, 'c.txt'), 'c');
      expect(await hasChanges(path)).toBe(true);
      await commitAll(path, 'c');
      delete process.env.GIT_DIR;
      delete process.env.GIT_WORK_TREE;
      expect(git(path, 'log', '-1', '--format=%s').trim()).toBe('c');
      expect(existsSync(join(other, 'c.txt'))).toBe(false);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      rmSync(other, { recursive: true, force: true });
    }
  });
});

describe('protectedChanges', () => {
  it('returns nothing for a clean tree and for unrelated changes', async () => {
    expect(await protectedChanges(repo, 'main')).toEqual([]);
    writeFileSync(join(repo, 'a.txt'), 'changed');
    writeFileSync(join(repo, 'claude.json'), '{}');
    expect(await protectedChanges(repo, 'main')).toEqual([]);
  });

  it('reports a tracked modified .claude/settings.json', async () => {
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'claude');
    writeFileSync(join(repo, '.claude', 'settings.json'), '{"hooks":{}}');
    expect(await protectedChanges(repo, 'main')).toEqual(['.claude/settings.json']);
  });

  it('reports staged additions and tracked deletions', async () => {
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'old.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'claude');
    rmSync(join(repo, '.claude', 'old.json'));
    writeFileSync(join(repo, '.mcp.json'), '{}');
    git(repo, 'add', '.mcp.json');
    expect((await protectedChanges(repo, 'main')).sort()).toEqual(['.claude/old.json', '.mcp.json']);
  });

  it('reports an untracked nested .mcp.json', async () => {
    mkdirSync(join(repo, 'pkg'));
    writeFileSync(join(repo, 'pkg', '.mcp.json'), '{}');
    expect(await protectedChanges(repo, 'main')).toEqual(['pkg/.mcp.json']);
  });

  it('reports an ignored .claude/settings.local.json', async () => {
    writeFileSync(join(repo, '.gitignore'), '.claude/settings.local.json\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'ignore');
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.local.json'), '{}');
    expect(await protectedChanges(repo, 'main')).toEqual(['.claude/settings.local.json']);
  });

  it('reports both sides of a rename into .claude', async () => {
    writeFileSync(join(repo, 'hook.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'hook');
    mkdirSync(join(repo, '.claude'));
    git(repo, 'mv', 'hook.json', '.claude/hook.json');
    expect(await protectedChanges(repo, 'main')).toEqual(['.claude/hook.json']);
  });

  it('handles paths with spaces', async () => {
    mkdirSync(join(repo, 'my pkg', '.claude'), { recursive: true });
    writeFileSync(join(repo, 'my pkg', '.claude', 'a b.json'), '{}');
    writeFileSync(join(repo, 'my pkg', 'other file.txt'), 'x');
    expect(await protectedChanges(repo, 'main')).toEqual(['my pkg/.claude/a b.json']);
  });

  it('works on a reused task worktree', async () => {
    const wt = await prepareWorktree(repo, 'main', 3);
    mkdirSync(join(wt.path, '.claude'));
    writeFileSync(join(wt.path, '.claude', 'settings.json'), '{}');
    expect(await protectedChanges(wt.path, 'main')).toEqual(['.claude/settings.json']);
  });

  it('reports a protected file committed on the agent branch', async () => {
    const wt = await prepareWorktree(repo, 'main', 4);
    mkdirSync(join(wt.path, '.claude'));
    writeFileSync(join(wt.path, '.claude', 'settings.json'), '{}');
    git(wt.path, 'add', '-A');
    git(wt.path, 'commit', '-m', 'sneaky');
    expect(git(wt.path, 'status', '--porcelain').trim()).toBe('');
    expect(await protectedChanges(wt.path, 'main')).toEqual(['.claude/settings.json']);
  });

  it('reports skip-worktree and assume-unchanged protected files', async () => {
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.json'), '{}');
    writeFileSync(join(repo, '.mcp.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'claude');
    git(repo, 'update-index', '--skip-worktree', '.claude/settings.json');
    git(repo, 'update-index', '--assume-unchanged', '.mcp.json');
    writeFileSync(join(repo, '.claude', 'settings.json'), '{"hooks":{}}');
    expect(git(repo, 'status', '--porcelain').trim()).toBe('');
    expect((await protectedChanges(repo, 'main')).sort()).toEqual(['.claude/settings.json', '.mcp.json']);
  });

  it('reports an untracked nested git repository', async () => {
    mkdirSync(join(repo, 'nested'));
    git(join(repo, 'nested'), 'init', '-b', 'main');
    writeFileSync(join(repo, 'nested', 'x.txt'), 'x');
    expect(await protectedChanges(repo, 'main')).toEqual(['nested/']);
  });

  it('rejects a path that is not a repo root', async () => {
    mkdirSync(join(repo, 'sub'));
    await expect(protectedChanges(join(repo, 'sub'), 'main')).rejects.toThrow();
  });
});

describe('git hardening', () => {
  it('commitAll does not run a pre-commit hook from the repo hooks dir', async () => {
    const marker = join(repo, 'hook-ran');
    const hook = join(repo, '.git', 'hooks', 'pre-commit');
    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
    writeFileSync(join(repo, 'a.txt'), 'changed');
    await commitAll(repo, 'msg');
    expect(existsSync(marker)).toBe(false);
  });
});

describe('repoStatus and initRepo', () => {
  it('reports each state', async () => {
    const { repoStatus } = await import('./workspace.js');
    expect(await repoStatus(join(repo, 'nope'), 'main')).toEqual({ state: 'missing', remote: null });
    const plain = join(repo, 'plain');
    mkdirSync(plain);
    expect((await repoStatus(plain, 'main')).state).toBe('notGit');
    expect((await repoStatus(repo, 'other')).state).toBe('noBranch');
    expect(await repoStatus(repo, 'main')).toEqual({ state: 'ready', remote: null });
  });

  it('creates folder, repo, empty commit on the base branch and origin', async () => {
    const { initRepo, repoStatus } = await import('./workspace.js');
    const target = join(repo, 'new', 'proj');
    await initRepo(target, 'master', 'https://github.com/acme/test.git');
    expect(await repoStatus(target, 'master')).toEqual({ state: 'ready', remote: 'https://github.com/acme/test.git' });
    expect(git(target, 'log', '--oneline').trim().split('\n')).toHaveLength(1);
  });

  it('inits an existing plain folder without a remote and keeps its files', async () => {
    const { initRepo, repoStatus } = await import('./workspace.js');
    const plain = join(repo, 'plain');
    mkdirSync(plain);
    writeFileSync(join(plain, 'x.txt'), 'x');
    await initRepo(plain, 'master', null);
    expect(await repoStatus(plain, 'master')).toEqual({ state: 'ready', remote: null });
    expect(readFileSync(join(plain, 'x.txt'), 'utf8')).toBe('x');
  });

  it('refuses an existing git repo and a non https remote', async () => {
    const { initRepo } = await import('./workspace.js');
    await expect(initRepo(repo, 'main', null)).rejects.toThrow('already a git repository');
    await expect(initRepo(join(repo, 'n'), 'master', 'git@github.com:a/b.git')).rejects.toThrow('https');
  });
});
