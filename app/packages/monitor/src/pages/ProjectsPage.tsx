import { useEffect, useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Project } from '@harness/shared';
import { api, useProjects } from '../lib/api';
import { Select } from '../components/Select';
import { DataTable, type DataTableColumnDef } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { ProjectTabs } from './ProjectCatalog';
import { ErrorText, Field, Loading, PageHeader, input, muted, primaryButton } from '../lib/ui';

const PAGE_SIZE = 25;

const EMPTY: Project = {
  pmProjectId: 0,
  name: '',
  repoPath: '',
  baseBranch: 'master',
  checkCommand: null,
  inProgressListName: '',
  inReviewListName: '',
  inProgressListId: null,
  inReviewListId: null,
};

function ProjectForm({ initial, isNew, onSaved }: { initial: Project; isNew: boolean; onSaved: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const pmProjects = useQuery({
    queryKey: ['pm-projects'],
    queryFn: api.pmProjects,
    enabled: isNew,
  });
  const [draft, setDraft] = useState<Project>(initial);
  const pmLists = useQuery({
    queryKey: ['pm-lists', draft.pmProjectId],
    queryFn: () => api.pmLists(draft.pmProjectId),
    enabled: draft.pmProjectId > 0,
  });
  const listOptions = (pmLists.data ?? []).filter((l) => !l.finishedTask).map((l) => ({ value: l.id, label: l.name }));
  const pickList = (idKey: 'inProgressListId' | 'inReviewListId', nameKey: 'inProgressListName' | 'inReviewListName', v: number | null): void => {
    const list = pmLists.data?.find((l) => l.id === v);
    setDraft((d) => ({ ...d, [idKey]: list?.id ?? null, [nameKey]: list?.name ?? '' }));
  };
  useEffect(() => {
    const data = pmLists.data;
    if (!data) return;
    const byName = (name: string): number | null => data.find((l) => !l.finishedTask && l.name === name)?.id ?? null;
    setDraft((d) => ({
      ...d,
      inProgressListId: d.inProgressListId ?? byName(d.inProgressListName),
      inReviewListId: d.inReviewListId ?? byName(d.inReviewListName),
    }));
  }, [pmLists.data]);
  const listsChosen = draft.inProgressListId !== null && draft.inReviewListId !== null;
  const save = useMutation({
    mutationFn: () =>
      api.saveProject({
        ...draft,
        checkCommand: draft.checkCommand?.trim() ? draft.checkCommand : null,
      }),
    onSuccess: (): void => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      onSaved();
    },
  });
  const set = <K extends keyof Project>(key: K, value: Project[K]): void => {
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={submit}>
      <div className="flex flex-col gap-4 p-5">
        {isNew && (
          <Field label="PM projekat">
            <Select
              value={draft.pmProjectId || null}
              options={(pmProjects.data ?? []).map((p) => ({
                value: p.id,
                label: p.name,
              }))}
              onChange={(v): void => {
                const p = pmProjects.data?.find((x) => x.id === v);
                setDraft((d) => ({
                  ...d,
                  pmProjectId: p?.id ?? 0,
                  name: p?.name ?? '',
                  inProgressListId: null,
                  inProgressListName: '',
                  inReviewListId: null,
                  inReviewListName: '',
                }));
              }}
              placeholder="Izaberi projekat"
            />
          </Field>
        )}
        <Field label="Putanja do projekta (lokalni git folder)">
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
            <Select
              value={draft.inProgressListId}
              options={listOptions}
              onChange={(v): void => pickList('inProgressListId', 'inProgressListName', v)}
              placeholder={draft.pmProjectId > 0 ? (pmLists.isLoading ? 'Učitavanje…' : 'Izaberi listu') : 'Prvo izaberi projekat'}
              disabled={draft.pmProjectId === 0 || pmLists.isLoading}
            />
          </Field>
          <Field label="Lista In Review">
            <Select
              value={draft.inReviewListId}
              options={listOptions}
              onChange={(v): void => pickList('inReviewListId', 'inReviewListName', v)}
              placeholder={draft.pmProjectId > 0 ? (pmLists.isLoading ? 'Učitavanje…' : 'Izaberi listu') : 'Prvo izaberi projekat'}
              disabled={draft.pmProjectId === 0 || pmLists.isLoading}
            />
          </Field>
        </div>
        <ErrorText error={(isNew ? pmProjects.error : null) ?? pmLists.error ?? save.error} />
      </div>
      <div className="flex items-center justify-end gap-3 border-t border-gray-200 bg-gray-50 px-5 py-3 dark:border-gray-800 dark:bg-gray-900/60">
        <button className={primaryButton} type="submit" disabled={save.isPending || draft.pmProjectId === 0 || !listsChosen}>
          Sačuvaj projekat
        </button>
      </div>
    </form>
  );
}

const mono = 'font-mono text-xs';

const columns: DataTableColumnDef<Project>[] = [
  { id: 'name', header: 'PM projekat', cell: ({ row }): ReactElement => <span className="font-medium">{row.original.name}</span> },
  { id: 'repoPath', header: 'Putanja', cell: ({ row }): ReactElement => <span className={mono}>{row.original.repoPath}</span> },
  { id: 'baseBranch', header: 'Grana', cell: ({ row }): ReactElement => <span className={mono}>{row.original.baseBranch}</span> },
  {
    id: 'checkCommand',
    header: 'Provera',
    cell: ({ row }): ReactElement =>
      row.original.checkCommand ? <span className={mono}>{row.original.checkCommand}</span> : <span className={muted}>nema</span>,
  },
  { id: 'inProgress', header: 'Lista In Progress', accessorFn: (p): string => p.inProgressListName },
  { id: 'inReview', header: 'Lista In Review', accessorFn: (p): string => p.inReviewListName },
];

function matches(p: Project, term: string): boolean {
  return [p.name, p.repoPath, p.baseBranch].some((v) => v.toLowerCase().includes(term));
}

export function ProjectsPage(): ReactElement {
  const projects = useProjects();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Project | null>(null);
  const [creating, setCreating] = useState(false);

  const all = projects.data ?? [];
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term === '') {
      return all;
    }
    return all.filter((p) => matches(p, term));
  }, [all, search]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const close = (): void => {
    setEditing(null);
    setCreating(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Projekti" description="Repozitorijumi povezani sa projektima iz PM-a.">
        <button type="button" className={primaryButton} onClick={(): void => setCreating(true)}>
          Novi projekat
        </button>
      </PageHeader>
      <Loading query={projects} />
      {projects.data && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              className={`${input} w-full max-w-sm`}
              placeholder="Pretraga po nazivu, putanji ili grani"
              value={search}
              onChange={(e): void => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            <span className={`text-sm ${muted}`}>
              {filtered.length} od {all.length}
            </span>
          </div>
          <DataTable
            columns={columns}
            data={visible}
            onRowClick={setEditing}
            emptyText={all.length === 0 ? 'Nema povezanih projekata.' : 'Nijedan projekat ne odgovara pretrazi.'}
            pagination={{ page: current, limit: PAGE_SIZE, total: filtered.length, onPageChange: setPage }}
            mobileCard={(p): ReactElement => (
              <div className="flex flex-col gap-1 p-4">
                <span className="font-medium text-gray-900 dark:text-white">{p.name}</span>
                <span className={`${mono} ${muted}`}>{p.repoPath}</span>
                <span className={`text-sm ${muted}`}>Grana: {p.baseBranch}</span>
                <span className={`text-sm ${muted}`}>In Progress: {p.inProgressListName}</span>
                <span className={`text-sm ${muted}`}>In Review: {p.inReviewListName}</span>
              </div>
            )}
          />
        </>
      )}
      <Modal open={editing !== null || creating} title={editing ? editing.name : 'Novi projekat'} onClose={close}>
        {editing && (
          <ProjectTabs
            key={editing.pmProjectId}
            pmProjectId={editing.pmProjectId}
            settings={<ProjectForm initial={editing} isNew={false} onSaved={close} />}
          />
        )}
        {creating && <ProjectForm key="new" initial={EMPTY} isNew onSaved={close} />}
      </Modal>
    </div>
  );
}
