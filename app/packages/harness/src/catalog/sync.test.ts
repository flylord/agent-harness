import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@harness/shared';
import { openStore, type Store } from '../db/store.js';
import type { Outcome } from '../runner/parseClaude.js';
import type { RunClaudeOptions } from '../runner/spawnClaude.js';
import { buildCatalogArgs, CatalogSync } from './sync.js';

const project: Project = {
  pmProjectId: 40, name: 'Test', repoPath: '/home/u/projects/temp', baseBranch: 'master', checkCommand: null,
  inProgressListName: '', inReviewListName: '', inProgressListId: 1, inReviewListId: 2, blockedListId: null, enabled: false,
};

let store: Store;
let calls: RunClaudeOptions[];
let pageExists: boolean;
let finish: (o: Outcome) => void;
const ok: Outcome = { status: 'succeeded', error: null, costUsd: 0.1, resetsAt: null, sessionId: 's' };

function sync(): CatalogSync {
  return new CatalogSync({
    store,
    claudeBin: 'claude',
    cwd: '/home/u/projects/agent-harness',
    pageExists: () => pageExists,
    projectsRoot: '/home/u/projects',
    now: () => new Date('2026-12-09T20:00:00Z'),
    runClaude: (o) => {
      calls.push(o);
      return new Promise<Outcome>((r) => {
        finish = r;
      });
    },
  });
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  store = openStore(':memory:');
  calls = [];
  pageExists = true;
});

afterEach(() => undefined);

describe('buildCatalogArgs', () => {
  it('runs the project-catalog skill for the folder name, unattended, with the update rule', () => {
    const args = buildCatalogArgs('temp');
    expect(args.at(-1)).toBe('/project-catalog temp');
    expect(args).toContain('sonnet');
    const append = args[args.indexOf('--append-system-prompt') + 1] ?? '';
    expect(append).toContain('approved in advance');
    expect(append).toContain('outdated');
    expect(append).toContain('Always write the page');
    expect(args[args.indexOf('--disallowedTools') + 1]).toContain('ssh');
  });
});

describe('CatalogSync', () => {
  it('records a running job, then success', async () => {
    const s = sync();
    expect(s.start(project).status).toBe('running');
    expect(calls[0]?.args.at(-1)).toBe('/project-catalog temp');
    expect(calls[0]?.cwd).toBe('/home/u/projects/agent-harness');
    finish(ok);
    await tick();
    expect(s.job(40)).toMatchObject({ status: 'succeeded', error: null, finishedAt: '2026-12-09T20:00:00.000Z' });
  });

  it('fails when no page was written and keeps the last agent message', async () => {
    pageExists = false;
    const s = sync();
    s.start(project);
    calls[0]?.onEvent({ kind: 'result', text: 'Nothing to document.', raw: {} });
    finish(ok);
    await tick();
    expect(s.job(40)?.status).toBe('failed');
    expect(s.job(40)?.error).toContain('no catalog page');
    expect(s.job(40)?.error).toContain('Nothing to document.');
  });

  it('records the error of a failed run', async () => {
    const s = sync();
    s.start(project);
    finish({ ...ok, status: 'failed', error: 'boom' });
    await tick();
    expect(s.job(40)).toMatchObject({ status: 'failed', error: 'boom' });
  });

  it('refuses a second job while one runs and a project outside the projects folder', () => {
    const s = sync();
    s.start(project);
    expect(() => s.start(project)).toThrow('already');
    expect(() => s.start({ ...project, pmProjectId: 41, repoPath: '/srv/x' })).toThrow('/home/u/projects');
    expect(calls).toHaveLength(1);
  });

  it('marks a job left running by a restart as failed', () => {
    store.saveCatalogJob({ pmProjectId: 40, status: 'running', startedAt: 'x', finishedAt: null, error: null });
    sync();
    expect(store.getCatalogJob(40)).toMatchObject({ status: 'failed', error: 'service restarted' });
  });
});
