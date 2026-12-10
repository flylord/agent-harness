import type { Agent, LedgerEntry, Project } from '@harness/shared';
import type { PmComment, PmTask } from '../pm/client.js';

const COMMON_RULES = [
  'You work unattended. Nobody will answer questions during the run.',
  'Git rules: never push, never create, switch or delete branches, never rewrite history and never use SSH. The harness created the task branch and pushes it.',
  'Do not change anything outside the working directory, and never change .mcp.json or anything under .claude/.',
  'Do not invent a time or token budget.',
];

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

const READ_RULES = 'Do not create, change or delete any file and do not commit. Your final message is your output; the harness saves it.';

export function agentSystemAppend(agent: Agent): string {
  return [...COMMON_RULES, agent.instructions, ...(agent.mode === 'read' ? [READ_RULES] : [])].join('\n');
}

export type StepSource =
  | { kind: 'task'; task: PmTask; comments: PmComment[] }
  | { kind: 'cron'; instructions: string; ledger: LedgerEntry[] };

export interface StepPromptOptions {
  source: StepSource;
  project: Project;
  ctx: WorkContext;
  baseBranch: string;
  agent: Agent;
  loop: { round: number; max: number } | null;
  firstOutput: string | null;
  previousOutput: string | null;
  checkOutput: string | null;
  writeRan: boolean;
}

function formatLedger(ledger: LedgerEntry[]): string {
  if (ledger.length === 0) {
    return 'No earlier runs.';
  }
  return ledger
    .map((e) => `${e.createdAt}, ${e.outcome}, ${e.prUrl ?? 'no PR'}, ${e.prState ?? 'no PR state'}, ${e.summary}`)
    .join('\n');
}

export function buildStepPrompt(o: StepPromptOptions): string {
  const parts: string[] = [];
  if (o.agent.skill !== null) {
    parts.push(`/${o.agent.skill}`);
  }
  parts.push(
    `Project: ${o.project.name} (ID ${o.project.pmProjectId})`,
    `Project root and working directory: ${o.ctx.root}. Branch: ${o.ctx.branch}. Paths are relative to the project root.`,
    'Project documents can be read through the pm MCP tools.',
  );
  if (o.source.kind === 'task') {
    parts.push(
      `You are working on a task from the project manager.`,
      `Title: ${o.source.task.name}`,
      `Task ID: ${o.source.task.id}`,
      `Task description:`,
      o.source.task.description?.trim() ? o.source.task.description : 'No description.',
      `Comments, oldest first:`,
      formatComments(o.source.comments),
    );
  } else {
    parts.push(
      `Instructions for this scheduled run:`,
      o.source.instructions,
      `Recent runs of this lane, newest first (date, outcome, PR, PR state, description):`,
      formatLedger(o.source.ledger),
      'If there is nothing worth doing, end your final message with <no_work></no_work> and change nothing.',
    );
  }
  if (o.agent.mode === 'write' || o.writeRan) {
    parts.push(`The changes so far are the commits on branch ${o.ctx.branch} since ${o.baseBranch} (git diff ${o.baseBranch}...HEAD).`);
  }
  if (o.loop !== null) {
    parts.push(`This is round ${o.loop.round} of at most ${o.loop.max}.`);
  }
  if (o.firstOutput !== null) {
    parts.push(`Output of the first step:`, o.firstOutput);
  }
  if (o.previousOutput !== null) {
    parts.push(`Output of the previous step:`, o.previousOutput);
  }
  if (o.checkOutput !== null) {
    parts.push(`The project check failed:`, o.checkOutput);
  }
  return parts.join('\n\n');
}

export function parseNoWork(report: string): boolean {
  return lastBlock(report, 'no_work') !== null || /<no_work>\s*<\/no_work>/.test(report);
}
