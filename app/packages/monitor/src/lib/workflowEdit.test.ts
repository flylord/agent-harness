import { describe, expect, it } from 'vitest';
import { addStep, defaultSteps, moveStep, removeStep, setGate, toggleLoop, type EditStep } from './workflowEdit';

const step = (position: number, agentId: number, extra: Partial<EditStep> = {}): EditStep => ({
  position,
  agentId,
  inLoop: false,
  isGate: false,
  postComment: false,
  saveReport: false,
  ...extra,
});

const defaults = (): EditStep[] => [step(0, 1), step(1, 2, { inLoop: true }), step(2, 3, { inLoop: true, isGate: true }), step(3, 4)];

describe('workflowEdit', () => {
  it('moving the first step up changes nothing', () => {
    expect(moveStep(defaults(), 0, -1)).toEqual(defaults());
  });

  it('moving the last step down changes nothing', () => {
    expect(moveStep(defaults(), 3, 1)).toEqual(defaults());
  });

  it('moves a step and renumbers positions', () => {
    const out = moveStep(defaults(), 1, -1);
    expect(out.map((s) => s.agentId)).toEqual([2, 1, 3, 4]);
    expect(out.map((s) => s.position)).toEqual([0, 1, 2, 3]);
  });

  it('adds a step at the end with no flags', () => {
    const out = addStep(defaults(), 9);
    expect(out[4]).toEqual(step(4, 9));
  });

  it('toggleLoop on a step after the loop extends the block', () => {
    const out = toggleLoop(defaults(), 3);
    expect(out.map((s) => s.inLoop)).toEqual([false, true, true, true]);
  });

  it('toggleLoop on a step far from the loop fills the gap', () => {
    const steps = [step(0, 1, { inLoop: true, isGate: true }), step(1, 2), step(2, 3)];
    expect(toggleLoop(steps, 2).map((s) => s.inLoop)).toEqual([true, true, true]);
  });

  it('toggleLoop starts a loop when there is none', () => {
    const steps = [step(0, 1), step(1, 2)];
    expect(toggleLoop(steps, 1).map((s) => s.inLoop)).toEqual([false, true]);
  });

  it('toggleLoop off in the middle of the loop shortens the block from that step', () => {
    const steps = [step(0, 1, { inLoop: true }), step(1, 2, { inLoop: true }), step(2, 3, { inLoop: true, isGate: true })];
    const out = toggleLoop(steps, 1);
    expect(out.map((s) => s.inLoop)).toEqual([true, false, false]);
    expect(out.some((s) => s.isGate)).toBe(false);
  });

  it('toggleLoop off on the first loop step drops only that step', () => {
    expect(toggleLoop(defaults(), 1).map((s) => s.inLoop)).toEqual([false, false, true, false]);
  });

  it('setGate leaves exactly one gate', () => {
    const out = setGate(defaults(), 1);
    expect(out.filter((s) => s.isGate).map((s) => s.position)).toEqual([1]);
  });

  it('removing the gate leaves the loop without a gate', () => {
    const out = removeStep(defaults(), 2);
    expect(out.map((s) => s.agentId)).toEqual([1, 2, 4]);
    expect(out.map((s) => s.position)).toEqual([0, 1, 2]);
    expect(out[1]!.inLoop).toBe(true);
    expect(out.some((s) => s.isGate)).toBe(false);
  });

  it('does not mutate the input', () => {
    const steps = defaults();
    toggleLoop(steps, 3);
    setGate(steps, 1);
    expect(steps).toEqual(defaults());
  });
});

describe('defaultSteps', () => {
  const agent = (id: number, name: string) => ({ id, name, instructions: 'x', model: 'sonnet' as const, effort: 'medium' as const, skill: null, mode: 'read' as const });

  it('builds planner, then a loop of developer and gate reviewer', () => {
    const out = defaultSteps([agent(3, 'Attack reviewer'), agent(1, 'Planer'), agent(2, 'Developer')]);
    expect(out).toEqual([
      step(0, 1, { postComment: true }),
      step(1, 2, { inLoop: true }),
      step(2, 3, { inLoop: true, isGate: true, saveReport: true }),
    ]);
  });

  it('returns null when a default agent is missing', () => {
    expect(defaultSteps([agent(1, 'Planer')])).toBeNull();
  });
});
