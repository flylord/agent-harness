import { useState, type ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Lane, LaneSource, Project } from '@harness/shared';
import { api, usePmLists, useWorkflows } from '../lib/api';
import { button, ErrorText, Field, input, primaryButton } from '../lib/ui';
import { AgentFields, HINT_AGENT_LIST } from './AgentFields';
import { Modal } from './Modal';
import { Select } from './Select';

export function AgentListForm({ project, lane, onClose }: { project: Project; lane?: Lane; onClose: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const lists = usePmLists(project.pmProjectId);
  const workflows = useWorkflows(project.pmProjectId);
  const [source, setSource] = useState<LaneSource>(lane?.source ?? 'pm_list');
  const [listId, setListId] = useState<number | null>(lane?.pmTaskListId ?? null);
  const [workflowId, setWorkflowId] = useState<number | null>(lane?.workflowId ?? null);
  const [name, setName] = useState(lane?.name ?? '');
  const [cron, setCron] = useState(lane?.cron ?? '');
  const [cronInstructions, setCronInstructions] = useState(lane?.cronInstructions ?? '');
  const [enabled, setEnabled] = useState(lane?.enabled ?? true);
  const options = (lists.data ?? []).map((l) => ({ value: l.id, label: l.name }));
  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      if (workflowId === null) {
        throw new Error('Choose a workflow.');
      }
      if (source === 'pm_list' && listId === null) {
        throw new Error('Choose an agent list.');
      }
      const body = {
        pmProjectId: project.pmProjectId,
        workflowId,
        source,
        enabled,
        pmTaskListId: source === 'pm_list' ? listId : null,
        name: source === 'pm_list' ? (options.find((o) => o.value === listId)?.label ?? '') : name.trim(),
        cron: source === 'cron' ? cron.trim() : null,
        cronInstructions: source === 'cron' ? cronInstructions.trim() : null,
      };
      if (lane) {
        await api.updateLane(lane.id, body);
      } else {
        await api.createLane(body);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lanes'] });
      onClose();
    },
  });

  return (
    <Modal open title={lane ? 'Edit trigger' : 'Add trigger'} onClose={onClose}>
      <div className="space-y-5 p-6">
        <ErrorText error={lists.error ?? workflows.error} />
        <Field label="Source" hint="A PM list gives the agent tasks; a cron schedule starts the workflow on its own.">
          <Select<LaneSource>
            value={source}
            options={[
              { value: 'pm_list', label: 'PM list' },
              { value: 'cron', label: 'Cron schedule' },
            ]}
            onChange={(v) => {
              if (v !== null) {
                setSource(v);
              }
            }}
          />
        </Field>
        <Field label="Workflow" hint="The steps that run for each task or scheduled run.">
          <Select value={workflowId} options={(workflows.data ?? []).map((w) => ({ value: w.id, label: w.name }))} onChange={setWorkflowId} placeholder="Choose a workflow" />
        </Field>
        {source === 'pm_list' ? (
          <Field label="Agent list" hint={HINT_AGENT_LIST}>
            <Select value={listId} options={options} onChange={setListId} placeholder="Choose a list" />
          </Field>
        ) : (
          <>
            <Field label="Name">
              <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Test gap sweeper" />
            </Field>
            <Field label="Cron expression" hint="Five fields: minute, hour, day of month, month, day of week. Example: 0 3 * * 1">
              <input className={`${input} font-mono`} value={cron} onChange={(e) => setCron(e.target.value)} placeholder="0 3 * * *" />
            </Field>
            <Field label="Instructions" hint="What the workflow should do on each scheduled run.">
              <textarea className={`${input} min-h-32`} value={cronInstructions} onChange={(e) => setCronInstructions(e.target.value)} />
            </Field>
          </>
        )}
        <AgentFields enabled={enabled} onChange={(p) => setEnabled(p.enabled ?? enabled)} />
        <ErrorText error={save.error} />
        <div className="flex justify-between">
          <button type="button" className={button} onClick={onClose}>Cancel</button>
          <button type="button" className={primaryButton} onClick={() => save.mutate()} disabled={save.isPending}>Save</button>
        </div>
      </div>
    </Modal>
  );
}
