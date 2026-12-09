import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Project } from '@harness/shared';
import { api, useProjects } from '../lib/api';
import { ErrorText, Field, Loading, button, input } from '../lib/ui';

const EMPTY: Project = {
  pmProjectId: 0,
  name: '',
  repoPath: '',
  baseBranch: 'main',
  checkCommand: null,
  inProgressListName: 'In Progress',
  inReviewListName: 'In Review',
};

function ProjectForm({ initial, isNew }: { initial: Project; isNew: boolean }) {
  const queryClient = useQueryClient();
  const pmProjects = useQuery({ queryKey: ['pm-projects'], queryFn: api.pmProjects, enabled: isNew });
  const [draft, setDraft] = useState<Project>(initial);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => api.saveProject({ ...draft, checkCommand: draft.checkCommand?.trim() ? draft.checkCommand : null }),
    onSuccess: () => {
      setSaved(true);
      if (isNew) setDraft(EMPTY);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });
  const set = <K extends keyof Project>(key: K, value: Project[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-3 rounded border border-gray-300 bg-white p-4">
      <h2 className="font-semibold">{isNew ? 'Novi projekat' : draft.name}</h2>
      {isNew && (
        <Field label="PM projekat">
          <select
            className={input}
            value={draft.pmProjectId || ''}
            onChange={(e) => {
              const p = pmProjects.data?.find((x) => x.id === Number(e.target.value));
              setDraft((d) => ({ ...d, pmProjectId: p?.id ?? 0, name: p?.name ?? '' }));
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
      )}
      <Field label="Putanja repozitorijuma">
        <input className={`${input} font-mono`} value={draft.repoPath} onChange={(e) => set('repoPath', e.target.value)} required />
      </Field>
      <Field label="Osnovna grana">
        <input className={`${input} font-mono`} value={draft.baseBranch} onChange={(e) => set('baseBranch', e.target.value)} required />
      </Field>
      <Field label="Komanda provere (opciono)">
        <input className={`${input} font-mono`} value={draft.checkCommand ?? ''} onChange={(e) => set('checkCommand', e.target.value)} />
      </Field>
      <div className="flex gap-4">
        <Field label="Lista In Progress">
          <input className={input} value={draft.inProgressListName} onChange={(e) => set('inProgressListName', e.target.value)} required />
        </Field>
        <Field label="Lista In Review">
          <input className={input} value={draft.inReviewListName} onChange={(e) => set('inReviewListName', e.target.value)} required />
        </Field>
      </div>
      <ErrorText error={isNew ? (pmProjects.error ?? save.error) : save.error} />
      <div className="flex items-center gap-3">
        <button className={button} type="submit" disabled={save.isPending || (isNew && draft.pmProjectId === 0)}>
          Sačuvaj projekat
        </button>
        {saved && <span className="text-green-700">Sačuvano.</span>}
      </div>
    </form>
  );
}

export function ProjectsPage() {
  const projects = useProjects();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold">Projekti</h1>
      <Loading query={projects} />
      {(projects.data ?? []).map((p) => (
        <ProjectForm key={p.pmProjectId} initial={p} isNew={false} />
      ))}
      {projects.data && <ProjectForm key={`new-${projects.data.length}`} initial={EMPTY} isNew />}
    </div>
  );
}
