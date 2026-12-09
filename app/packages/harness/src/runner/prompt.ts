import type { Project } from '@harness/shared';
import type { PmComment, PmTask } from '../pm/client.js';

const COMMON_RULES = [
  'You work unattended. Nobody will answer questions during the run.',
  'Git rules: never push, never create, switch or delete branches, never rewrite history and never use SSH. The harness created the task branch and pushes it.',
  'Do not change anything outside the working directory, and never change .mcp.json or anything under .claude/.',
  'Do not invent a time or token budget.',
];

export const PLAN_SYSTEM_APPEND = [
  ...COMMON_RULES,
  'This is the planning phase. Do not create, change or delete any file and do not commit.',
  'Use the superpowers:brainstorming skill if it is available, adapted to an unattended run: ask every question at once, never one at a time, and do not wait for answers.',
  'Read the task, its comments, the project documents through the pm MCP tools and the code before asking anything.',
  'Ask a question only when the answer is not in the task, the comments, the documents or the code, and a wrong guess would change the result: language, platform, location of files, behaviour, scope.',
  'Do not ask questions whose answer you can find yourself, and do not ask for the sake of asking.',
  'Number the questions and give a proposed answer for each.',
  'If you have questions, end your final message with them inside <questions> and </questions>, and write no plan.',
  'If you have none, end your final message with a short implementation plan inside <plan> and </plan>: files to create or change with paths relative to the project root, the approach, and how the result will be checked.',
].join('\n');

export const IMPLEMENT_SYSTEM_APPEND = [
  ...COMMON_RULES,
  'This is the development phase. Implement the approved plan given in the prompt, or fix the review findings when the prompt gives them.',
  'Paths in the task and in the plan are relative to the project root, which is your working directory.',
  'If something the work needs is not covered by the task, the comments or the plan, do not guess: stop and end your final message with your questions inside <questions> and </questions>.',
  'A questions block blocks the task until a person answers in a comment.',
  'Otherwise do not stop before the work is done.',
  'Always commit your work on the current branch before you finish, also when you stop with questions: stage the files you changed and write a commit message in the style of git log. Never commit .mcp.json or anything under .claude/.',
  'At the end, write a short report: what was done, how it was checked and what was not done.',
].join('\n');

export const REVIEW_SYSTEM_APPEND = [
  ...COMMON_RULES,
  'This is the review phase. Review only. Do not change any file except the review report and do not commit.',
  'Never ask the user anything. The report location is given in the prompt and docs/reviews/ is already in .gitignore.',
  'If project rules say a person runs the commands, run the checks yourself anyway, because nobody is there to run them.',
  'End your final message with the verdict inside <verdict> and </verdict>, exactly one of: READY, READY WITH MINOR IMPROVEMENTS, NOT READY.',
  'After the verdict, list every Must fix finding inside <must_fix> and </must_fix> and every Should improve finding inside <should_improve> and </should_improve>, one line each, or leave the block empty.',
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

export interface WorkContext {
  root: string;
  branch: string;
}

export function buildPrompt(task: PmTask, comments: PmComment[], project: Project, ctx: WorkContext, plan: string | null): string {
  return [
    `You are working on a task from the project manager.`,
    `Title: ${task.name}`,
    `Task ID: ${task.id}`,
    `Project: ${project.name} (ID ${project.pmProjectId})`,
    `Project root and working directory: ${ctx.root}. Branch: ${ctx.branch}. Paths in the task are relative to the project root.`,
    `Project documents can be read through the pm MCP tools.`,
    `Task description:`,
    task.description?.trim() ? task.description : 'No description.',
    `Comments, oldest first:`,
    formatComments(comments),
    ...(plan === null ? [] : [`Approved plan:`, plan]),
  ].join('\n\n');
}

export interface PreviousReview {
  cycle: number;
  verdict: string;
  reportPath: string;
  mustFix: string | null;
  shouldImprove: string | null;
}

export function buildFixPrompt(task: PmTask, comments: PmComment[], project: Project, ctx: WorkContext, plan: string, review: PreviousReview): string {
  return [
    buildPrompt(task, comments, project, ctx, plan),
    `Review ${review.cycle} of this work gave the verdict ${review.verdict}. Read the full report at ${review.reportPath}.`,
    `Fix every Must fix and every Should improve finding. If a finding is wrong, do not change the code for it and say why in your report.`,
    `Must fix:\n${review.mustFix ?? 'none listed'}`,
    `Should improve:\n${review.shouldImprove ?? 'none listed'}`,
  ].join('\n\n');
}

export function buildReviewPrompt(task: PmTask, project: Project, plan: string, reportPath: string, ctx: WorkContext, baseBranch: string, cycle: number): string {
  return [
    `/attack-review implementation`,
    `The work under review is PM task ${task.id} "${task.name}" in project ${project.name} (ID ${project.pmProjectId}). Read the task and its comments through the pm MCP tools: they are the requirements.`,
    `The changes are the commits on branch ${ctx.branch} since ${baseBranch} (git diff ${baseBranch}...HEAD). This is review ${cycle} of at most 3.`,
    `The approved plan was:\n${plan}`,
    `Save the report to ${reportPath}.`,
  ].join('\n\n');
}

function lastBlock(report: string, tag: string): string | null {
  const blocks = [...report.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))];
  const last = blocks.at(-1)?.[1]?.trim();
  return last ? last : null;
}

export function parseQuestions(report: string): string | null {
  return lastBlock(report, 'questions');
}

export function parsePlan(report: string): string | null {
  return lastBlock(report, 'plan');
}

export type ReviewVerdict = 'READY' | 'READY WITH MINOR IMPROVEMENTS' | 'NOT READY';

export interface ReviewResult {
  verdict: ReviewVerdict | null;
  mustFix: string | null;
  shouldImprove: string | null;
}

export function parseReview(report: string): ReviewResult {
  const raw = lastBlock(report, 'verdict')?.replace(/\*/g, '').trim().toUpperCase() ?? null;
  const verdicts: ReviewVerdict[] = ['READY', 'READY WITH MINOR IMPROVEMENTS', 'NOT READY'];
  return {
    verdict: verdicts.find((v) => v === raw) ?? null,
    mustFix: lastBlock(report, 'must_fix'),
    shouldImprove: lastBlock(report, 'should_improve'),
  };
}
