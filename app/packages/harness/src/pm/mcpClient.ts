import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { PmClient, PmComment, PmTask, PmTaskList } from './client.js';

const MAX_COMMENT = 5000;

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
      return rows.map((p) => ({ id: p.id as number, name: p.name as string }));
    },

    async listTaskLists(projectId) {
      const rows = asArray(await call('list_task_lists', { projectId }), 'list_task_lists');
      return rows.map(
        (l): PmTaskList => ({
          id: l.id as number,
          name: l.name as string,
          finishedTask: l.finishedTask === true,
          tasks: asArray(l.tasks ?? [], 'list_task_lists tasks').map((t) => ({
            id: t.id as number,
            name: t.name as string,
            position: (t.position as number | undefined) ?? 0,
          })),
        }),
      );
    },

    async getTask(id) {
      const t = asObject(await call('get_task', { id }), 'get_task');
      const task: PmTask = {
        id: t.id as number,
        name: t.name as string,
        description: typeof t.description === 'string' ? t.description : null,
        taskListId: (t.taskListId ?? nested(t.taskList, 'id')) as number,
        projectId: nested(t.project, 'id') as number,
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

export function createMcpPmClient(url: string, token: string): PmClient {
  let connecting: Promise<Client> | undefined;
  const connect = () => {
    connecting ??= (async () => {
      const client = new Client({ name: 'agent-harness', version: '0.0.1' });
      const transport = new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      });
      await client.connect(transport);
      return client;
    })().catch((err) => {
      connecting = undefined;
      throw err;
    });
    return connecting;
  };
  const caller = createMcpCaller(async (name, args) => (await connect()).callTool({ name, arguments: args }));
  return createPmClientFromCaller(caller);
}
