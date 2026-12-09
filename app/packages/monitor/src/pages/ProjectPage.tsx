import { useState, type ReactElement } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Lane } from '@harness/shared';
import { AgentListForm } from '../components/AgentListForm';
import { BoardColumn } from '../components/BoardColumn';
import { ProjectWizard } from '../components/ProjectWizard';
import { api, useBlocks, useLanes, usePmLists, useProjects, useRuns } from '../lib/api';
import { classifyBoard } from '../lib/board';
import { button, checkbox, ErrorText, link, Loading, muted, PageHeader } from '../lib/ui';
import { ProjectCatalog } from './ProjectCatalog';

export function ProjectPage(): ReactElement {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();
  const projects = useProjects();
  const lanes = useLanes();
  const runs = useRuns();
  const blocks = useBlocks();
  const project = projects.data?.find((p) => p.pmProjectId === id);
  const lists = usePmLists(project ? id : undefined);
  const [tab, setTab] = useState<'board' | 'catalog'>('board');
  const [wizard, setWizard] = useState(false);
  const [laneForm, setLaneForm] = useState<{ lane?: Lane } | null>(null);
  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['lanes'] });
    void queryClient.invalidateQueries({ queryKey: ['blocks'] });
  };
  const unblock = useMutation({ mutationFn: api.unblock, onSuccess: invalidate });
  const toggle = useMutation({ mutationFn: (l: Lane) => api.updateLane(l.id, { enabled: !l.enabled }), onSuccess: invalidate });

  if (projects.isLoading) {
    return <Loading query={projects} />;
  }
  if (!project) {
    return (
      <p className="text-sm">
        Projekat ne postoji. <Link to="/" className={link}>Nazad na početnu</Link>
      </p>
    );
  }
  const projectLanes = (lanes.data ?? []).filter((l) => l.pmProjectId === id);
  const listName = (listId: number): string => lists.data?.find((l) => l.id === listId)?.name ?? `#${listId}`;
  const agentListNames = projectLanes.map((l) => listName(l.pmTaskListId)).join(', ') || 'za agenta';

  let board: ReactElement;
  if (lists.error) {
    board = <ErrorText error={lists.error} />;
  } else if (!lists.data || !lanes.data || !runs.data || !blocks.data) {
    board = <p className={`text-sm ${muted}`}>Učitavanje...</p>;
  } else {
    const b = classifyBoard(project, lists.data, lanes.data, runs.data, blocks.data);
    board = (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <BoardColumn
          title="Čeka agenta"
          intro="Agent uzima odozgo, jedan po jedan po listi."
          empty={projectLanes.length === 0 ? 'Dodaj listu za agenta ispod table.' : `Prebaci task u listu ${agentListNames} u PM-u da bi ga agent uzeo.`}
          tasks={b.waiting}
        />
        <BoardColumn title="Radi" empty="Agent trenutno ne radi na ovom projektu." tasks={b.working} render={() => <p className={`text-xs ${muted}`}>Klik na ime otvara uživo log.</p>} />
        <BoardColumn
          title="Za pregled"
          empty="Ovde stižu taskovi koje je agent završio."
          tasks={b.review}
          render={(t) => t.run && <p className="font-mono text-xs">{t.run.branch}</p>}
        />
        <BoardColumn
          title="Blokirano"
          empty="Nema blokiranih taskova."
          tasks={b.blocked}
          render={(t) => (
            <>
              <p className="text-xs text-red-600 dark:text-red-400">{t.block?.reason}</p>
              <button type="button" className={button} onClick={() => unblock.mutate(t.id)} disabled={unblock.isPending}>Odblokiraj</button>
              <p className={`text-xs ${muted}`}>Agent će ga ponovo uzeti, u istom folderu i grani.</p>
            </>
          )}
        />
      </div>
    );
  }

  const tabClass = (active: boolean): string =>
    `border-b-2 px-3 py-2 text-sm font-medium ${active ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300' : `border-transparent ${muted}`}`;

  return (
    <div className="space-y-6">
      <PageHeader title={project.name} description={`${project.repoPath} · grana ${project.baseBranch}`}>
        <button type="button" className={button} onClick={() => setWizard(true)}>Podešavanja projekta</button>
      </PageHeader>
      <nav className="flex gap-2 border-b border-gray-200 dark:border-gray-800">
        <button type="button" className={tabClass(tab === 'board')} onClick={() => setTab('board')}>Tabla</button>
        <button type="button" className={tabClass(tab === 'catalog')} onClick={() => setTab('catalog')}>Katalog</button>
      </nav>
      {tab === 'catalog' ? (
        <ProjectCatalog pmProjectId={id} />
      ) : (
        <>
          {board}
          <ErrorText error={unblock.error ?? toggle.error} />
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Liste za agenta</h2>
              <button type="button" className={button} onClick={() => setLaneForm({})}>Dodaj još jednu listu</button>
            </div>
            <p className={`text-sm ${muted}`}>Agent uzima taskove samo iz ovih listi. Isključena lista se preskače.</p>
            {projectLanes.length === 0 && <p className="text-sm text-amber-700 dark:text-amber-400">Nema nijedne liste. Agent u ovom projektu ništa ne uzima.</p>}
            {projectLanes.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-800 dark:bg-gray-900">
                <span className="font-medium">{listName(l.pmTaskListId)}</span>
                <span className={muted}>{l.model} · effort {l.effort}</span>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className={checkbox} checked={l.enabled} onChange={() => toggle.mutate(l)} />
                  Uključena
                </label>
                <button type="button" className={link} onClick={() => setLaneForm({ lane: l })}>Izmeni</button>
              </div>
            ))}
          </section>
        </>
      )}
      {wizard && <ProjectWizard project={project} lane={projectLanes[0]} onClose={() => setWizard(false)} />}
      {laneForm && <AgentListForm project={project} lane={laneForm.lane} onClose={() => setLaneForm(null)} />}
    </div>
  );
}
