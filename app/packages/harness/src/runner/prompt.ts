import type { Project } from '@harness/shared';
import type { PmComment, PmTask } from '../pm/client.js';

export const SYSTEM_APPEND = [
  'You work unattended. Nobody will answer questions.',
  'Pick the most reasonable reading of the task and keep going. At the end, list the assumptions you made.',
  'If you have a question you cannot settle yourself, or another task must be done before this one, stop and do not guess.',
  'Then end your final message with your questions inside <questions> and </questions>. Name the task that must come first, if you know it.',
  'A questions block blocks the task until a person answers in a comment, so use it only when you really need an answer.',
  'Otherwise do not stop before the work is done. Do not invent a time or token budget.',
  'Git rules: do not commit, do not push and do not use SSH. The commit is made for you after the run.',
  'Do not change anything outside the working directory.',
  'At the end, write a short report: what was done, how it was checked and what was not done.',
].join('\n');

function formatComments(comments: PmComment[]): string {
  if (comments.length === 0) {
    return 'No comments.';
  }
  return [...comments]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => `Author: ${c.author}\nDate: ${c.createdAt}\n${c.content}`)
    .join('\n\n');
}

export function buildPrompt(task: PmTask, comments: PmComment[], project: Project): string {
  return [
    `You are working on a task from the project manager.`,
    `Title: ${task.name}`,
    `Task ID: ${task.id}`,
    `Project: ${project.name} (ID ${project.pmProjectId})`,
    `Branch: agent/task-${task.id}. You work in its worktree directory, and the base branch is ${project.baseBranch}.`,
    `Project documents can be read through the pm MCP tools.`,
    `Task description:`,
    task.description?.trim() ? task.description : 'No description.',
    `Comments, oldest first:`,
    formatComments(comments),
  ].join('\n\n');
}

export function parseQuestions(report: string): string | null {
  const blocks = [...report.matchAll(/<questions>([\s\S]*?)<\/questions>/g)];
  const last = blocks.at(-1)?.[1]?.trim();
  return last ? last : null;
}
