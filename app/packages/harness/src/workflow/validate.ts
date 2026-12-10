import type { Agent, WorkflowStep } from '@harness/shared';

type Step = Omit<WorkflowStep, 'id' | 'workflowId'>;

const sorted = (steps: Step[]): Step[] => [...steps].sort((a, b) => a.position - b.position);

export function loopRange(steps: Step[]): { start: number; end: number } | null {
  const ordered = sorted(steps);
  const first = ordered.findIndex((s) => s.inLoop);
  if (first === -1) {
    return null;
  }
  let end = first;
  while (end + 1 < ordered.length && ordered[end + 1]!.inLoop) {
    end += 1;
  }
  return { start: first, end };
}

export function validateWorkflow(steps: Step[], maxLoops: number, agents: Agent[]): string | null {
  if (steps.length === 0) {
    return 'workflow has no steps';
  }
  if (!Number.isInteger(maxLoops) || maxLoops < 1 || maxLoops > 10) {
    return 'maxLoops must be between 1 and 10';
  }
  const byId = new Map(agents.map((a) => [a.id, a]));
  const ordered = sorted(steps);
  for (const step of ordered) {
    if (!byId.has(step.agentId)) {
      return `step ${step.position} uses unknown agent ${step.agentId}`;
    }
  }
  const range = loopRange(ordered);
  const loopCount = ordered.filter((s) => s.inLoop).length;
  if (range !== null && range.end - range.start + 1 !== loopCount) {
    return 'loop steps must form one block';
  }
  const gates = ordered.filter((s) => s.isGate);
  if (gates.some((g) => !g.inLoop)) {
    return 'gate must be inside the loop';
  }
  if (range !== null && gates.length === 0) {
    return 'loop has no gate';
  }
  if (gates.length > 1) {
    return 'workflow has more than one gate';
  }
  if (gates.length === 1 && byId.get(gates[0]!.agentId)!.mode !== 'read') {
    return 'gate agent must be read only';
  }
  if (!ordered.some((s) => byId.get(s.agentId)!.mode === 'write')) {
    return 'workflow has no write step';
  }
  return null;
}
