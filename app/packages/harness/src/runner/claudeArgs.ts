import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Effort, Model } from '@harness/shared';

const ALLOWED_TOOLS =
  'Bash,Read,Edit,Write,Glob,Grep,mcp__pm__get_task,mcp__pm__list_comments,mcp__pm__read_project_document,mcp__pm__list_project_documents,mcp__pm__search_project_knowledge';
const DISALLOWED_TOOLS = 'Bash(git commit:*),Bash(git push:*),Bash(ssh:*),Bash(scp:*),Bash(rsync:*)';

export function buildClaudeArgs(o: {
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
    '--allowedTools', ALLOWED_TOOLS,
    '--disallowedTools', DISALLOWED_TOOLS,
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
