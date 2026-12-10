import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { appendFile, lstat, mkdir, readdir, readFile, readlink, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const execFileAsync = promisify(execFile);

const GIT_HARDENING = ['-c', 'core.fsmonitor=', '-c', 'core.hooksPath=/dev/null'];
const MAX_OUTPUT = 4000;
const PROTECTED_EXCLUDES = ['.claude/**', '**/.claude/**', '.mcp.json', '**/.mcp.json'].map((g) => `:(exclude,glob)${g}`);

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

function statusPaths(status: string[]): string[][] {
  const groups: string[][] = [];
  for (let i = 0; i < status.length; i++) {
    const entry = status[i] ?? '';
    if (entry.length < 4) {
      continue;
    }
    const paths = [entry.slice(3)];
    if (entry[0] === 'R' || entry[0] === 'C' || entry[1] === 'R' || entry[1] === 'C') {
      i++;
      paths.push(status[i] ?? '');
    }
    groups.push(paths.filter((p) => p !== ''));
  }
  return groups;
}

export async function hasChanges(path: string): Promise<boolean> {
  await assertToplevel(path);
  const status = (await git(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).split('\0');
  return statusPaths(status).some((paths) => paths.some((p) => !isProtectedPath(p)));
}

export async function currentBranch(path: string): Promise<string> {
  await assertToplevel(path);
  try {
    return (await git(path, ['symbolic-ref', '--short', 'HEAD'])).trim();
  } catch (err) {
    if (err instanceof Error) {
      throw new Error(`${path} is not on a branch (detached HEAD)`);
    }
    throw err;
  }
}

export async function headCommit(path: string): Promise<string> {
  await assertToplevel(path);
  return (await git(path, ['rev-parse', 'HEAD'])).trim();
}

export async function ensureGitignoreLine(path: string, line: string): Promise<boolean> {
  await assertToplevel(path);
  const file = join(path, '.gitignore');
  let current = '';
  try {
    current = await readFile(file, 'utf8');
  } catch (err) {
    if (!(err instanceof Error) || (err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
  if (current.split(/\r?\n/).some((l) => l.trim() === line)) {
    return false;
  }
  const prefix = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
  await appendFile(file, `${prefix}${line}\n`);
  return true;
}

function isProtectedPath(path: string): boolean {
  const parts = path.split('/');
  return parts[parts.length - 1] === '.mcp.json' || parts.includes('.claude');
}

async function isNestedRepo(root: string, entry: string): Promise<boolean> {
  if (!entry.endsWith('/')) return false;
  return stat(join(root, entry, '.git')).then(() => true, () => false);
}

export interface ProtectedSnapshot {
  head: string;
  entries: Record<string, string>;
}

async function hashEntry(root: string, rel: string): Promise<string> {
  const full = join(root, rel);
  const info = await lstat(full).catch((err: unknown) => {
    if (err instanceof Error) {
      return null;
    }
    throw err;
  });
  if (info === null) {
    return 'missing';
  }
  if (info.isSymbolicLink()) {
    return `link:${await readlink(full)}`;
  }
  if (info.isFile()) {
    return `file:${createHash('sha256').update(await readFile(full)).digest('hex')}`;
  }
  if (!info.isDirectory()) {
    return 'other';
  }
  const hash = createHash('sha256');
  for (const name of (await readdir(full)).sort()) {
    hash.update(`${name}\0${await hashEntry(full, name)}\0`);
  }
  return `dir:${hash.digest('hex')}`;
}

async function protectedPaths(path: string): Promise<Set<string>> {
  const found = new Set<string>();
  const status = (await git(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored'])).split('\0');
  for (const paths of statusPaths(status)) {
    for (const p of paths) {
      if (isProtectedPath(p.replace(/\/$/, '')) || (await isNestedRepo(path, p))) {
        found.add(p);
      }
    }
  }
  for (const file of (await git(path, ['ls-files', '-z'])).split('\0')) {
    if (file !== '' && isProtectedPath(file)) {
      found.add(file);
    }
  }
  return found;
}

export async function protectedSnapshot(path: string): Promise<ProtectedSnapshot> {
  await assertToplevel(path);
  const entries: Record<string, string> = {};
  for (const p of await protectedPaths(path)) {
    entries[p] = await hashEntry(path, p);
  }
  return { head: (await git(path, ['rev-parse', 'HEAD'])).trim(), entries };
}

export async function protectedChanges(path: string, before: ProtectedSnapshot): Promise<string[]> {
  await assertToplevel(path);
  const found = new Set<string>();
  const now = await protectedPaths(path);
  for (const p of new Set([...now, ...Object.keys(before.entries)])) {
    if ((before.entries[p] ?? 'missing') !== (await hashEntry(path, p))) {
      found.add(p);
    }
  }
  const committed = await git(path, ['diff', '--name-only', '-z', '--no-renames', `${before.head}..HEAD`]);
  for (const file of committed.split('\0')) {
    if (file !== '' && isProtectedPath(file)) {
      found.add(file);
    }
  }
  return [...found].sort();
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
    await git(path, ['add', '-A', '--', '.', ...PROTECTED_EXCLUDES]);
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

function branchSlug(name: string): string {
  return name
    .replace(/[đĐ]/g, 'dj')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
}

export function taskBranchName(taskId: number, taskName: string): string {
  const slug = branchSlug(taskName);
  return slug === '' ? `agent/task-${taskId}` : `agent/task-${taskId}-${slug}`;
}

export function cronBranchName(workflowName: string, at: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
  const slug = branchSlug(workflowName);
  return slug === '' ? `agent/cron-${stamp}` : `agent/${slug}-${stamp}`;
}

export async function startTaskBranch(path: string, baseBranch: string, branch: string): Promise<void> {
  await assertToplevel(path);
  try {
    if ((await gitOrNull(path, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])) !== null) {
      await git(path, ['switch', branch]);
    } else {
      await git(path, ['switch', '-c', branch, baseBranch]);
    }
  } catch (err) {
    throw gitError(err);
  }
}

export async function switchBranch(path: string, branch: string): Promise<void> {
  await assertToplevel(path);
  try {
    await git(path, ['switch', branch]);
  } catch (err) {
    throw gitError(err);
  }
}

export async function commitIfChanged(path: string, message: string): Promise<string | null> {
  return (await hasChanges(path)) ? commitAll(path, message) : null;
}

export async function pushBranch(path: string, branch: string): Promise<void> {
  await assertToplevel(path);
  try {
    await git(path, ['push', '-u', 'origin', `refs/heads/${branch}:refs/heads/${branch}`]);
  } catch (err) {
    throw gitError(err);
  }
}

async function gh(cwd: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('gh', args, { cwd, env: cleanEnv(), maxBuffer: 16 * 1024 * 1024 });
    return stdout.trim();
  } catch (err) {
    throw gitError(err);
  }
}

export async function openPullRequest(path: string, baseBranch: string, branch: string, title: string, body: string, draft = false): Promise<string> {
  await assertToplevel(path);
  const existing = await gh(path, ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'url', '--jq', '.[0].url // ""']);
  if (existing !== '') {
    return existing;
  }
  const out = await gh(path, ['pr', 'create', '--base', baseBranch, '--head', branch, '--title', title, '--body', body, ...(draft ? ['--draft'] : [])]);
  return out.split('\n').at(-1) ?? out;
}

export async function pullRequestState(path: string, url: string): Promise<'OPEN' | 'MERGED' | 'CLOSED'> {
  const state = await gh(path, ['pr', 'view', url, '--json', 'state', '--jq', '.state']);
  if (state !== 'OPEN' && state !== 'MERGED' && state !== 'CLOSED') {
    throw new Error(`unknown pull request state "${state}" for ${url}`);
  }
  return state;
}

export async function writeReport(root: string, relativePath: string, text: string): Promise<void> {
  const path = join(root, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}
