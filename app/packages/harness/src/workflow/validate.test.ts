import { beforeEach, describe, expect, it } from 'vitest';
import type { Agent, WorkflowStep } from '@harness/shared';
import { openStore } from '../db/store.js';
import { seedWorkflow } from '../db/testWorkflow.js';
import { loopRange, validateWorkflow } from './validate.js';

type Step = Omit<WorkflowStep, 'id' | 'workflowId'>;

const mkAgent = (id: number, mode: 'read' | 'write'): Agent => ({ id, name: `a${id}`, instructions: '', model: 'sonnet', effort: 'high', skill: null, mode });
const agents = [mkAgent(1, 'read'), mkAgent(2, 'write'), mkAgent(3, 'read')];
const base = { inLoop: false, isGate: false, postComment: false, saveReport: false };
const s = (position: number, agentId: number, over: Partial<Step> = {}): Step => ({ ...base, position, agentId, ...over });

let defaults: Step[];

beforeEach(() => {
  defaults = seedWorkflow(openStore(':memory:'), 1).steps;
});

describe('validateWorkflow', () => {
  it('accepts the default workflow', () => {
    const store = openStore(':memory:');
    const wf = seedWorkflow(store, 1);
    expect(validateWorkflow(wf.steps, wf.maxLoops, store.listAgents())).toBeNull();
  });

  it('accepts a workflow without a loop and one write step', () => {
    expect(validateWorkflow([s(0, 2)], 1, agents)).toBeNull();
  });

  it('rejects empty steps', () => {
    expect(validateWorkflow([], 3, agents)).toBe('workflow has no steps');
  });

  it('rejects an unknown agent', () => {
    expect(validateWorkflow([s(0, 2), s(1, 99)], 3, agents)).not.toBeNull();
  });

  it('rejects two separate loop blocks', () => {
    const steps = [s(0, 2, { inLoop: true }), s(1, 1, { isGate: true, inLoop: true }), s(2, 2), s(3, 2, { inLoop: true })];
    expect(validateWorkflow(steps, 3, agents)).not.toBeNull();
  });

  it('rejects a loop without a gate', () => {
    expect(validateWorkflow([s(0, 2, { inLoop: true }), s(1, 1, { inLoop: true })], 3, agents)).not.toBeNull();
  });

  it('rejects two gates', () => {
    const steps = [s(0, 2, { inLoop: true }), s(1, 1, { inLoop: true, isGate: true }), s(2, 3, { inLoop: true, isGate: true })];
    expect(validateWorkflow(steps, 3, agents)).not.toBeNull();
  });

  it('rejects a gate outside the loop', () => {
    expect(validateWorkflow([s(0, 2), s(1, 1, { isGate: true })], 3, agents)).not.toBeNull();
  });

  it('rejects a gate whose agent is not read', () => {
    expect(validateWorkflow([s(0, 2, { inLoop: true, isGate: true })], 3, agents)).not.toBeNull();
  });

  it('rejects maxLoops outside 1..10', () => {
    expect(validateWorkflow(defaults, 0, agents)).not.toBeNull();
    expect(validateWorkflow(defaults, 11, agents)).not.toBeNull();
  });

  it('rejects a workflow without a write step', () => {
    expect(validateWorkflow([s(0, 1), s(1, 3)], 3, agents)).toBe('workflow has no write step');
  });
});

describe('loopRange', () => {
  it('returns 1..2 for the default workflow', () => {
    expect(loopRange(defaults)).toEqual({ start: 1, end: 2 });
  });

  it('returns null without a loop', () => {
    expect(loopRange([s(0, 2)])).toBeNull();
  });
});
