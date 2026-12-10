import { useState, type ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Agent, Lane, LedgerEntry, Project, Workflow } from '@harness/shared';
import { AgentListForm } from '../components/AgentListForm';
import { DataTable, type DataTableColumnDef } from '../components/DataTable';
import { Select } from '../components/Select';
import { api, useAgents, useLedger, usePmLists, useWorkflows } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { button, Card, checkbox, dangerButton, Empty, ErrorText, Field, input, link, Loading, muted, primaryButton } from '../lib/ui';
import { addStep, moveStep, removeStep, setGate, toggleLoop, type EditStep } from '../lib/workflowEdit';

type Draft = { id: number | null; name: string; maxLoops: number; steps: EditStep[] };

const toDraft = (w: Workflow): Draft => ({
  id: w.id,
  name: w.name,
  maxLoops: w.maxLoops,
  steps: [...w.steps]
    .sort((a, b) => a.position - b.position)
    .map(({ position, agentId, inLoop, isGate, postComment, saveReport }) => ({ position, agentId, inLoop, isGate, postComment, saveReport })),
});

function WorkflowEditor({ project, agents, draft, onClose }: { project: Project; agents: Agent[]; draft: Draft; onClose: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const [d, setD] = useState<Draft>(draft);
  const [newAgent, setNewAgent] = useState<number | null>(null);
  const agentOptions = agents.map((a) => ({ value: a.id, label: `${a.name} (${a.mode})` }));
  const setSteps = (steps: EditStep[]): void => setD((old) => ({ ...old, steps }));
  const patchStep = (index: number, patch: Partial<EditStep>): void => setSteps(d.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      const body = { pmProjectId: project.pmProjectId, name: d.name.trim(), maxLoops: d.maxLoops, steps: d.steps };
      if (d.id === null) {
        await api.createWorkflow(body);
      } else {
        await api.updateWorkflow(d.id, body);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workflows', project.pmProjectId] });
      onClose();
    },
  });
  const arrow = 'inline-flex size-7 items-center justify-center rounded-md border border-gray-300 text-xs disabled:opacity-30 dark:border-gray-700';

  return (
    <Card title={d.id === null ? 'New workflow' : `Edit workflow: ${draft.name}`}>
      <div className="flex flex-wrap gap-4">
        <Field label="Name">
          <input className={input} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </Field>
        <Field label="Max loops" hint="How many rounds the loop may run, 1 to 10.">
          <input type="number" min={1} max={10} className={`${input} w-28`} value={d.maxLoops} onChange={(e) => setD({ ...d, maxLoops: Number(e.target.value) })} />
        </Field>
      </div>
      <p className={`text-xs ${muted}`}>
        Loop steps form one block and repeat until the gate says READY. The gate must be a read agent inside the loop.
      </p>
      <div className="space-y-2">
        {d.steps.length === 0 && <Empty>No steps yet. Add an agent below.</Empty>}
        {d.steps.map((s, i) => (
          <div
            key={i}
            className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm ${s.inLoop ? 'border-indigo-300 bg-indigo-50/60 dark:border-indigo-500/40 dark:bg-indigo-500/5' : 'border-gray-200 dark:border-gray-800'}`}
          >
            <span className="w-6 font-mono text-xs">{i + 1}.</span>
            <div className="w-56">
              <Select
                value={s.agentId}
                options={agentOptions}
                onChange={(v) => {
                  if (v !== null) {
                    patchStep(i, { agentId: v });
                  }
                }}
              />
            </div>
            <button type="button" className={arrow} aria-label="Move up" disabled={i === 0} onClick={() => setSteps(moveStep(d.steps, i, -1))}>↑</button>
            <button type="button" className={arrow} aria-label="Move down" disabled={i === d.steps.length - 1} onClick={() => setSteps(moveStep(d.steps, i, 1))}>↓</button>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" className={checkbox} checked={s.inLoop} onChange={() => setSteps(toggleLoop(d.steps, i))} />
              Loop
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name={`gate-${d.id ?? 'new'}`} className={checkbox} checked={s.isGate} disabled={!s.inLoop} onChange={() => setSteps(setGate(d.steps, i))} />
              Gate
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" className={checkbox} checked={s.postComment} onChange={(e) => patchStep(i, { postComment: e.target.checked })} />
              PM comment
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" className={checkbox} checked={s.saveReport} onChange={(e) => patchStep(i, { saveReport: e.target.checked })} />
              Report
            </label>
            <button type="button" className={`${link} ml-auto`} onClick={() => setSteps(removeStep(d.steps, i))}>Remove</button>
          </div>
        ))}
      </div>
      <div className="flex items-end gap-3">
        <div className="w-64">
          <Select value={newAgent} options={agentOptions} onChange={setNewAgent} placeholder="Choose an agent" />
        </div>
        <button
          type="button"
          className={button}
          disabled={newAgent === null}
          onClick={() => {
            if (newAgent !== null) {
              setSteps(addStep(d.steps, newAgent));
            }
          }}
        >
          Add step
        </button>
      </div>
      <ErrorText error={save.error} />
      <div className="flex justify-between">
        <button type="button" className={button} onClick={onClose}>Cancel</button>
        <button type="button" className={primaryButton} onClick={() => save.mutate()} disabled={save.isPending}>Save</button>
      </div>
    </Card>
  );
}

const ledgerColumns: DataTableColumnDef<LedgerEntry>[] = [
  { id: 'date', header: 'Date', cell: ({ row }) => formatDateTime(row.original.createdAt) },
  { id: 'outcome', header: 'Outcome', cell: ({ row }) => row.original.outcome },
  { id: 'summary', header: 'Summary', cell: ({ row }) => row.original.summary },
  {
    id: 'pr',
    header: 'PR',
    cell: ({ row }) =>
      row.original.prUrl ? (
        <a className={link} href={row.original.prUrl} target="_blank" rel="noreferrer">
          {row.original.prState ?? 'open'}
        </a>
      ) : (
        ''
      ),
  },
];

function Ledger({ laneId }: { laneId: number }): ReactElement {
  const ledger = useLedger(laneId);
  if (!ledger.data) {
    return <Loading query={ledger} />;
  }
  return (
    <DataTable
      columns={ledgerColumns}
      data={ledger.data}
      emptyText="No scheduled runs yet."
      mobileCard={(e) => (
        <div className="space-y-1 px-4 py-3 text-sm">
          <p className={`text-xs ${muted}`}>{formatDateTime(e.createdAt)} · {e.outcome}</p>
          <p>{e.summary}</p>
        </div>
      )}
    />
  );
}

function TriggerRow({ lane, workflowName, listName, onEdit }: { lane: Lane; workflowName: string; listName: string; onEdit: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const [showLedger, setShowLedger] = useState(false);
  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['lanes'] });
    void queryClient.invalidateQueries({ queryKey: ['runs'] });
  };
  const toggle = useMutation({ mutationFn: () => api.updateLane(lane.id, { enabled: !lane.enabled }), onSuccess: invalidate });
  const runNow = useMutation({ mutationFn: () => api.runLaneNow(lane.id), onSuccess: invalidate });
  const isCron = lane.source === 'cron';

  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-800 dark:bg-gray-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-medium">{isCron ? lane.name : listName}</span>
        <span className={muted}>
          {isCron ? <span className="font-mono">cron {lane.cron}</span> : 'PM list'} · workflow {workflowName}
        </span>
        <label className="flex items-center gap-2">
          <input type="checkbox" className={checkbox} checked={lane.enabled} onChange={() => toggle.mutate()} />
          Enabled
        </label>
        <div className="flex items-center gap-3">
          {isCron && (
            <>
              <button type="button" className={button} onClick={() => runNow.mutate()} disabled={runNow.isPending}>Run now</button>
              <button type="button" className={link} onClick={() => setShowLedger(!showLedger)}>{showLedger ? 'Hide ledger' : 'Ledger'}</button>
            </>
          )}
          <button type="button" className={link} onClick={onEdit}>Edit</button>
        </div>
      </div>
      <ErrorText error={toggle.error ?? runNow.error} />
      {runNow.isSuccess && <p className="text-xs text-green-700 dark:text-green-400">Started.</p>}
      {isCron && showLedger && <Ledger laneId={lane.id} />}
    </div>
  );
}

export function ProjectWorkflows({ project, lanes }: { project: Project; lanes: Lane[] }): ReactElement {
  const queryClient = useQueryClient();
  const workflows = useWorkflows(project.pmProjectId);
  const agents = useAgents();
  const lists = usePmLists(project.pmProjectId);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [laneForm, setLaneForm] = useState<{ lane?: Lane } | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteWorkflow(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['workflows', project.pmProjectId] }),
  });
  const agentName = (id: number): string => agents.data?.find((a) => a.id === id)?.name ?? `#${id}`;
  const workflowName = (id: number): string => workflows.data?.find((w) => w.id === id)?.name ?? `#${id}`;
  const listName = (id: number | null): string => lists.data?.find((l) => l.id === id)?.name ?? `#${id}`;

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Workflows</h2>
          <button type="button" className={button} onClick={() => setEditing({ id: null, name: '', maxLoops: 3, steps: [] })} disabled={editing !== null}>
            Add workflow
          </button>
        </div>
        <p className={`text-sm ${muted}`}>A workflow is a sequence of agents. Agents are shared by all projects and edited on the Agents page.</p>
        <Loading query={workflows} />
        <ErrorText error={agents.error ?? remove.error} />
        {editing && agents.data && <WorkflowEditor project={project} agents={agents.data} draft={editing} onClose={() => setEditing(null)} />}
        {workflows.data && workflows.data.length === 0 && <Empty>No workflows yet.</Empty>}
        {workflows.data?.map((w) => (
          <div key={w.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-800 dark:bg-gray-900">
            <span className="font-medium">{w.name}</span>
            <span className={muted}>
              {[...w.steps]
                .sort((a, b) => a.position - b.position)
                .map((s) => `${agentName(s.agentId)}${s.isGate ? ' (gate)' : ''}${s.inLoop ? ' ↻' : ''}`)
                .join(' → ')}
              {w.steps.some((s) => s.inLoop) && ` · max ${w.maxLoops} loops`}
            </span>
            <div className="flex items-center gap-3">
              <button type="button" className={link} onClick={() => setEditing(toDraft(w))} disabled={editing !== null}>Edit</button>
              <button type="button" className={dangerButton} onClick={() => remove.mutate(w.id)} disabled={remove.isPending}>Delete</button>
            </div>
          </div>
        ))}
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Triggers</h2>
          <button type="button" className={button} onClick={() => setLaneForm({})}>Add trigger</button>
        </div>
        <p className={`text-sm ${muted}`}>A trigger starts a workflow: a task in a PM list, or a cron schedule. A disabled trigger is skipped.</p>
        {lanes.length === 0 && <p className="text-sm text-amber-700 dark:text-amber-400">No triggers yet. The agent takes nothing in this project.</p>}
        {lanes.map((l) => (
          <TriggerRow key={l.id} lane={l} workflowName={workflowName(l.workflowId)} listName={listName(l.pmTaskListId)} onEdit={() => setLaneForm({ lane: l })} />
        ))}
      </section>
      {laneForm && <AgentListForm project={project} lane={laneForm.lane} onClose={() => setLaneForm(null)} />}
    </div>
  );
}
