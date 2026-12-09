import { useState, type ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Effort, Lane, Model, Project } from '@harness/shared';
import { api, usePmLists } from '../lib/api';
import { button, ErrorText, Field, primaryButton } from '../lib/ui';
import { AgentFields, HINT_AGENT_LIST } from './AgentFields';
import { Modal } from './Modal';
import { Select } from './Select';

export function AgentListForm({ project, lane, onClose }: { project: Project; lane?: Lane; onClose: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const lists = usePmLists(project.pmProjectId);
  const [listId, setListId] = useState<number | null>(lane?.pmTaskListId ?? null);
  const [cfg, setCfg] = useState<{ model: Model; effort: Effort; enabled: boolean }>({
    model: lane?.model ?? 'sonnet',
    effort: lane?.effort ?? 'medium',
    enabled: lane?.enabled ?? true,
  });
  const options = (lists.data ?? []).map((l) => ({ value: l.id, label: l.name }));
  const save = useMutation({
    mutationFn: async () => {
      if (listId === null) {
        throw new Error('Choose an agent list.');
      }
      const body = {
        pmProjectId: project.pmProjectId,
        pmTaskListId: listId,
        name: options.find((o) => o.value === listId)?.label ?? '',
        ...cfg,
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
    <Modal open title={lane ? 'Edit agent list' : 'Add agent list'} onClose={onClose}>
      <div className="space-y-5 p-6">
        <ErrorText error={lists.error} />
        <Field label="Agent list" hint={HINT_AGENT_LIST}>
          <Select value={listId} options={options} onChange={setListId} placeholder="Choose a list" />
        </Field>
        <AgentFields {...cfg} onChange={(p) => setCfg((old) => ({ ...old, ...p }))} />
        <ErrorText error={save.error} />
        <div className="flex justify-between">
          <button type="button" className={button} onClick={onClose}>Cancel</button>
          <button type="button" className={primaryButton} onClick={() => save.mutate()} disabled={save.isPending}>Save</button>
        </div>
      </div>
    </Modal>
  );
}
