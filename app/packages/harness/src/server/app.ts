import { existsSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { EventEmitter } from 'node:events';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { AGENT_MODES, isEffort, isModel, type Project, type Run, type RunEvent } from '@harness/shared';
import type { AgentInput, LaneInput, Store, WorkflowInput } from '../db/store.js';
import type { PmClient } from '../pm/client.js';
import { findCatalogPage } from '../catalog/findPage.js';
import { initRepo, repoStatus } from '../git/workspace.js';
import { validateWorkflow } from '../workflow/validate.js';
import { isValidCron } from '../scheduler/cronDue.js';
import type { Scheduler } from '../orchestrator/scheduler.js';
import type { CatalogSync } from '../catalog/sync.js';

export interface ServerDeps {
  store: Store;
  pm: PmClient;
  scheduler: Pick<Scheduler, 'tick' | 'runNow'>;
  events: EventEmitter;
  staticDir: string | null;
  catalogDir?: string | null;
  catalogSync?: Pick<CatalogSync, 'start' | 'job'> | null;
  port: number;
  extraHosts?: string[];
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const SSE_POLL_MS = 500;
const SSE_PING_MS = 15_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const bad = (message: string): HttpError => new HttpError(400, message);

type Body = Record<string, unknown>;

const asBody = (raw: unknown): Body => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw bad('The request body must be a JSON object.');
  }
  return raw as Body;
};

const isId = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0;

const text = (b: Body, field: string): string => {
  const v = b[field];
  if (typeof v !== 'string' || v.trim() === '') {
    throw bad(`Field "${field}" is required.`);
  }
  return v.trim();
};

const id = (b: Body, field: string): number => {
  const v = b[field];
  if (!isId(v)) {
    throw bad(`Field "${field}" must be a positive whole number.`);
  }
  return v;
};

const paramId = (raw: string): number => {
  const n = Number(raw);
  if (!isId(n)) {
    throw bad('Invalid identifier.');
  }
  return n;
};

function parseProject(raw: unknown): Project {
  const b = asBody(raw);
  const repoPath = text(b, 'repoPath');
  if (!isAbsolute(repoPath)) {
    throw bad('The project path must be absolute, e.g. /home/user/projects/name. A Git URL is not allowed.');
  }
  if (!existsSync(repoPath) || !statSync(repoPath).isDirectory()) {
    throw bad('The project path does not exist or is not a directory.');
  }
  const check = b.checkCommand;
  if (check !== null && check !== undefined && typeof check !== 'string') {
    throw bad('Field "checkCommand" must be text or null.');
  }
  return {
    pmProjectId: id(b, 'pmProjectId'),
    name: text(b, 'name'),
    repoPath,
    baseBranch: text(b, 'baseBranch'),
    checkCommand: typeof check === 'string' && check.trim() !== '' ? check.trim() : null,
    inProgressListName: '',
    inReviewListName: '',
    inProgressListId: id(b, 'inProgressListId'),
    inReviewListId: id(b, 'inReviewListId'),
    blockedListId: b.blockedListId === undefined || b.blockedListId === null ? null : id(b, 'blockedListId'),
  };
}

function parseLane(raw: unknown): Omit<LaneInput, 'id'> {
  const b = asBody(raw);
  const source = b.source ?? 'pm_list';
  if (source !== 'pm_list' && source !== 'cron') {
    throw bad('Source must be pm_list or cron.');
  }
  const optionalText = (key: string): string | null => {
    const v = b[key];
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
  };
  if (b.enabled !== undefined && typeof b.enabled !== 'boolean') {
    throw bad('Field "enabled" must be true or false.');
  }
  return {
    pmProjectId: id(b, 'pmProjectId'),
    name: text(b, 'name'),
    enabled: b.enabled === true,
    workflowId: id(b, 'workflowId'),
    source,
    pmTaskListId: source === 'cron' || b.pmTaskListId === undefined || b.pmTaskListId === null ? null : id(b, 'pmTaskListId'),
    cron: source === 'cron' ? optionalText('cron') : null,
    cronInstructions: source === 'cron' ? optionalText('cronInstructions') : null,
  };
}

function parseAgent(raw: unknown): Omit<AgentInput, 'id'> {
  const b = asBody(raw);
  if (!isModel(b.model)) {
    throw bad('Field "model" must be opus, sonnet or haiku.');
  }
  if (!isEffort(b.effort)) {
    throw bad('Field "effort" must be low, medium, high, xhigh or max.');
  }
  const mode = b.mode;
  if (typeof mode !== 'string' || !(AGENT_MODES as readonly string[]).includes(mode)) {
    throw bad('Field "mode" must be read or write.');
  }
  if (b.skill !== undefined && b.skill !== null && typeof b.skill !== 'string') {
    throw bad('Field "skill" must be text or null.');
  }
  return {
    name: text(b, 'name'),
    instructions: text(b, 'instructions'),
    model: b.model,
    effort: b.effort,
    skill: typeof b.skill === 'string' && b.skill.trim() !== '' ? b.skill.trim() : null,
    mode: mode as AgentInput['mode'],
  };
}

function position(o: Body): number {
  const v = o.position;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw bad('Step field "position" must be a whole number, 0 or more.');
  }
  return v;
}

function parseWorkflow(raw: unknown): Omit<WorkflowInput, 'id'> {
  const b = asBody(raw);
  if (!Array.isArray(b.steps)) {
    throw bad('Field "steps" must be a list.');
  }
  const flag = (o: Body, key: string): boolean => {
    if (typeof o[key] !== 'boolean') {
      throw bad(`Step field "${key}" must be true or false.`);
    }
    return o[key] as boolean;
  };
  const steps = b.steps.map((item: unknown) => {
    const o = asBody(item);
    return {
      position: position(o),
      agentId: id(o, 'agentId'),
      inLoop: flag(o, 'inLoop'),
      isGate: flag(o, 'isGate'),
      postComment: flag(o, 'postComment'),
      saveReport: flag(o, 'saveReport'),
    };
  });
  if (new Set(steps.map((s) => s.position)).size !== steps.length) {
    throw bad('Two steps have the same position.');
  }
  return { pmProjectId: id(b, 'pmProjectId'), name: text(b, 'name'), maxLoops: b.maxLoops === undefined ? 3 : (b.maxLoops as number), steps };
}

function parseSettings(raw: unknown): { workingHours?: { start: string; end: string } | null } {
  const b = asBody(raw);
  if ('pausedUntil' in b) {
    throw bad('Field "pausedUntil" is read only.');
  }
  if ('enabled' in b) {
    throw bad('The agent is turned on per project, not globally.');
  }
  const out: { workingHours?: { start: string; end: string } | null } = {};
  if ('workingHours' in b) {
    const w = b.workingHours;
    if (w === null) out.workingHours = null;
    else {
      const o = asBody(w);
      if (typeof o.start !== 'string' || typeof o.end !== 'string' || !HHMM.test(o.start) || !HHMM.test(o.end)) {
        throw bad('Working hours must have a start and an end in HH:MM format.');
      }
      out.workingHours = { start: o.start, end: o.end };
    }
  }
  return out;
}

const sseEvent = (e: RunEvent): string => `id: ${e.seq}\nevent: run-event\ndata: ${JSON.stringify(e)}\n\n`;

function streamRun(req: FastifyRequest, reply: FastifyReply, deps: ServerDeps, run: Run): void {
  const { store, events } = deps;
  const query = (req.query as { after?: string }).after;
  const header = req.headers['last-event-id'];
  const from = Number(typeof header === 'string' && header !== '' ? header : query);
  let last = Number.isInteger(from) && from > 0 ? from : 0;

  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  raw.flushHeaders();
  let closed = false;
  let buffer: RunEvent[] | null = [];
  const send = (e: RunEvent): void => {
    if (closed || e.seq <= last) return;
    last = e.seq;
    raw.write(sseEvent(e));
  };
  const onEvent = (e: RunEvent): void => {
    if (e.runId !== run.id) return;
    if (buffer) buffer.push(e);
    else send(e);
  };
  const timers: NodeJS.Timeout[] = [];
  const cleanup = (): void => {
    if (closed) return;
    closed = true;
    events.off('run-event', onEvent);
    for (const t of timers) clearInterval(t);
  };
  const finishIfDone = (): void => {
    if (closed) return;
    try {
      if (store.getRun(run.id)?.status === 'running') return;
      for (const e of store.eventsAfter(run.id, last)) send(e);
      raw.write('event: end\ndata: {}\n\n');
    } catch (err) {
      console.error(`SSE stream for run ${run.id} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    cleanup();
    raw.end();
  };

  events.on('run-event', onEvent);
  raw.on('close', cleanup);
  for (const e of store.eventsAfter(run.id, last)) send(e);
  for (const e of buffer) send(e);
  buffer = null;
  finishIfDone();
  if (closed) return;
  timers.push(setInterval(finishIfDone, SSE_POLL_MS));
  timers.push(setInterval(() => raw.write(': ping\n\n'), SSE_PING_MS));
}

export function buildServer(deps: ServerDeps): FastifyInstance {
  const { store, pm } = deps;
  const app = Fastify({ forceCloseConnections: true });

  const currentPort = (): number => {
    const addr = app.server.address();
    return deps.port === 0 && addr && typeof addr === 'object' ? addr.port : deps.port;
  };
  app.addHook('onRequest', async (req, reply) => {
    const port = currentPort();
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`, ...(deps.extraHosts ?? [])];
    if (!hosts.includes(req.headers.host ?? '')) {
      return reply.status(403).send({ error: 'Forbidden host.' });
    }
    const origin = req.headers.origin;
    if (origin !== undefined && req.method !== 'GET' && req.method !== 'HEAD') {
      if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) {
        return reply.status(403).send({ error: 'Forbidden request origin.' });
      }
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send({ error: 'Invalid request.' });
    }
    app.log.error(err);
    return reply.status(500).send({ error: 'Server error.' });
  });

  app.get('/api/runs', async (req) => {
    const limit = Number((req.query as { limit?: string }).limit);
    return store.listRuns(Number.isInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 100);
  });

  const requireRun = (raw: string): Run => {
    const run = store.getRun(paramId(raw));
    if (!run) {
      throw new HttpError(404, 'Run does not exist.');
    }
    return run;
  };

  app.get('/api/runs/:id', async (req) => requireRun((req.params as { id: string }).id));

  app.post('/api/runs/:id/stop', async (req) => {
    const run = requireRun((req.params as { id: string }).id);
    if (run.status !== 'running') {
      throw new HttpError(409, 'Run is not active.');
    }
    store.requestCancel(run.id);
    return { ok: true };
  });

  app.get('/api/runs/:id/events', (req, reply) => {
    streamRun(req, reply, deps, requireRun((req.params as { id: string }).id));
  });

  const pmCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      throw new HttpError(502, `PM is unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const withStatusLists = async (p: Project): Promise<Project> => {
    if (p.inProgressListId === p.inReviewListId) {
      throw bad('The In Progress and In Review lists must be different.');
    }
    const repo = await repoStatus(p.repoPath, p.baseBranch);
    if (repo.state === 'notGit') {
      throw bad('The project path is not a git repository. Initialize it in the project wizard.');
    }
    if (repo.state === 'noBranch') {
      throw bad(`The git repository has no branch "${p.baseBranch}".`);
    }
    const lists = await pmCall(() => pm.listTaskLists(p.pmProjectId));
    const pick = (listId: number | null, label: string): string => {
      const list = lists.find((l) => l.id === listId);
      if (!list) {
        throw bad(`The ${label} list does not exist in the PM project.`);
      }
      if (list.finishedTask) {
        throw bad(`List "${list.name}" is the finished tasks list and cannot be the ${label} list.`);
      }
      return list.name;
    };
    if (p.blockedListId !== null && p.blockedListId !== undefined && !lists.some((l) => l.id === p.blockedListId)) {
      throw bad('The Blocked list does not exist in the PM project.');
    }
    return { ...p, inProgressListName: pick(p.inProgressListId, 'In Progress'), inReviewListName: pick(p.inReviewListId, 'In Review') };
  };

  app.get('/api/projects', async () => store.listProjects());
  app.get('/api/projects/:id/catalog', async (req) => {
    const project = store.getProject(Number((req.params as { id: string }).id));
    const page = project && deps.catalogDir ? findCatalogPage(deps.catalogDir, project.repoPath) : null;
    if (page === null) {
      throw new HttpError(404, 'Project is not in the catalog.');
    }
    return page;
  });
  app.put('/api/projects', async (req) => {
    const list = Array.isArray(req.body) ? req.body : [req.body];
    const parsed = list.map(parseProject);
    const projects: Project[] = [];
    for (const p of parsed) projects.push(await withStatusLists(p));
    const fresh = projects.filter((p) => store.getProject(p.pmProjectId) === null);
    for (const p of projects) store.upsertProject(p);
    for (const p of fresh) {
      if (deps.catalogSync && !(deps.catalogDir && findCatalogPage(deps.catalogDir, p.repoPath))) {
        try {
          deps.catalogSync.start(p);
        } catch (err) {
          app.log.warn(err instanceof Error ? err.message : String(err));
        }
      }
    }
    return Array.isArray(req.body) ? projects : projects[0];
  });

  const knownProject = (raw: string): Project => {
    const project = store.getProject(paramId(raw));
    if (!project) {
      throw new HttpError(404, 'Project is not set up.');
    }
    return project;
  };
  app.get('/api/projects/:id/catalog/job', async (req) => {
    const project = knownProject((req.params as { id: string }).id);
    return deps.catalogSync?.job(project.pmProjectId) ?? null;
  });
  app.post('/api/projects/:id/catalog/sync', async (req, reply) => {
    const project = knownProject((req.params as { id: string }).id);
    if (!deps.catalogSync) {
      throw new HttpError(503, 'Catalog sync is not available.');
    }
    try {
      return reply.status(202).send(deps.catalogSync.start(project));
    } catch (err) {
      throw new HttpError(409, err instanceof Error ? err.message : 'Catalog sync refused.');
    }
  });

  app.put('/api/projects/:id/enabled', async (req) => {
    const projectId = paramId((req.params as { id: string }).id);
    if (!store.getProject(projectId)) {
      throw new HttpError(404, 'Project is not set up.');
    }
    const enabled = asBody(req.body).enabled;
    if (typeof enabled !== 'boolean') {
      throw bad('Field "enabled" must be true or false.');
    }
    store.setProjectEnabled(projectId, enabled);
    if (enabled) {
      void deps.scheduler.tick().catch((err: unknown) => app.log.error(err));
    }
    return store.getProject(projectId);
  });

  const validateLane = async (lane: Omit<LaneInput, 'id'>): Promise<void> => {
    const project = store.getProject(lane.pmProjectId);
    if (!project) {
      throw bad('The project for this agent list is not set up.');
    }
    const workflow = store.getWorkflow(lane.workflowId);
    if (!workflow || workflow.pmProjectId !== lane.pmProjectId) {
      throw bad('The workflow does not exist in this project.');
    }
    if (lane.source === 'pm_list' && lane.pmTaskListId === null) {
      throw bad('A PM list agent needs a PM task list.');
    }
    if (lane.source === 'cron') {
      if (lane.cron === null || !isValidCron(lane.cron)) {
        throw bad('The cron expression is invalid.');
      }
      if (lane.cronInstructions === null) {
        throw bad('A cron agent needs instructions.');
      }
    }
  };

  const ensureFreeList = (pmTaskListId: number | null, selfId: number | null): void => {
    if (pmTaskListId !== null && store.listLanes().some((l) => l.pmTaskListId === pmTaskListId && l.id !== selfId)) {
      throw new HttpError(409, 'This list is already an agent list.');
    }
  };

  app.get('/api/lanes', async () => store.listLanes());
  app.post('/api/lanes', async (req, reply) => {
    const lane = parseLane(req.body);
    await validateLane(lane);
    ensureFreeList(lane.pmTaskListId, null);
    return reply.status(201).send(store.saveLane(lane));
  });
  app.put('/api/lanes/:id', async (req) => {
    const laneId = paramId((req.params as { id: string }).id);
    const existing = store.listLanes().find((l) => l.id === laneId);
    if (!existing) {
      throw new HttpError(404, 'Agent list does not exist.');
    }
    const lane = parseLane({ ...existing, ...asBody(req.body) });
    await validateLane(lane);
    ensureFreeList(lane.pmTaskListId, laneId);
    return store.saveLane({ ...lane, id: laneId });
  });
  app.delete('/api/lanes/:id', async (req, reply) => {
    const laneId = paramId((req.params as { id: string }).id);
    if (!store.listLanes().some((l) => l.id === laneId)) {
      throw new HttpError(404, 'Agent list does not exist.');
    }
    if (store.runningRunForLane(laneId)) {
      throw new HttpError(409, 'The agent is working on a task from this list right now.');
    }
    store.deleteLane(laneId);
    return reply.status(204).send();
  });

  app.get('/api/lanes/:id/ledger', async (req) => {
    const laneId = paramId((req.params as { id: string }).id);
    if (!store.listLanes().some((l) => l.id === laneId)) {
      throw new HttpError(404, 'Agent list does not exist.');
    }
    const limit = Number((req.query as { limit?: string }).limit);
    return store.listLedger(laneId, Number.isInteger(limit) && limit > 0 ? Math.min(limit, 500) : 100);
  });
  app.post('/api/lanes/:id/run', async (req, reply) => {
    const result = deps.scheduler.runNow(paramId((req.params as { id: string }).id));
    if (result === 'missing') {
      throw new HttpError(404, 'Agent list does not exist.');
    }
    if (result === 'busy') {
      throw new HttpError(409, 'This agent list is already running or its project is busy.');
    }
    return reply.status(202).send({ ok: true });
  });

  const workflowError = (w: Omit<WorkflowInput, 'id'>, agents = store.listAgents()): void => {
    if (!store.getProject(w.pmProjectId)) {
      throw bad('The project for this workflow is not set up.');
    }
    const message = validateWorkflow(w.steps, w.maxLoops, agents);
    if (message !== null) {
      throw bad(`Invalid workflow: ${message}.`);
    }
  };

  app.get('/api/agents', async () => store.listAgents());
  app.post('/api/agents', async (req, reply) => reply.status(201).send(store.saveAgent(parseAgent(req.body))));
  app.put('/api/agents/:id', async (req) => {
    const agentId = paramId((req.params as { id: string }).id);
    if (!store.getAgent(agentId)) {
      throw new HttpError(404, 'Agent does not exist.');
    }
    const agent = { ...parseAgent(req.body), id: agentId };
    const agents = store.listAgents().map((a) => (a.id === agentId ? agent : a));
    for (const w of store.listWorkflows().filter((x) => x.steps.some((s) => s.agentId === agentId))) {
      const message = validateWorkflow(w.steps, w.maxLoops, agents);
      if (message !== null) {
        throw bad(`Workflow "${w.name}" would become invalid: ${message}.`);
      }
    }
    return store.saveAgent(agent);
  });
  app.delete('/api/agents/:id', async (req, reply) => {
    const agentId = paramId((req.params as { id: string }).id);
    if (!store.getAgent(agentId)) {
      throw new HttpError(404, 'Agent does not exist.');
    }
    if (store.listWorkflows().some((w) => w.steps.some((s) => s.agentId === agentId))) {
      throw new HttpError(409, 'The agent is used by a workflow step.');
    }
    store.deleteAgent(agentId);
    return reply.status(204).send();
  });

  app.get('/api/projects/:id/workflows', async (req) => store.listWorkflows(paramId((req.params as { id: string }).id)));
  app.post('/api/workflows', async (req, reply) => {
    const workflow = parseWorkflow(req.body);
    workflowError(workflow);
    return reply.status(201).send(store.saveWorkflow(workflow));
  });
  app.put('/api/workflows/:id', async (req) => {
    const workflowId = paramId((req.params as { id: string }).id);
    const existing = store.getWorkflow(workflowId);
    if (!existing) {
      throw new HttpError(404, 'Workflow does not exist.');
    }
    const workflow = parseWorkflow(req.body);
    if (workflow.pmProjectId !== existing.pmProjectId && store.listLanes().some((l) => l.workflowId === workflowId)) {
      throw bad('The project of a workflow used by an agent list cannot change.');
    }
    workflowError(workflow);
    return store.saveWorkflow({ ...workflow, id: workflowId });
  });
  app.delete('/api/workflows/:id', async (req, reply) => {
    const workflowId = paramId((req.params as { id: string }).id);
    if (!store.getWorkflow(workflowId)) {
      throw new HttpError(404, 'Workflow does not exist.');
    }
    if (store.listLanes().some((l) => l.workflowId === workflowId)) {
      throw new HttpError(409, 'The workflow is used by an agent list.');
    }
    store.deleteWorkflow(workflowId);
    return reply.status(204).send();
  });

  const absolutePath = (raw: unknown): string => {
    if (typeof raw !== 'string' || !isAbsolute(raw.trim())) {
      throw bad('The path must be absolute, e.g. /home/user/projects/name.');
    }
    return raw.trim();
  };
  const branchName = (raw: unknown): string => {
    if (typeof raw !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(raw) || raw.startsWith('-')) {
      throw bad('Invalid branch name.');
    }
    return raw;
  };
  app.get('/api/repo-status', async (req) => {
    const q = req.query as { path?: unknown; branch?: unknown };
    return repoStatus(absolutePath(q.path), branchName(q.branch));
  });
  app.post('/api/repo-init', async (req) => {
    const b = asBody(req.body);
    const path = absolutePath(b.path);
    const branch = branchName(b.baseBranch);
    const remote = typeof b.remoteUrl === 'string' && b.remoteUrl.trim() !== '' ? b.remoteUrl.trim() : null;
    try {
      await initRepo(path, branch, remote);
    } catch (err) {
      throw bad(err instanceof Error ? err.message : 'git init failed');
    }
    return repoStatus(path, branch);
  });

  app.get('/api/pm/projects', async () => pmCall(() => pm.listProjects()));
  app.get('/api/pm/projects/:id/lists', async (req) => {
    const projectId = paramId((req.params as { id: string }).id);
    return pmCall(() => pm.listTaskLists(projectId));
  });

  const readSettings = () => ({
    workingHours: store.getSetting<{ start: string; end: string } | null>('workingHours', null),
    pausedUntil: store.getSetting<number | null>('pausedUntil', null),
  });
  app.get('/api/settings', async () => readSettings());
  app.put('/api/settings', async (req) => {
    const patch = parseSettings(req.body);
    if (patch.workingHours !== undefined) store.setSetting('workingHours', patch.workingHours);
    return readSettings();
  });

  app.get('/api/blocks', async () => store.listBlocks());
  app.delete('/api/blocks/:pmTaskId', async (req, reply) => {
    const pmTaskId = paramId((req.params as { pmTaskId: string }).pmTaskId);
    const block = store.listBlocks().find((b) => b.pmTaskId === pmTaskId);
    const run = block ? store.getRun(block.runId) : null;
    const lane = run ? store.listLanes().find((l) => l.id === run.laneId) : undefined;
    const project = lane ? store.getProject(lane.pmProjectId) : null;
    const laneList = lane?.pmTaskListId ?? null;
    if (laneList !== null && project?.blockedListId) {
      await pmCall(() => pm.moveTask(pmTaskId, laneList));
    }
    store.unblock(pmTaskId);
    return reply.status(204).send();
  });

  const staticDir = deps.staticDir;
  if (staticDir !== null && existsSync(staticDir)) {
    void app.register(fastifyStatic, { root: staticDir });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url.startsWith('/api')) {
        return reply.status(404).send({ error: 'Not found.' });
      }
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'Not found.' }));
  }

  return app;
}
