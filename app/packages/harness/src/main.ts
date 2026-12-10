import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunEvent } from '@harness/shared';
import { loadConfig } from './config.js';
import { openStore } from './db/store.js';
import { commitIfChanged, currentBranch, ensureGitignoreLine, hasChanges, headCommit, openPullRequest, protectedChanges, protectedSnapshot, pullRequestState, pushBranch, runCheck, startTaskBranch, switchBranch, writeReport } from './git/workspace.js';
import { Scheduler, recoverLostRuns } from './orchestrator/scheduler.js';
import type { Deps } from './orchestrator/runLane.js';
import { createMcpPmClient } from './pm/mcpClient.js';
import { runClaude } from './runner/spawnClaude.js';
import { buildServer } from './server/app.js';
import { CatalogSync } from './catalog/sync.js';
import { findCatalogPage } from './catalog/findPage.js';

const SCHEDULER_STOP_CAP_MS = 8_000;
const CANCEL_GRACE_MS = 6_000;
const HARD_EXIT_MS = 17_000;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const dataDir = join(repoRoot, 'data');
const staticDir = join(repoRoot, 'app/packages/monitor/dist');
const catalogDir = join(repoRoot, 'catalog/project_docs/project_catalog');

const withCap = (promise: Promise<unknown>, ms: number): Promise<void> =>
  new Promise((done) => {
    const timer = setTimeout(done, ms);
    void promise.finally(() => {
      clearTimeout(timer);
      done();
    });
  });

async function main(): Promise<void> {
  mkdirSync(dataDir, { recursive: true });
  const config = loadConfig(dataDir);
  const store = openStore(join(dataDir, 'harness.db'));
  const pm = createMcpPmClient(config.pmUrl, config.pmToken);
  const events = new EventEmitter();

  const deps: Deps = {
    store,
    pm,
    runClaude,
    git: { currentBranch, hasChanges, protectedSnapshot, protectedChanges, runCheck, commitIfChanged, ensureGitignoreLine, headCommit, startTaskBranch, switchBranch, pushBranch, openPullRequest, pullRequestState, writeReport },
    config,
    now: () => new Date(),
    onEvent: (e: RunEvent) => events.emit('run-event', e),
  };

  const recovered = await recoverLostRuns(deps);
  if (recovered > 0) console.log(`oporavljeno izgubljenih runova: ${recovered}`);

  const scheduler = new Scheduler(deps);
  scheduler.start();

  const catalogSync = new CatalogSync({ store, runClaude, claudeBin: config.claudeBin, cwd: repoRoot, projectsRoot: dirname(repoRoot), pageExists: (path) => findCatalogPage(catalogDir, path) !== null, now: () => new Date() });

  const server = buildServer({ store, pm, scheduler, events, staticDir, catalogDir, catalogSync, port: config.port });
  await server.listen({ host: '127.0.0.1', port: config.port });
  console.log(`harness listening on http://127.0.0.1:${config.port}`);

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    setTimeout(() => process.exit(0), HARD_EXIT_MS).unref();
    console.log(`${signal}: shutting down`);
    catalogSync.stop();
    const stopped = scheduler.stop();
    await withCap(stopped, SCHEDULER_STOP_CAP_MS);
    const running = store.runningRuns();
    for (const run of running) store.requestCancel(run.id, 'shutdown');
    if (running.length > 0) await withCap(stopped, CANCEL_GRACE_MS);
    await server.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
