import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFile, mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

const execFileAsync = promisify(execFile);

const GIT_HARDENING = ['-c', 'core.fsmonitor=', '-c', 'core.hooksPath=/dev/null'];
const EXCLUDE_LINE = '.agent-worktrees/';
const MAX_OUTPUT = 4000;

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('GIT_')) env[key] = value;
  }
  return env;
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...GIT_HARDENING, ...args], {
    cwd,
    env: cleanEnv(),
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout;
}

async function assertToplevel(path: string): Promise<void> {
  let top: string;
  try {
    top = (await git(path, ['rev-parse', '--show-toplevel'])).trim();
  } catch (err) {
    throw gitError(err);
  }
  if ((await realpath(top)) !== (await realpath(path))) {
    throw new Error(`${path} is not the root of a git repository or worktree`);
  }
}

function gitError(err: unknown): Error {
  const e = err as { stderr?: string; message?: string };
  return new Error((e.stderr || e.message || 'git failed').trim());
}

async function ensureExcluded(repoPath: string): Promise<void> {
  const common = (await git(repoPath, ['rev-parse', '--git-common-dir'])).trim();
  const gitDir = isAbsolute(common) ? common : resolve(repoPath, common);
  const file = join(gitDir, 'info', 'exclude');
  let current = '';
  try {
    current = await readFile(file, 'utf8');
  } catch {
    await mkdir(join(gitDir, 'info'), { recursive: true });
  }
  if (current.split('\n').some((l) => l.trim() === EXCLUDE_LINE)) return;
  const prefix = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
  await appendFile(file, `${prefix}${EXCLUDE_LINE}\n`);
}

async function isRegistered(repoPath: string, path: string): Promise<boolean> {
  const out = await git(repoPath, ['worktree', 'list', '--porcelain']);
  const target = await realpath(path).catch(() => null);
  if (!target) return false;
  for (const line of out.split('\n')) {
    if (!line.startsWith('worktree ')) continue;
    const listed = await realpath(line.slice('worktree '.length)).catch(() => null);
    if (listed === target) return true;
  }
  return false;
}

async function branchExists(repoPath: string, branch: string): Promise<boolean> {
  try {
    await git(repoPath, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

const repoLocks = new Map<string, Promise<unknown>>();

async function withRepoLock<T>(repoPath: string, fn: () => Promise<T>): Promise<T> {
  const key = await realpath(repoPath).catch(() => resolve(repoPath));
  const previous = repoLocks.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  repoLocks.set(key, next);
  try {
    return await next;
  } finally {
    if (repoLocks.get(key) === next) repoLocks.delete(key);
  }
}

export function prepareWorktree(
  repoPath: string,
  baseBranch: string,
  pmTaskId: number,
): Promise<{ path: string; branch: string }> {
  return withRepoLock(repoPath, () => prepareWorktreeLocked(repoPath, baseBranch, pmTaskId));
}

async function prepareWorktreeLocked(
  repoPath: string,
  baseBranch: string,
  pmTaskId: number,
): Promise<{ path: string; branch: string }> {
  if (baseBranch.startsWith('-')) {
    throw new Error(`invalid base branch: ${baseBranch}`);
  }
  await assertToplevel(repoPath);
  const branch = `agent/task-${pmTaskId}`;
  const path = join(repoPath, '.agent-worktrees', `task-${pmTaskId}`);
  await ensureExcluded(repoPath);
  if (await isRegistered(repoPath, path)) return { path, branch };
  const add = async (): Promise<void> => {
    const args = (await branchExists(repoPath, branch))
      ? ['worktree', 'add', '--end-of-options', path, branch]
      : ['worktree', 'add', '-b', branch, '--end-of-options', path, baseBranch];
    await git(repoPath, args);
  };
  try {
    await add();
  } catch {
    await git(repoPath, ['worktree', 'prune']);
    try {
      await add();
    } catch (err) {
      throw gitError(err);
    }
  }
  return { path, branch };
}

export async function hasChanges(path: string): Promise<boolean> {
  await assertToplevel(path);
  return (await git(path, ['status', '--porcelain'])).trim().length > 0;
}

function isProtectedPath(path: string): boolean {
  const parts = path.split('/');
  return parts[parts.length - 1] === '.mcp.json' || parts.includes('.claude');
}

async function isNestedRepo(root: string, entry: string): Promise<boolean> {
  if (!entry.endsWith('/')) return false;
  return stat(join(root, entry, '.git')).then(() => true, () => false);
}

export async function protectedChanges(path: string, baseBranch: string): Promise<string[]> {
  if (baseBranch.startsWith('-')) {
    throw new Error(`invalid base branch: ${baseBranch}`);
  }
  await assertToplevel(path);
  const found = new Set<string>();
  const status = (await git(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored'])).split('\0');
  for (let i = 0; i < status.length; i++) {
    const entry = status[i] ?? '';
    if (entry.length < 4) continue;
    const paths = [entry.slice(3)];
    if (entry[0] === 'R' || entry[0] === 'C' || entry[1] === 'R' || entry[1] === 'C') paths.push(status[++i] ?? '');
    for (const p of paths) {
      if (p && (isProtectedPath(p) || (await isNestedRepo(path, p)))) found.add(p);
    }
  }
  for (const entry of (await git(path, ['ls-files', '-v', '-z'])).split('\0')) {
    const flag = entry[0] ?? '';
    const file = entry.slice(2);
    if (file && flag !== 'H' && (flag === 'S' || (flag >= 'a' && flag <= 'z')) && isProtectedPath(file)) found.add(file);
  }
  const base = (await git(path, ['merge-base', '--end-of-options', baseBranch, 'HEAD'])).trim();
  const committed = await git(path, ['diff', '--name-only', '-z', '--no-renames', `${base}..HEAD`]);
  for (const file of committed.split('\0')) if (file && isProtectedPath(file)) found.add(file);
  return [...found];
}

export function runCheck(
  path: string,
  command: string | null,
  timeoutMs: number,
): Promise<{ ok: boolean; output: string }> {
  if (command === null) {
    return Promise.resolve({ ok: true, output: 'no check' });
  }
  return new Promise((resolvePromise) => {
    const child = spawn('bash', ['-lc', command], {
      cwd: path,
      env: cleanEnv(),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let timedOut = false;
    let settled = false;
    const collect = (chunk: Buffer): void => {
      output += chunk.toString('utf8');
      if (output.length > MAX_OUTPUT * 4) output = output.slice(-MAX_OUTPUT * 2);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const finish = (ok: boolean, extra = ''): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ ok, output: (output + extra).slice(-MAX_OUTPUT) });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
      finish(false, `\ntimed out after ${timeoutMs} ms (timeout)\n`);
    }, timeoutMs);
    child.on('error', (err) => finish(false, `\n${err.message}\n`));
    child.on('close', (code) => {
      if (!timedOut) finish(code === 0);
    });
  });
}

export async function commitAll(path: string, message: string): Promise<string> {
  await assertToplevel(path);
  try {
    await git(path, ['add', '-A']);
    await git(path, ['commit', '-m', message]);
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    throw new Error((e.stderr?.trim() || e.stdout?.trim() || e.message || 'git commit failed'));
  }
  return (await git(path, ['rev-parse', 'HEAD'])).trim();
}

export type RepoState = 'missing' | 'notGit' | 'noBranch' | 'ready';

export interface RepoStatus {
  state: RepoState;
  remote: string | null;
}

async function isRepoRoot(path: string): Promise<boolean> {
  try {
    await assertToplevel(path);
    return true;
  } catch (err) {
    if (err instanceof Error) {
      return false;
    }
    throw err;
  }
}

async function gitOrNull(cwd: string, args: string[]): Promise<string | null> {
  try {
    const out = (await git(cwd, args)).trim();
    return out === '' ? null : out;
  } catch (err) {
    if (err instanceof Error) {
      return null;
    }
    throw err;
  }
}

export async function repoStatus(path: string, baseBranch: string): Promise<RepoStatus> {
  const info = await stat(path).catch((err: unknown) => {
    if (err instanceof Error) {
      return null;
    }
    throw err;
  });
  if (info === null || !info.isDirectory()) {
    return { state: 'missing', remote: null };
  }
  if (!(await isRepoRoot(path))) {
    return { state: 'notGit', remote: null };
  }
  const remote = await gitOrNull(path, ['config', '--get', 'remote.origin.url']);
  const branch = await gitOrNull(path, ['rev-parse', '--verify', '--quiet', `refs/heads/${baseBranch}`]);
  return { state: branch === null ? 'noBranch' : 'ready', remote };
}

export async function initRepo(path: string, baseBranch: string, remoteUrl: string | null): Promise<void> {
  if (remoteUrl !== null && !remoteUrl.startsWith('https://')) {
    throw new Error('The remote URL must start with https://');
  }
  if ((await repoStatus(path, baseBranch)).state !== 'missing' && (await isRepoRoot(path))) {
    throw new Error(`${path} is already a git repository`);
  }
  await mkdir(path, { recursive: true });
  try {
    await git(path, ['init', '-b', baseBranch]);
    const identity = (await gitOrNull(path, ['config', 'user.email'])) === null ? ['-c', 'user.name=agent-harness', '-c', 'user.email=agent-harness@localhost'] : [];
    await git(path, [...identity, 'commit', '--allow-empty', '-m', 'init']);
    if (remoteUrl !== null) {
      await git(path, ['remote', 'add', 'origin', remoteUrl]);
    }
  } catch (err) {
    throw gitError(err);
  }
}
