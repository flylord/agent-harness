import type { ReactElement } from 'react';
import { EFFORTS, MODELS, type Effort, type Model } from '@harness/shared';
import { checkbox, Field } from '../lib/ui';
import { Select } from './Select';

export const HINT_AGENT_LIST = 'The agent takes tasks from this list, top to bottom.';

export function AgentFields({
  model,
  effort,
  enabled,
  onChange,
}: {
  model: Model;
  effort: Effort;
  enabled: boolean;
  onChange: (v: { model?: Model; effort?: Effort; enabled?: boolean }) => void;
}): ReactElement {
  return (
    <>
      <div className="flex gap-4">
        <Field label="Model" hint="The Claude model that works on tasks from this list.">
          <Select value={model} options={MODELS.map((m) => ({ value: m, label: m }))} onChange={(m) => m && onChange({ model: m })} />
        </Field>
        <Field label="Effort" hint="Higher effort: slower and more expensive, but more thorough.">
          <Select value={effort} options={EFFORTS.map((e) => ({ value: e, label: e }))} onChange={(e) => e && onChange({ effort: e })} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className={checkbox} checked={enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
        List enabled
        <span className="text-xs text-gray-500 dark:text-gray-400">(disabled: the agent takes nothing from it)</span>
      </label>
    </>
  );
}
