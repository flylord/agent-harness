import type { Agent, WorkflowStep } from '@harness/shared';

export type EditStep = Omit<WorkflowStep, 'id' | 'workflowId'>;

const renumber = (steps: EditStep[]): EditStep[] => steps.map((s, i) => ({ ...s, position: i }));

export function moveStep(steps: EditStep[], index: number, dir: -1 | 1): EditStep[] {
  const target = index + dir;
  if (index < 0 || index >= steps.length || target < 0 || target >= steps.length) {
    return renumber(steps);
  }
  const out = [...steps];
  [out[index], out[target]] = [out[target]!, out[index]!];
  return renumber(out);
}

export function addStep(steps: EditStep[], agentId: number): EditStep[] {
  return renumber([...steps, { position: steps.length, agentId, inLoop: false, isGate: false, postComment: false, saveReport: false }]);
}

export function removeStep(steps: EditStep[], index: number): EditStep[] {
  return renumber(steps.filter((_, i) => i !== index));
}

export function toggleLoop(steps: EditStep[], index: number): EditStep[] {
  const loop = steps.flatMap((s, i) => (s.inLoop ? [i] : []));
  if (!steps[index]?.inLoop) {
    const start = Math.min(index, ...loop);
    const end = Math.max(index, ...loop);
    return renumber(steps.map((s, i) => (i >= start && i <= end ? { ...s, inLoop: true } : s)));
  }
  const dropTo = index === loop[0] ? index : (loop[loop.length - 1] ?? index);
  return renumber(steps.map((s, i) => (i >= index && i <= dropTo ? { ...s, inLoop: false, isGate: false } : s)));
}

export function setGate(steps: EditStep[], index: number): EditStep[] {
  return renumber(steps.map((s, i) => ({ ...s, isGate: i === index })));
}

export function defaultSteps(agents: Agent[]): EditStep[] | null {
  const find = (name: string): number | undefined => agents.find((a) => a.name === name)?.id;
  const planner = find('Planer');
  const developer = find('Developer');
  const reviewer = find('Attack reviewer');
  if (planner === undefined || developer === undefined || reviewer === undefined) {
    return null;
  }
  const flags = { inLoop: false, isGate: false, postComment: false, saveReport: false };
  return [
    { ...flags, position: 0, agentId: planner, postComment: true },
    { ...flags, position: 1, agentId: developer, inLoop: true },
    { ...flags, position: 2, agentId: reviewer, inLoop: true, isGate: true, saveReport: true },
  ];
}
