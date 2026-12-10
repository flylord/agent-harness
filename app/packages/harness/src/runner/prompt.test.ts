import { describe, expect, it } from 'vitest';
import type { Project } from '@harness/shared';
import type { PmComment, PmTask } from '../pm/client.js';
import { buildStepPrompt, parseNoWork, parseReview, agentSystemAppend, type StepPromptOptions } from './prompt.js';
import { DEFAULT_AGENTS } from './defaultAgents.js';
import type { Agent, LedgerEntry } from '@harness/shared';

const task: PmTask = {
  id: 390,
  name: 'Odluke 34–42: upis u spec kase i plan B (dokumentacija)',
  description:
    'Specifikacija: docs/superpowers/specs/2026-11-26-odluke-34-42-design.md\nPlan: docs/superpowers/plans/2026-11-27-odluke-dokumentacija.md\nGrana: odluke-dokumentacija (iz main)',
  taskListId: 103,
  projectId: 23,
  predecessorIds: [],
  isFinished: false,
};

const project: Project = {
  pmProjectId: 23,
  name: 'Kasa za apoteku',
  repoPath: '/tmp/repo',
  baseBranch: 'main',
  checkCommand: null,
  inProgressListName: 'In Progress',
  inReviewListName: 'In Review',
  inProgressListId: null,
  inReviewListId: null,
};

const ctx = { root: '/tmp/repo', branch: 'main' };

const comments: PmComment[] = [
  { author: 'Prvi', content: 'prvi komentar', createdAt: '2026-11-27T08:00:00+00:00' },
  { author: 'Drugi', content: 'drugi komentar', createdAt: '2026-11-28T08:00:00+00:00' },
];

const defaultAppend = (key: string): string => {
  const d = DEFAULT_AGENTS.find((a) => a.key === key)!;
  return agentSystemAppend({ id: 1, name: d.name, instructions: d.instructions, model: 'sonnet', effort: 'high', skill: d.skill, mode: d.mode });
};
const PLAN_SYSTEM_APPEND = defaultAppend('planner');
const IMPLEMENT_SYSTEM_APPEND = defaultAppend('developer');
const REVIEW_SYSTEM_APPEND = defaultAppend('reviewer');

describe('default agent system prompts', () => {
  it('have no dashes as punctuation', () => {
    for (const text of [PLAN_SYSTEM_APPEND, IMPLEMENT_SYSTEM_APPEND, REVIEW_SYSTEM_APPEND]) {
      expect(text).not.toMatch(/[\u2013\u2014]/);
      expect(text).not.toContain(' - ');
      expect(text).toContain('never push');
      expect(text).toContain('SSH');
    }
  });

  it('planning forbids file changes and asks for questions or a plan', () => {
    expect(PLAN_SYSTEM_APPEND).toContain('Do not create, change or delete any file');
    expect(PLAN_SYSTEM_APPEND).toContain('superpowers:brainstorming');
    expect(PLAN_SYSTEM_APPEND).toContain('<questions>');
    expect(PLAN_SYSTEM_APPEND).toContain('<plan>');
  });

  it('only development commits', () => {
    expect(IMPLEMENT_SYSTEM_APPEND).toContain('Always commit your work');
    expect(PLAN_SYSTEM_APPEND).toContain('do not commit');
    expect(REVIEW_SYSTEM_APPEND).toContain('do not commit');
  });

  it('implementation no longer tells the agent to guess', () => {
    expect(IMPLEMENT_SYSTEM_APPEND).not.toContain('most reasonable reading');
    expect(IMPLEMENT_SYSTEM_APPEND).toContain('do not guess');
    expect(IMPLEMENT_SYSTEM_APPEND).toContain('report');
  });

  it('review reviews the implementation, asks for a verdict, never asks the user and writes no file', () => {
    expect(REVIEW_SYSTEM_APPEND).toContain('Review the implementation.');
    expect(REVIEW_SYSTEM_APPEND).toContain('<verdict>');
    expect(REVIEW_SYSTEM_APPEND).toContain('<must_fix>');
    expect(REVIEW_SYSTEM_APPEND).toContain('<should_improve>');
    expect(REVIEW_SYSTEM_APPEND).toContain('Never ask the user');
    expect(REVIEW_SYSTEM_APPEND).not.toContain('except the review report');
  });

  it('the review contract parses from a final message', () => {
    const r = parseReview('Findings.\n<verdict>NOT READY</verdict>\n<must_fix>\nR1 x\n</must_fix>\n<should_improve>\nR2 y\n</should_improve>');
    expect(r).toEqual({ verdict: 'NOT READY', mustFix: 'R1 x', shouldImprove: 'R2 y' });
  });
});

describe('step prompts', () => {
  const agent: Agent = { id: 1, name: 'Dev', instructions: 'Do the work.', model: 'sonnet', effort: 'medium', skill: null, mode: 'write' } as Agent;
  const base: StepPromptOptions = {
    source: { kind: 'task', task, comments: [] },
    project,
    ctx,
    baseBranch: 'main',
    agent,
    loop: null,
    firstOutput: null,
    previousOutput: null,
    checkOutput: null,
    writeRan: false,
  };

  it('task source has title, id, description, comments', () => {
    const p = buildStepPrompt({ ...base, source: { kind: 'task', task, comments: [{ id: 1, author: 'Ana', content: 'hello', createdAt: '2026-01-01' } as PmComment] } });
    expect(p).toContain(task.name);
    expect(p).toContain('390');
    expect(p).toContain('Specifikacija');
    expect(p).toContain('hello');
  });

  it('skill agent starts with the skill', () => {
    const p = buildStepPrompt({ ...base, agent: { ...agent, skill: 'attack-review', mode: 'read' } });
    expect(p.split('\n')[0]).toBe('/attack-review');
    expect(p).not.toContain('Review the implementation.');
    expect(p).not.toContain('since main');
  });

  it('outputs, loop and check only when set', () => {
    const none = buildStepPrompt(base);
    expect(none).not.toContain('Output of the first step:');
    expect(none).not.toContain('The project check failed:');
    const p = buildStepPrompt({ ...base, loop: { round: 2, max: 3 }, firstOutput: 'F', previousOutput: 'P', checkOutput: 'C' });
    expect(p).toContain('This is round 2 of at most 3.');
    expect(p).toContain('Output of the first step:\n\nF');
    expect(p).toContain('Output of the previous step:\n\nP');
    expect(p).toContain('The project check failed:\n\nC');
  });

  it('cron source has instructions, ledger and no_work line', () => {
    const ledger = [{ id: 1, laneId: 1, runId: 1, createdAt: '2026-02-02', outcome: 'done', summary: 'did x', prUrl: 'http://pr/1', prState: 'open' } as unknown as LedgerEntry];
    const p = buildStepPrompt({ ...base, source: { kind: 'cron', instructions: 'Check deps', ledger } });
    expect(p).toContain('Check deps');
    expect(p).toContain('2026-02-02, done, http://pr/1, open, did x');
    expect(p).toContain('If there is nothing worth doing, end your final message with <no_work></no_work> and change nothing.');
  });

  it('write step names the commits', () => {
    expect(buildStepPrompt(base)).toContain('The changes so far are the commits on branch main since main (git diff main...HEAD).');
  });

  it('a read step after a write step names the commits and the diff', () => {
    const p = buildStepPrompt({ ...base, agent: { ...agent, skill: 'attack-review', mode: 'read' }, ctx: { root: '/tmp/repo', branch: 'agent/task-390-x' }, writeRan: true });
    expect(p).toContain('The changes so far are the commits on branch agent/task-390-x since main (git diff main...HEAD).');
  });

  it('parseNoWork', () => {
    expect(parseNoWork('x <no_work></no_work>')).toBe(true);
    expect(parseNoWork('x')).toBe(false);
  });

  it('agentSystemAppend adds read rule only for read', () => {
    expect(agentSystemAppend(agent)).toContain('Do the work.');
    expect(agentSystemAppend(agent)).not.toContain('Your final message is your output');
    expect(agentSystemAppend({ ...agent, mode: 'read' })).toContain('Your final message is your output; the harness saves it.');
  });
});
