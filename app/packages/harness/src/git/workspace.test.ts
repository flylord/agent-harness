import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chmodSync } from 'node:fs';
import { commitAll, commitIfChanged, cronBranchName, currentBranch, openPullRequest, pullRequestState, ensureGitignoreLine, hasChanges, headCommit, protectedChanges, protectedSnapshot, pushBranch, runCheck, startTaskBranch, switchBranch, taskBranchName } from './workspace.js';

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

describe('hasChanges and commitAll', () => {
  it('detects changes and commits them', async () => {
    expect(await hasChanges(repo)).toBe(false);
    writeFileSync(join(repo, 'b.txt'), 'b');
    expect(await hasChanges(repo)).toBe(true);
    const hash = await commitAll(repo, 'feat: b');
    expect(hash).toMatch(/^[0-9a-f]{40}$/);
    expect(await hasChanges(repo)).toBe(false);
    expect(git(repo, 'log', '-1', '--format=%an <%ae>').trim()).toBe('Test User <test@example.com>');
  });

  it('throws with git stderr when commit fails', async () => {
    await expect(commitAll(repo, 'nothing')).rejects.toThrow(/nothing to commit|nothing added/);
  });

  it('ignores protected paths and never commits them', async () => {
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.json'), '{}');
    mkdirSync(join(repo, 'sub'));
    writeFileSync(join(repo, 'sub', '.mcp.json'), '{}');
    expect(await hasChanges(repo)).toBe(false);
    writeFileSync(join(repo, 'c.txt'), 'c');
    await commitAll(repo, 'c');
    expect(git(repo, 'show', '--name-only', '--format=', 'HEAD').trim()).toBe('c.txt');
    expect(git(repo, 'ls-files').trim().split('\n').sort()).toEqual(['a.txt', 'c.txt']);
  });
});

describe('currentBranch, headCommit, ensureGitignoreLine', () => {
  it('returns the checked out branch and HEAD', async () => {
    expect(await currentBranch(repo)).toBe('main');
    expect(await headCommit(repo)).toBe(git(repo, 'rev-parse', 'HEAD').trim());
  });

  it('fails on a detached HEAD', async () => {
    git(repo, 'checkout', '-q', '--detach');
    await expect(currentBranch(repo)).rejects.toThrow(/detached/);
  });

  it('creates .gitignore and adds the line once', async () => {
    expect(await ensureGitignoreLine(repo, 'docs/reviews/')).toBe(true);
    expect(await ensureGitignoreLine(repo, 'docs/reviews/')).toBe(false);
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toBe('docs/reviews/\n');
  });

  it('appends to an existing .gitignore without a trailing newline', async () => {
    writeFileSync(join(repo, '.gitignore'), 'node_modules');
    expect(await ensureGitignoreLine(repo, 'docs/reviews/')).toBe(true);
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toBe('node_modules\ndocs/reviews/\n');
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
    const path = repo;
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
      const path = spaced;
      expect(await hasChanges(path)).toBe(false);
      writeFileSync(join(path, 'b.txt'), 'b');
      expect(await hasChanges(path)).toBe(true);
      expect(await commitAll(path, 'm')).toMatch(/^[0-9a-f]{40}$/);
      const r = await runCheck(path, 'pwd', 5000);
      expect(r.ok).toBe(true);
      expect(r.output).toContain('harness ws spaced');
    } finally {
      rmSync(spaced, { recursive: true, force: true });
    }
  });

  it('commitAll and hasChanges reject a plain directory inside the repo', async () => {
    const plain = join(repo, 'plain');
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
      writeFileSync(join(repo, 'c.txt'), 'c');
      expect(await hasChanges(repo)).toBe(true);
      await commitAll(repo, 'c');
      delete process.env.GIT_DIR;
      delete process.env.GIT_WORK_TREE;
      expect(git(repo, 'log', '-1', '--format=%s').trim()).toBe('c');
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
  it('returns nothing for unrelated changes', async () => {
    const snap = await protectedSnapshot(repo);
    writeFileSync(join(repo, 'a.txt'), 'changed');
    writeFileSync(join(repo, 'claude.json'), '{}');
    expect(await protectedChanges(repo, snap)).toEqual([]);
  });

  it('accepts pre-existing protected files that stay unchanged', async () => {
    writeFileSync(join(repo, '.gitignore'), '.claude/settings.local.json\n');
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'claude');
    writeFileSync(join(repo, '.claude', 'settings.local.json'), '{}');
    writeFileSync(join(repo, '.mcp.json'), '{}');
    const snap = await protectedSnapshot(repo);
    writeFileSync(join(repo, 'b.txt'), 'b');
    expect(await protectedChanges(repo, snap)).toEqual([]);
  });

  it('reports a modified ignored .claude/settings.local.json', async () => {
    writeFileSync(join(repo, '.gitignore'), '.claude/settings.local.json\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'ignore');
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.local.json'), '{}');
    const snap = await protectedSnapshot(repo);
    writeFileSync(join(repo, '.claude', 'settings.local.json'), '{"hooks":{}}');
    expect(await protectedChanges(repo, snap)).toEqual(['.claude/settings.local.json']);
  });

  it('reports a modified tracked file, a deletion and a new nested .mcp.json', async () => {
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.json'), '{}');
    writeFileSync(join(repo, '.claude', 'old.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'claude');
    const snap = await protectedSnapshot(repo);
    writeFileSync(join(repo, '.claude', 'settings.json'), '{"hooks":{}}');
    rmSync(join(repo, '.claude', 'old.json'));
    mkdirSync(join(repo, 'pkg'));
    writeFileSync(join(repo, 'pkg', '.mcp.json'), '{}');
    expect(await protectedChanges(repo, snap)).toEqual(['.claude/old.json', '.claude/settings.json', 'pkg/.mcp.json']);
  });

  it('reports a change hidden by skip-worktree', async () => {
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'claude');
    const snap = await protectedSnapshot(repo);
    git(repo, 'update-index', '--skip-worktree', '.claude/settings.json');
    writeFileSync(join(repo, '.claude', 'settings.json'), '{"hooks":{}}');
    expect(git(repo, 'status', '--porcelain').trim()).toBe('');
    expect(await protectedChanges(repo, snap)).toEqual(['.claude/settings.json']);
  });

  it('reports a protected file committed during the run, not older ones', async () => {
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'old.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'old');
    const snap = await protectedSnapshot(repo);
    writeFileSync(join(repo, '.claude', 'settings.json'), '{}');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'sneaky');
    expect(await protectedChanges(repo, snap)).toEqual(['.claude/settings.json']);
  });

  it('handles paths with spaces', async () => {
    const snap = await protectedSnapshot(repo);
    mkdirSync(join(repo, 'my pkg', '.claude'), { recursive: true });
    writeFileSync(join(repo, 'my pkg', '.claude', 'a b.json'), '{}');
    writeFileSync(join(repo, 'my pkg', 'other file.txt'), 'x');
    expect(await protectedChanges(repo, snap)).toEqual(['my pkg/.claude/a b.json']);
  });

  it('reports a new untracked nested git repository', async () => {
    const snap = await protectedSnapshot(repo);
    mkdirSync(join(repo, 'nested'));
    git(join(repo, 'nested'), 'init', '-b', 'main');
    writeFileSync(join(repo, 'nested', 'x.txt'), 'x');
    expect(await protectedChanges(repo, snap)).toEqual(['nested/']);
  });

  it('rejects a path that is not a repo root', async () => {
    mkdirSync(join(repo, 'sub'));
    await expect(protectedSnapshot(join(repo, 'sub'))).rejects.toThrow();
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

describe('task branches', () => {
  it('names the branch from the task id and an ascii slug of the name', () => {
    expect(taskBranchName(563, 'Kompletan MCP i REST APi i za admina/prodavca')).toBe('agent/task-563-kompletan-mcp-i-rest-api-i-za-admina-pro');
    expect(taskBranchName(9, 'Đak čita šešir!')).toBe('agent/task-9-djak-cita-sesir');
    expect(taskBranchName(4, '???')).toBe('agent/task-4');
  });

  it('starts a new branch from the base and reuses it on the next run', async () => {
    git(repo, 'checkout', '-q', '-b', 'other');
    writeFileSync(join(repo, 'o.txt'), 'o');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'other');
    await startTaskBranch(repo, 'main', 'agent/task-1-x');
    expect(await currentBranch(repo)).toBe('agent/task-1-x');
    expect(existsSync(join(repo, 'o.txt'))).toBe(false);
    writeFileSync(join(repo, 'b.txt'), 'b');
    const hash = await commitIfChanged(repo, 'feat: b');
    expect(hash).toMatch(/^[0-9a-f]{40}$/);
    expect(await commitIfChanged(repo, 'nothing')).toBeNull();
    await switchBranch(repo, 'main');
    expect(existsSync(join(repo, 'b.txt'))).toBe(false);
    await startTaskBranch(repo, 'main', 'agent/task-1-x');
    expect(await headCommit(repo)).toBe(hash);
  });

  it('fails when the base branch does not exist', async () => {
    await expect(startTaskBranch(repo, 'nope', 'agent/task-2')).rejects.toThrow(/nope/);
  });

  it('pushes the branch to origin', async () => {
    const remote = mkdtempSync(join(tmpdir(), 'harness-remote-'));
    try {
      git(remote, 'init', '-q', '--bare');
      git(repo, 'remote', 'add', 'origin', remote);
      await startTaskBranch(repo, 'main', 'agent/task-3');
      await pushBranch(repo, 'agent/task-3');
      expect(git(remote, 'rev-parse', 'agent/task-3').trim()).toBe(await headCommit(repo));
      expect(git(repo, 'rev-parse', '--abbrev-ref', 'agent/task-3@{upstream}').trim()).toBe('origin/agent/task-3');
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('push without origin fails with the git message', async () => {
    await expect(pushBranch(repo, 'main')).rejects.toThrow(/origin/);
  });
});

describe('cron branches and pull requests', () => {
  let bin: string;
  let oldPath: string | undefined;

  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), 'harness-gh-'));
    const script = `#!/bin/sh\necho "$@" >> "${bin}/calls"\ncase "$1 $2" in\n  "pr list") echo "" ;;\n  "pr create") echo "https://github.com/a/b/pull/5" ;;\n  "pr view") echo "MERGED" ;;\nesac\n`;
    writeFileSync(join(bin, 'gh'), script);
    chmodSync(join(bin, 'gh'), 0o755);
    oldPath = process.env.PATH;
    process.env.PATH = `${bin}:${oldPath}`;
  });

  afterEach(() => {
    process.env.PATH = oldPath;
    rmSync(bin, { recursive: true, force: true });
  });

  it('names the cron branch from the workflow slug and the slot', () => {
    expect(cronBranchName('Noćni Čistač!', new Date(2026, 11, 10, 3, 5))).toBe('agent/nocni-cistac-20261210-0305');
  });

  it('opens a draft pull request only when asked', async () => {
    expect(await openPullRequest(repo, 'main', 'agent/x', 't', 'b', true)).toBe('https://github.com/a/b/pull/5');
    await openPullRequest(repo, 'main', 'agent/y', 't', 'b');
    const calls = readFileSync(join(bin, 'calls'), 'utf8').split('\n').filter((l) => l.startsWith('pr create'));
    expect(calls[0]).toContain('--draft');
    expect(calls[1]).not.toContain('--draft');
  });

  it('reads the pull request state', async () => {
    expect(await pullRequestState(repo, 'https://github.com/a/b/pull/5')).toBe('MERGED');
    expect(readFileSync(join(bin, 'calls'), 'utf8')).toContain('pr view https://github.com/a/b/pull/5 --json state');
  });
});
