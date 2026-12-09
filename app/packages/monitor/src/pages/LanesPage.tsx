import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EFFORTS, MODELS, type Effort, type Lane, type Model } from '@harness/shared';
import { api, useLanes, useProjects } from '../lib/api';
import { Card, Empty, ErrorText, Field, Loading, PageHeader, checkbox, dangerButton, input, muted, primaryButton, row, table, tableWrap, td, th } from '../lib/ui';

function LaneRow({ lane, projectName }: { lane: Lane; projectName: string }) {
  const queryClient = useQueryClient();
  const lists = useQuery({
    queryKey: ['pm-lists', lane.pmProjectId],
    queryFn: () => api.pmLists(lane.pmProjectId),
  });
  const listName = lists.data?.find((l) => l.id === lane.pmTaskListId)?.name ?? `#${lane.pmTaskListId}`;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['lanes'] });
  const save = useMutation({
    mutationFn: (patch: Partial<Lane>) => api.updateLane(lane.id, patch),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteLane(lane.id),
    onSuccess: refresh,
  });
  return (
    <tr className={row}>
      <td className={`${td} font-medium`}>{lane.name}</td>
      <td className={`${td} ${muted}`}>{projectName}</td>
      <td className={`${td} ${muted}`}>{listName}</td>
      <td className={td}>
        <select className={input} value={lane.model} onChange={(e) => save.mutate({ model: e.target.value as Model })}>
          {MODELS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </td>
      <td className={td}>
        <select className={input} value={lane.effort} onChange={(e) => save.mutate({ effort: e.target.value as Effort })}>
          {EFFORTS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </td>
      <td className={td}>
        <input className={checkbox} type="checkbox" checked={lane.enabled} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
      </td>
      <td className={td}>
        <button className={dangerButton} disabled={remove.isPending} onClick={() => window.confirm(`Obrisati liniju "${lane.name}"?`) && remove.mutate()}>
          Obriši
        </button>
        <ErrorText error={save.error ?? remove.error} />
      </td>
    </tr>
  );
}

function NewLaneForm() {
  const queryClient = useQueryClient();
  const pmProjects = useQuery({
    queryKey: ['pm-projects'],
    queryFn: api.pmProjects,
  });
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [listId, setListId] = useState<number | null>(null);
  const [model, setModel] = useState<Model>('sonnet');
  const [effort, setEffort] = useState<Effort>('medium');
  const [enabled, setEnabled] = useState(false);
  const lists = useQuery({
    queryKey: ['pm-lists', projectId],
    queryFn: () => api.pmLists(projectId!),
    enabled: projectId !== null,
  });
  const create = useMutation({
    mutationFn: api.createLane,
    onSuccess: () => {
      setName('');
      setListId(null);
      void queryClient.invalidateQueries({ queryKey: ['lanes'] });
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (projectId === null || listId === null) return;
    create.mutate({
      pmProjectId: projectId,
      pmTaskListId: listId,
      name,
      model,
      effort,
      enabled,
    });
  };

  return (
    <form onSubmit={submit} className="mt-2 max-w-3xl">
      <Card
        title="Nova linija"
        footer={
          <button className={primaryButton} type="submit" disabled={create.isPending || projectId === null || listId === null}>
            Sačuvaj liniju
          </button>
        }
      >
        <Field label="Naziv">
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="PM projekat">
          <select
            className={input}
            value={projectId ?? ''}
            onChange={(e) => {
              setProjectId(e.target.value === '' ? null : Number(e.target.value));
              setListId(null);
            }}
            required
          >
            <option value="">Izaberi projekat</option>
            {(pmProjects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Agent lista">
          <select className={input} value={listId ?? ''} onChange={(e) => setListId(e.target.value === '' ? null : Number(e.target.value))} disabled={projectId === null} required>
            <option value="">Izaberi listu</option>
            {(lists.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex flex-col gap-4 sm:flex-row">
          <Field label="Model">
            <select className={input} value={model} onChange={(e) => setModel(e.target.value as Model)}>
              {MODELS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
          <Field label="Effort">
            <select className={input} value={effort} onChange={(e) => setEffort(e.target.value as Effort)}>
              {EFFORTS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input className={checkbox} type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Uključena
        </label>
        <ErrorText error={pmProjects.error ?? lists.error ?? create.error} />
      </Card>
    </form>
  );
}

export function LanesPage() {
  const lanes = useLanes();
  const projects = useProjects();
  const pmProjects = useQuery({
    queryKey: ['pm-projects'],
    queryFn: api.pmProjects,
  });
  const projectNames = new Map((pmProjects.data ?? []).map((p) => [p.id, p.name]));
  for (const p of projects.data ?? []) if (!projectNames.has(p.pmProjectId)) projectNames.set(p.pmProjectId, p.name);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Linije" description="PM liste iz kojih agent uzima taskove, sa modelom i effortom." />
      <Loading query={lanes} />
      {lanes.data && lanes.data.length === 0 && <Empty>Još nema linija.</Empty>}
      {lanes.data && lanes.data.length > 0 && (
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr>
                <th className={th}>Naziv</th>
                <th className={th}>Projekat</th>
                <th className={th}>Lista</th>
                <th className={th}>Model</th>
                <th className={th}>Effort</th>
                <th className={th}>Uključena</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {lanes.data.map((l) => (
                <LaneRow key={l.id} lane={l} projectName={projectNames.get(l.pmProjectId) ?? `#${l.pmProjectId}`} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <NewLaneForm />
    </div>
  );
}
