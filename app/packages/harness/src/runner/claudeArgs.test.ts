import { describe, expect, it } from 'vitest';
import type { AgentMode } from '@harness/shared';
import { buildClaudeArgs } from './claudeArgs.js';

const DENIED = ['Bash(git push:*)', 'Bash(git switch:*)', 'Bash(git branch:*)', 'Bash(git rebase:*)', 'Bash(git reset:*)', 'Bash(ssh:*)', 'Bash(scp:*)', 'Bash(rsync:*)'];

function tools(mode: AgentMode, skill: string | null, flag: string): string[] {
  const args = buildClaudeArgs({ mode, skill, model: 'sonnet', effort: 'high', prompt: 'p', mcpConfigPath: '/m', systemAppend: 's' });
  return (args[args.indexOf(flag) + 1] ?? '').split(',');
}

describe('buildClaudeArgs', () => {
  it('read mode allows reading tools and PM tools but not edit, write or agent', () => {
    const allowed = tools('read', null, '--allowedTools');
    expect(allowed).toEqual(expect.arrayContaining(['Bash', 'Read', 'Glob', 'Grep', 'mcp__pm__get_task']));
    expect(allowed).not.toContain('Edit');
    expect(allowed).not.toContain('Write');
    expect(allowed).not.toContain('Agent');
  });

  it('read mode denies commit, edit, write and notebook edit', () => {
    expect(tools('read', null, '--disallowedTools')).toEqual(expect.arrayContaining(['Bash(git commit:*)', 'Edit', 'Write', 'NotebookEdit']));
  });

  it('write mode adds edit and write and denies exactly the denied commands', () => {
    expect(tools('write', null, '--allowedTools')).toEqual(expect.arrayContaining(['Edit', 'Write']));
    expect(tools('write', null, '--disallowedTools')).toEqual(DENIED);
  });

  it('allows Skill only when a skill is set', () => {
    expect(tools('read', null, '--allowedTools')).not.toContain('Skill');
    expect(tools('write', null, '--allowedTools')).not.toContain('Skill');
    expect(tools('read', 'attack-review', '--allowedTools')).toContain('Skill');
    expect(tools('write', 'x', '--allowedTools')).toContain('Skill');
  });

  it('allows Agent only for read mode with a skill', () => {
    expect(tools('read', 'attack-review', '--allowedTools')).toContain('Agent');
    expect(tools('read', null, '--allowedTools')).not.toContain('Agent');
    expect(tools('write', 'x', '--allowedTools')).not.toContain('Agent');
  });

  it('every mode denies push, branch changes and ssh', () => {
    for (const mode of ['read', 'write'] as const) {
      expect(tools(mode, null, '--disallowedTools')).toEqual(expect.arrayContaining(['Bash(git push:*)', 'Bash(git switch:*)', 'Bash(ssh:*)']));
    }
  });
});
