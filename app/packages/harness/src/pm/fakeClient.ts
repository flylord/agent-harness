import type { PmClient, PmComment, PmTask, PmTaskList } from './client.js';

export interface FakeCall {
  method: string;
  args: unknown[];
}

export class FakePmClient implements PmClient {
  calls: FakeCall[] = [];
  projects: { id: number; name: string; repoUrl: string | null }[] = [];
  taskLists = new Map<number, PmTaskList[]>();
  tasks = new Map<number, PmTask>();
  comments = new Map<number, PmComment[]>();

  async listProjects() {
    this.calls.push({ method: 'listProjects', args: [] });
    return this.projects;
  }

  async listTaskLists(projectId: number) {
    this.calls.push({ method: 'listTaskLists', args: [projectId] });
    return this.taskLists.get(projectId) ?? [];
  }

  async getTask(id: number) {
    this.calls.push({ method: 'getTask', args: [id] });
    const task = this.tasks.get(id);
    if (!task) throw new Error(`task ${id} not found`);
    return task;
  }

  async listComments(taskId: number) {
    this.calls.push({ method: 'listComments', args: [taskId] });
    return this.comments.get(taskId) ?? [];
  }

  async moveTask(taskId: number, listId: number) {
    this.calls.push({ method: 'moveTask', args: [taskId, listId] });
  }

  async addComment(taskId: number, content: string) {
    this.calls.push({ method: 'addComment', args: [taskId, content] });
  }
}
