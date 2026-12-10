import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentMode, Effort, Model } from '@harness/shared';

const PM_TOOLS = ['mcp__pm__get_task', 'mcp__pm__list_comments', 'mcp__pm__read_project_document', 'mcp__pm__list_project_documents', 'mcp__pm__search_project_knowledge'];
const READ_TOOLS = ['Bash', 'Read', 'Glob', 'Grep'];
const DENIED_COMMANDS = ['Bash(git push:*)', 'Bash(git switch:*)', 'Bash(git branch:*)', 'Bash(git rebase:*)', 'Bash(git reset:*)', 'Bash(ssh:*)', 'Bash(scp:*)', 'Bash(rsync:*)'];
const NO_COMMIT = 'Bash(git commit:*)';

function allowedTools(mode: AgentMode, skill: string | null): string[] {
  const tools = [...READ_TOOLS];
  if (mode === 'write') {
    tools.push('Edit', 'Write');
  }
  if (skill !== null) {
    tools.push('Skill');
    if (mode === 'read') {
      tools.push('Agent');
    }
  }
  return [...tools, ...PM_TOOLS];
}

function disallowedTools(mode: AgentMode): string[] {
  return mode === 'write' ? DENIED_COMMANDS : [...DENIED_COMMANDS, NO_COMMIT, 'Edit', 'Write', 'NotebookEdit'];
}

export function buildClaudeArgs(o: {
  mode: AgentMode;
  skill: string | null;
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
    '--allowedTools', allowedTools(o.mode, o.skill).join(','),
    '--disallowedTools', disallowedTools(o.mode).join(','),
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
