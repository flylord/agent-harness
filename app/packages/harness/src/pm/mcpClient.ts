import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { PmClient, PmComment, PmTask, PmTaskList } from './client.js';

const MAX_COMMENT = 5000;
const REPO_HOSTS: Record<string, string> = { github: 'github.com', gitlab: 'gitlab.com', bitbucket: 'bitbucket.org' };

function repoUrl(provider: unknown, path: unknown): string | null {
  const host = typeof provider === 'string' ? REPO_HOSTS[provider] : undefined;
  if (host === undefined || typeof path !== 'string' || path.trim() === '') {
    return null;
  }
  return `https://${host}/${path.trim().replace(/\.git$/, '')}.git`;
}

export type ToolCaller = (name: string, args: Record<string, unknown>) => Promise<unknown>;
export type RawToolCaller = (name: string, args: Record<string, unknown>) => Promise<unknown>;

interface RawToolResult {
  isError?: boolean;
  content?: { type: string; text?: string }[];
}

type Obj = Record<string, unknown>;

export function createMcpCaller(raw: RawToolCaller): ToolCaller {
  return async (name, args) => {
    const result = (await raw(name, args)) as RawToolResult;
    const text = (result.content ?? [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text ?? '')
      .join('\n');
    if (result.isError) throw new Error(text || `PM tool ${name} failed`);
    if (text === '') return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
}

function asArray(value: unknown, what: string): Obj[] {
  if (!Array.isArray(value)) throw new Error(`PM ${what}: expected an array`);
  return value as Obj[];
}

function asObject(value: unknown, what: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`PM ${what}: expected an object`);
  return value as Obj;
}

function num(value: unknown, tool: string, field: string): number {
  if (typeof value !== 'number') throw new Error(`PM ${tool}: field ${field} must be a number`);
  return value;
}

function text(value: unknown, tool: string, field: string): string {
  if (typeof value !== 'string') throw new Error(`PM ${tool}: field ${field} must be a string`);
  return value;
}

function nested(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Obj)[key] : undefined;
}

function str(...candidates: unknown[]): string | undefined {
  return candidates.find((c): c is string => typeof c === 'string' && c !== '');
}

export function createPmClientFromCaller(call: ToolCaller): PmClient {
  return {
    async listProjects() {
      const rows = asArray(await call('list_projects', {}), 'list_projects');
      return rows.map((p) => ({ id: num(p.id, 'list_projects', 'id'), name: text(p.name, 'list_projects', 'name'), repoUrl: repoUrl(p.repoProvider, p.repoPath) }));
    },

    async listTaskLists(projectId) {
      const rows = asArray(await call('list_task_lists', { projectId }), 'list_task_lists');
      return rows.map(
        (l): PmTaskList => ({
          id: num(l.id, 'list_task_lists', 'id'),
          name: text(l.name, 'list_task_lists', 'name'),
          finishedTask: l.finishedTask === true,
          tasks: asArray(l.tasks ?? [], 'list_task_lists tasks').map((t) => ({
            id: num(t.id, 'list_task_lists', 'tasks.id'),
            name: text(t.name, 'list_task_lists', 'tasks.name'),
            position: typeof t.position === 'number' ? t.position : 0,
          })),
        }),
      );
    },

    async getTask(id) {
      const t = asObject(await call('get_task', { id }), 'get_task');
      const task: PmTask = {
        id: num(t.id, 'get_task', 'id'),
        name: text(t.name, 'get_task', 'name'),
        description: typeof t.description === 'string' ? t.description : null,
        taskListId: num(t.taskListId ?? nested(t.taskList, 'id'), 'get_task', 'taskListId'),
        projectId: num(nested(t.project, 'id'), 'get_task', 'project.id'),
        predecessorIds: Array.isArray(t.predecessorIds) ? (t.predecessorIds as number[]) : [],
        isFinished: t.isFinished === true,
      };
      return task;
    },

    async listComments(taskId) {
      const rows = asArray(await call('list_comments', { taskId }), 'list_comments');
      return rows
        .map(
          (c): PmComment => ({
            author: str(nested(c.author, 'displayName'), nested(c.author, 'name'), nested(c.createdBy, 'displayName')) ?? 'nepoznat',
            content: str(c.content, c.body) ?? '',
            createdAt: str(c.createdAt) ?? '',
          }),
        )
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    },

    async moveTask(taskId, listId) {
      await call('move_task', { id: listId, taskId });
    },

    async addComment(taskId, content) {
      await call('add_comment', { taskId, content: content.slice(0, MAX_COMMENT) });
    },
  };
}

export interface McpSession {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}

export function createReconnectingCaller(connect: () => Promise<McpSession>): RawToolCaller {
  let session: Promise<McpSession> | undefined;
  const drop = async (dead: Promise<McpSession>) => {
    if (session === dead) session = undefined;
    try {
      await (await dead).close();
    } catch {
      return;
    }
  };
  const attempt = async (name: string, args: Record<string, unknown>) => {
    const current = (session ??= connect());
    try {
      return await (await current).callTool(name, args);
    } catch (err) {
      await drop(current);
      throw err;
    }
  };
  return async (name, args) => {
    try {
      return await attempt(name, args);
    } catch {
      return attempt(name, args);
    }
  };
}

export function createMcpPmClient(url: string, token: string): PmClient {
  const connect = async (): Promise<McpSession> => {
    const client = new Client({ name: 'agent-harness', version: '0.0.1' });
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    return { callTool: (name, args) => client.callTool({ name, arguments: args }), close: () => client.close() };
  };
  return createPmClientFromCaller(createMcpCaller(createReconnectingCaller(connect)));
}
