import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFile, mkdir, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

const execFileAsync = promisify(execFile);

const EXCLUDE_LINE = '.agent-worktrees/';
const MAX_OUTPUT = 4000;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 });
  return stdout;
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

export async function prepareWorktree(
  repoPath: string,
  baseBranch: string,
  pmTaskId: number,
): Promise<{ path: string; branch: string }> {
  const branch = `agent/task-${pmTaskId}`;
  const path = join(repoPath, '.agent-worktrees', `task-${pmTaskId}`);
  await ensureExcluded(repoPath);
  if (await isRegistered(repoPath, path)) return { path, branch };
  const add = async (): Promise<void> => {
    const args = (await branchExists(repoPath, branch))
      ? ['worktree', 'add', path, branch]
      : ['worktree', 'add', '-b', branch, path, baseBranch];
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
  return (await git(path, ['status', '--porcelain'])).trim().length > 0;
}

export function runCheck(
  path: string,
  command: string | null,
  timeoutMs: number,
): Promise<{ ok: boolean; output: string }> {
  if (command === null) return Promise.resolve({ ok: true, output: 'bez provere' });
  return new Promise((resolvePromise) => {
    const child = spawn('bash', ['-lc', command], {
      cwd: path,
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
      finish(false, `\ntimeout posle ${timeoutMs} ms (timeout)\n`);
    }, timeoutMs);
    child.on('error', (err) => finish(false, `\n${err.message}\n`));
    child.on('close', (code) => {
      if (!timedOut) finish(code === 0);
    });
  });
}

export async function commitAll(path: string, message: string): Promise<string> {
  try {
    await git(path, ['add', '-A']);
    await git(path, ['commit', '-m', message]);
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    throw new Error((e.stderr?.trim() || e.stdout?.trim() || e.message || 'git commit failed'));
  }
  return (await git(path, ['rev-parse', 'HEAD'])).trim();
}
