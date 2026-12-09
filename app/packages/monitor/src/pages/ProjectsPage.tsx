import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Project } from '@harness/shared';
import { api, useProjects } from '../lib/api';
import { Card, ErrorText, Field, Loading, PageHeader, SuccessText, input, primaryButton } from '../lib/ui';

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
  const pmProjects = useQuery({
    queryKey: ['pm-projects'],
    queryFn: api.pmProjects,
    enabled: isNew,
  });
  const [draft, setDraft] = useState<Project>(initial);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api.saveProject({
        ...draft,
        checkCommand: draft.checkCommand?.trim() ? draft.checkCommand : null,
      }),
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
    <form onSubmit={submit} className="max-w-3xl">
      <Card
        title={isNew ? 'Novi projekat' : draft.name}
        footer={
          <>
            <button className={primaryButton} type="submit" disabled={save.isPending || (isNew && draft.pmProjectId === 0)}>
              Sačuvaj projekat
            </button>
            {saved && <SuccessText>Sačuvano.</SuccessText>}
          </>
        }
      >
        {isNew && (
          <Field label="PM projekat">
            <select
              className={input}
              value={draft.pmProjectId || ''}
              onChange={(e) => {
                const p = pmProjects.data?.find((x) => x.id === Number(e.target.value));
                setDraft((d) => ({
                  ...d,
                  pmProjectId: p?.id ?? 0,
                  name: p?.name ?? '',
                }));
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
        <div className="flex flex-col gap-4 sm:flex-row">
          <Field label="Lista In Progress">
            <input className={input} value={draft.inProgressListName} onChange={(e) => set('inProgressListName', e.target.value)} required />
          </Field>
          <Field label="Lista In Review">
            <input className={input} value={draft.inReviewListName} onChange={(e) => set('inReviewListName', e.target.value)} required />
          </Field>
        </div>
        <ErrorText error={isNew ? (pmProjects.error ?? save.error) : save.error} />
      </Card>
    </form>
  );
}

export function ProjectsPage() {
  const projects = useProjects();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Projekti" description="Repozitorijumi povezani sa projektima iz PM-a." />
      <Loading query={projects} />
      {(projects.data ?? []).map((p) => (
        <ProjectForm key={p.pmProjectId} initial={p} isNew={false} />
      ))}
      {projects.data && <ProjectForm key={`new-${projects.data.length}`} initial={EMPTY} isNew />}
    </div>
  );
}
