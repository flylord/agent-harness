import type { Workflow } from '@harness/shared';
import type { Store } from './store.js';

export function seedWorkflow(store: Store, pmProjectId: number): Workflow {
  const [planner, developer, reviewer] = store.listAgents().map((a) => store.saveAgent({ ...a, model: 'sonnet', effort: 'high' }));
  const step = { inLoop: false, isGate: false, postComment: false, saveReport: false };
  return store.saveWorkflow({
    pmProjectId,
    name: 'W',
    maxLoops: 3,
    steps: [
      { ...step, position: 0, agentId: planner!.id, postComment: true },
      { ...step, position: 1, agentId: developer!.id, inLoop: true },
      { ...step, position: 2, agentId: reviewer!.id, inLoop: true, isGate: true, saveReport: true },
    ],
  });
}
