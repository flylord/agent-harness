import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Effort, Model, RunPhase } from '@harness/shared';

const PM_TOOLS = ['mcp__pm__get_task', 'mcp__pm__list_comments', 'mcp__pm__read_project_document', 'mcp__pm__list_project_documents', 'mcp__pm__search_project_knowledge'];
const READ_TOOLS = ['Bash', 'Read', 'Glob', 'Grep', 'Skill'];
const DENIED_COMMANDS = ['Bash(git push:*)', 'Bash(git switch:*)', 'Bash(git branch:*)', 'Bash(git rebase:*)', 'Bash(git reset:*)', 'Bash(ssh:*)', 'Bash(scp:*)', 'Bash(rsync:*)'];
const NO_COMMIT = 'Bash(git commit:*)';

const ALLOWED_TOOLS: Record<RunPhase, string[]> = {
  plan: [...READ_TOOLS, ...PM_TOOLS],
  implement: [...READ_TOOLS, 'Edit', 'Write', ...PM_TOOLS],
  review: [...READ_TOOLS, 'Write', 'Agent', ...PM_TOOLS],
  read: [...READ_TOOLS, ...PM_TOOLS],
  write: [...READ_TOOLS, 'Edit', 'Write', ...PM_TOOLS],
};

const DISALLOWED_TOOLS: Record<RunPhase, string[]> = {
  plan: [...DENIED_COMMANDS, NO_COMMIT, 'Edit', 'Write', 'NotebookEdit'],
  implement: DENIED_COMMANDS,
  review: [...DENIED_COMMANDS, NO_COMMIT, 'Edit', 'NotebookEdit'],
  read: [...DENIED_COMMANDS, NO_COMMIT, 'Edit', 'Write', 'NotebookEdit'],
  write: DENIED_COMMANDS,
};

export function buildClaudeArgs(o: {
  phase: RunPhase;
  model: Model;
  effort: Effort;
  prompt: string;
  mcpConfigPath: string;
  systemAppend: string;
}): string[] {
  return [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', o.model,
    '--effort', o.effort,
    '--permission-mode', 'acceptEdits',
    '--allowedTools', ALLOWED_TOOLS[o.phase].join(','),
    '--disallowedTools', DISALLOWED_TOOLS[o.phase].join(','),
    '--mcp-config', o.mcpConfigPath,
    '--strict-mcp-config',
    '--append-system-prompt', o.systemAppend,
    '--', o.prompt,
  ];
}

export function childEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { ANTHROPIC_API_KEY: _key, ANTHROPIC_AUTH_TOKEN: _token, ...rest } = env;
  return rest;
}

export function writeMcpConfig(dir: string, pmUrl: string, pmToken: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'mcp-config.json');
  const config = { mcpServers: { pm: { type: 'http', url: pmUrl, headers: { Authorization: `Bearer ${pmToken}` } } } };
  writeFileSync(path, JSON.stringify(config), { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}
