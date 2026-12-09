import { describe, expect, it } from 'vitest';
import type { RunPhase } from '@harness/shared';
import { buildClaudeArgs } from './claudeArgs.js';

function tools(phase: RunPhase, flag: string): string[] {
  const args = buildClaudeArgs({ phase, model: 'sonnet', effort: 'high', prompt: 'p', mcpConfigPath: '/m', systemAppend: 's' });
  return (args[args.indexOf(flag) + 1] ?? '').split(',');
}

describe('buildClaudeArgs', () => {
  it('planning cannot edit or write files', () => {
    expect(tools('plan', '--allowedTools')).not.toContain('Edit');
    expect(tools('plan', '--allowedTools')).not.toContain('Write');
    expect(tools('plan', '--disallowedTools')).toEqual(expect.arrayContaining(['Edit', 'Write', 'NotebookEdit']));
    expect(tools('plan', '--allowedTools')).toContain('Skill');
  });

  it('implementation can edit and write', () => {
    expect(tools('implement', '--allowedTools')).toEqual(expect.arrayContaining(['Edit', 'Write']));
    expect(tools('implement', '--disallowedTools')).not.toContain('Edit');
  });

  it('review can start agents and write its report but not edit', () => {
    expect(tools('review', '--allowedTools')).toEqual(expect.arrayContaining(['Agent', 'Write', 'Skill']));
    expect(tools('review', '--disallowedTools')).toContain('Edit');
  });

  it('every phase denies push, branch changes and ssh', () => {
    for (const phase of ['plan', 'implement', 'review'] as const) {
      expect(tools(phase, '--disallowedTools')).toEqual(expect.arrayContaining(['Bash(git push:*)', 'Bash(git switch:*)', 'Bash(ssh:*)']));
    }
  });

  it('only development may commit', () => {
    expect(tools('implement', '--disallowedTools')).not.toContain('Bash(git commit:*)');
    expect(tools('plan', '--disallowedTools')).toContain('Bash(git commit:*)');
    expect(tools('review', '--disallowedTools')).toContain('Bash(git commit:*)');
  });
});
