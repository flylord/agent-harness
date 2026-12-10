import type { ReactElement } from 'react';
import { checkbox } from '../lib/ui';

export const HINT_AGENT_LIST = 'The agent takes tasks from this list, top to bottom.';

export function AgentFields({ enabled, onChange }: { enabled: boolean; onChange: (v: { enabled?: boolean }) => void }): ReactElement {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className={checkbox} checked={enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
      Trigger enabled
      <span className="text-xs text-gray-500 dark:text-gray-400">(disabled: the agent takes nothing from it)</span>
    </label>
  );
}
