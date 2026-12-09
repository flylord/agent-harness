import { basename, dirname, resolve } from 'node:path';
import type { CatalogJob, Project } from '@harness/shared';
import type { Store } from '../db/store.js';
import type { runClaude } from '../runner/spawnClaude.js';

export const CATALOG_TIMEOUT_MS = 900_000;

const SYSTEM_APPEND = [
  'You run unattended. Nobody will answer questions or approve proposals.',
  'Human approved in advance the update in step 4 of the project-catalog skill, under this rule:',
  'change only statements in the manual sections that are outdated by the project as it is now, add what is missing, and keep the rest of the text as Human wrote it.',
  'Always write the page, even for a project with little or no code or documentation: then say in each section what is missing.',
  'Never run git commit or git push. Never use SSH.',
].join('\n');

export function buildCatalogArgs(folder: string): string[] {
  return [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', 'sonnet',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Bash,Read,Edit,Write,Glob,Grep,Skill',
    '--disallowedTools', 'Bash(git commit:*),Bash(git push:*),Bash(ssh:*),Bash(scp:*),Bash(rsync:*)',
    '--append-system-prompt', SYSTEM_APPEND,
    '--', `/project-catalog ${folder}`,
  ];
}

export interface CatalogSyncDeps {
  store: Store;
  runClaude: typeof runClaude;
  claudeBin: string;
  cwd: string;
  projectsRoot: string;
  pageExists: (repoPath: string) => boolean;
  now: () => Date;
}

export class CatalogSync {
  private stopping = false;

  constructor(private readonly deps: CatalogSyncDeps) {
    deps.store.failRunningCatalogJobs('service restarted');
  }

  job(pmProjectId: number): CatalogJob | null {
    return this.deps.store.getCatalogJob(pmProjectId);
  }

  start(project: Project): CatalogJob {
    const { store, now } = this.deps;
    if (store.getCatalogJob(project.pmProjectId)?.status === 'running') {
      throw new Error('A catalog sync is already running for this project.');
    }
    const repo = resolve(project.repoPath);
    if (dirname(repo) !== resolve(this.deps.projectsRoot)) {
      throw new Error(`The catalog covers only folders directly in ${this.deps.projectsRoot}.`);
    }
    const job: CatalogJob = { pmProjectId: project.pmProjectId, status: 'running', startedAt: now().toISOString(), finishedAt: null, error: null };
    store.saveCatalogJob(job);
    void this.run(job, basename(repo), project.repoPath);
    return job;
  }

  stop(): void {
    this.stopping = true;
  }

  private async run(job: CatalogJob, folder: string, repoPath: string): Promise<void> {
    const { store, now } = this.deps;
    let error: string | null = null;
    let lastMessage = '';
    try {
      const outcome = await this.deps.runClaude({
        bin: this.deps.claudeBin,
        cwd: this.deps.cwd,
        args: buildCatalogArgs(folder),
        timeoutMs: CATALOG_TIMEOUT_MS,
        onEvent: (e) => {
          if (e.kind === 'result' || e.kind === 'assistant') {
            lastMessage = e.text;
          }
        },
        shouldCancel: () => this.stopping,
      });
      if (outcome.status !== 'succeeded') {
        error = outcome.error ?? `catalog sync ${outcome.status}`;
      } else if (!this.deps.pageExists(repoPath)) {
        error = `The agent finished but wrote no catalog page. Last message: ${lastMessage.trim().slice(0, 500) || 'none'}`;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    store.saveCatalogJob({ ...job, status: error === null ? 'succeeded' : 'failed', finishedAt: now().toISOString(), error });
  }
}
