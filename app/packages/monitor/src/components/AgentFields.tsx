import type { ReactElement } from 'react';
import { EFFORTS, MODELS, type Effort, type Model } from '@harness/shared';
import { checkbox, Field } from '../lib/ui';
import { Select } from './Select';

export const HINT_AGENT_LIST = 'Agent uzima SVE taskove iz ove liste, redom odozgo. Preporuka: napravi u PM-u posebnu listu, npr. Agent.';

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
        <Field label="Model" hint="Claude model koji radi taskove iz ove liste.">
          <Select value={model} options={MODELS.map((m) => ({ value: m, label: m }))} onChange={(m) => m && onChange({ model: m })} />
        </Field>
        <Field label="Effort" hint="Veći effort: sporije i skuplje, temeljnije.">
          <Select value={effort} options={EFFORTS.map((e) => ({ value: e, label: e }))} onChange={(e) => e && onChange({ effort: e })} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className={checkbox} checked={enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
        Lista uključena
        <span className="text-xs text-gray-500 dark:text-gray-400">(isključena: agent iz nje ništa ne uzima)</span>
      </label>
    </>
  );
}
