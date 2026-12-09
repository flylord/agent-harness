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
        Project does not exist. <Link to="/" className={link}>Back to home</Link>
      </p>
    );
  }
  const projectLanes = (lanes.data ?? []).filter((l) => l.pmProjectId === id);
  const listName = (listId: number): string => lists.data?.find((l) => l.id === listId)?.name ?? `#${listId}`;
  const agentListNames = projectLanes.map((l) => listName(l.pmTaskListId)).join(', ') || 'agent';

  let board: ReactElement;
  if (lists.error) {
    board = <ErrorText error={lists.error} />;
  } else if (!lists.data || !lanes.data || !runs.data || !blocks.data) {
    board = <p className={`text-sm ${muted}`}>Loading...</p>;
  } else {
    const b = classifyBoard(project, lists.data, lanes.data, runs.data, blocks.data);
    board = (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <BoardColumn
          title="Waiting for agent"
          intro="The agent takes tasks from the top, one at a time per list."
          empty={projectLanes.length === 0 ? 'Add an agent list below the board.' : `Move a task to the ${agentListNames} list in the PM for the agent to pick it up.`}
          tasks={b.waiting}
        />
        <BoardColumn title="Working" empty="The agent is not working on this project right now." tasks={b.working} render={() => <p className={`text-xs ${muted}`}>Click the name to open the live log.</p>} />
        <BoardColumn
          title="In review"
          empty="Tasks the agent has finished land here."
          tasks={b.review}
          render={(t) => t.run && <p className="font-mono text-xs">{t.run.branch}</p>}
        />
        <BoardColumn
          title="Blocked"
          empty="No blocked tasks."
          tasks={b.blocked}
          render={(t) => (
            <>
              <p className="text-xs text-red-600 dark:text-red-400">{t.block?.reason}</p>
              <button type="button" className={button} onClick={() => unblock.mutate(t.id)} disabled={unblock.isPending}>Unblock</button>
              <p className={`text-xs ${muted}`}>The agent will pick it up again, in the same folder and branch.</p>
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
      <PageHeader title={project.name} description={`${project.repoPath} · branch ${project.baseBranch}`}>
        <button type="button" className={button} onClick={() => setWizard(true)}>Project settings</button>
      </PageHeader>
      <nav className="flex gap-2 border-b border-gray-200 dark:border-gray-800">
        <button type="button" className={tabClass(tab === 'board')} onClick={() => setTab('board')}>Board</button>
        <button type="button" className={tabClass(tab === 'catalog')} onClick={() => setTab('catalog')}>Catalog</button>
      </nav>
      {tab === 'catalog' ? (
        <ProjectCatalog pmProjectId={id} />
      ) : (
        <>
          {board}
          <ErrorText error={unblock.error ?? toggle.error} />
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Agent lists</h2>
              <button type="button" className={button} onClick={() => setLaneForm({})}>Add another list</button>
            </div>
            <p className={`text-sm ${muted}`}>The agent takes tasks only from these lists. A disabled list is skipped.</p>
            {projectLanes.length === 0 && <p className="text-sm text-amber-700 dark:text-amber-400">No lists yet. The agent takes nothing in this project.</p>}
            {projectLanes.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-800 dark:bg-gray-900">
                <span className="font-medium">{listName(l.pmTaskListId)}</span>
                <span className={muted}>{l.model} · effort {l.effort}</span>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className={checkbox} checked={l.enabled} onChange={() => toggle.mutate(l)} />
                  Enabled
                </label>
                <button type="button" className={link} onClick={() => setLaneForm({ lane: l })}>Edit</button>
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
