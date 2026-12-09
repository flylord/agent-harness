export interface PmTaskList {
  id: number;
  name: string;
  finishedTask: boolean;
  tasks: { id: number; name: string; position: number }[];
}

export interface PmTask {
  id: number;
  name: string;
  description: string | null;
  taskListId: number;
  projectId: number;
  predecessorIds: number[];
  isFinished: boolean;
}

export interface PmComment {
  author: string;
  content: string;
  createdAt: string;
}

export interface PmClient {
  listProjects(): Promise<{ id: number; name: string; repoUrl: string | null }[]>;
  listTaskLists(projectId: number): Promise<PmTaskList[]>;
  getTask(id: number): Promise<PmTask>;
  listComments(taskId: number): Promise<PmComment[]>;
  moveTask(taskId: number, listId: number): Promise<void>;
  addComment(taskId: number, content: string): Promise<void>;
}
