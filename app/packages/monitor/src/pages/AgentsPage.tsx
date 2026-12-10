import { useState, type ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AGENT_MODES, EFFORTS, MODELS, type Agent } from '@harness/shared';
import { DataTable, type DataTableColumnDef } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { api, useAgents, type AgentBody } from '../lib/api';
import { button, dangerButton, ErrorText, Field, input, Loading, muted, PageHeader, primaryButton } from '../lib/ui';

const emptyAgent: AgentBody = { name: '', instructions: '', model: 'sonnet', effort: 'medium', skill: null, mode: 'read' };

function AgentForm({ agent, onClose }: { agent: Agent | null; onClose: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const [v, setV] = useState<AgentBody>(agent ? { name: agent.name, instructions: agent.instructions, model: agent.model, effort: agent.effort, skill: agent.skill, mode: agent.mode } : emptyAgent);
  const set = (patch: Partial<AgentBody>): void => setV((old) => ({ ...old, ...patch }));
  const done = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['agents'] });
    onClose();
  };
  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      const body = { ...v, skill: v.skill?.trim() ? v.skill.trim() : null };
      if (agent) {
        await api.updateAgent(agent.id, body);
      } else {
        await api.createAgent(body);
      }
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteAgent((agent as Agent).id), onSuccess: done });

  return (
    <Modal open title={agent ? `Edit agent: ${agent.name}` : 'New agent'} onClose={onClose}>
      <div className="space-y-5 p-6">
        <Field label="Name">
          <input className={input} value={v.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <div className="flex gap-4">
          <Field label="Model">
            <Select value={v.model} options={MODELS.map((m) => ({ value: m, label: m }))} onChange={(m) => m && set({ model: m })} />
          </Field>
          <Field label="Effort" hint="Higher effort: slower and more expensive, but more thorough.">
            <Select value={v.effort} options={EFFORTS.map((e) => ({ value: e, label: e }))} onChange={(e) => e && set({ effort: e })} />
          </Field>
        </div>
        <div className="flex gap-4">
          <Field label="Mode" hint="read: looks and reports. write: may edit files and commit.">
            <Select value={v.mode} options={AGENT_MODES.map((m) => ({ value: m, label: m }))} onChange={(m) => m && set({ mode: m })} />
          </Field>
          <Field label="Skill (optional)" hint="The agent is told to use this skill.">
            <input className={`${input} font-mono`} value={v.skill ?? ''} onChange={(e) => set({ skill: e.target.value })} placeholder="e.g. attack-review" />
          </Field>
        </div>
        <Field label="Instructions" hint="Added to the system prompt after the common rules.">
          <textarea className={`${input} min-h-64 font-mono text-xs`} value={v.instructions} onChange={(e) => set({ instructions: e.target.value })} />
        </Field>
        <ErrorText error={save.error ?? remove.error} />
        <div className="flex justify-between gap-3">
          <button type="button" className={button} onClick={onClose}>Cancel</button>
          <div className="flex gap-3">
            {agent && (
              <button type="button" className={dangerButton} onClick={() => remove.mutate()} disabled={remove.isPending}>Delete</button>
            )}
            <button type="button" className={primaryButton} onClick={() => save.mutate()} disabled={save.isPending}>Save</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

const columns: DataTableColumnDef<Agent>[] = [
  { id: 'name', header: 'Name', cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
  { id: 'model', header: 'Model', cell: ({ row }) => row.original.model },
  { id: 'effort', header: 'Effort', cell: ({ row }) => row.original.effort },
  { id: 'skill', header: 'Skill', cell: ({ row }) => <span className="font-mono">{row.original.skill ?? ''}</span> },
  { id: 'mode', header: 'Mode', cell: ({ row }) => row.original.mode },
];

export function AgentsPage(): ReactElement {
  const agents = useAgents();
  const [form, setForm] = useState<{ agent: Agent | null } | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Agents" description="Agents are shared by all projects. Each project puts them together into workflows.">
        <button type="button" className={primaryButton} onClick={() => setForm({ agent: null })}>Add agent</button>
      </PageHeader>
      <Loading query={agents} />
      {agents.data && (
        <DataTable
          columns={columns}
          data={agents.data}
          emptyText="No agents yet."
          onRowClick={(a) => setForm({ agent: a })}
          mobileCard={(a) => (
            <div className="px-4 py-3 text-sm">
              <p className="font-medium">{a.name}</p>
              <p className={`text-xs ${muted}`}>{a.model} / {a.effort} · {a.mode}{a.skill ? ` · ${a.skill}` : ''}</p>
            </div>
          )}
        />
      )}
      {form && <AgentForm agent={form.agent} onClose={() => setForm(null)} />}
    </div>
  );
}
