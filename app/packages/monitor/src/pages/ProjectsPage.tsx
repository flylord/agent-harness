import { useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import type { Project } from '@harness/shared';
import { AgentListForm } from '../components/AgentListForm';
import { AgentStatusBanner } from '../components/AgentStatusBanner';
import { ProjectWizard } from '../components/ProjectWizard';
import { useBlocks, useLanes, usePmLists, useProjects, useRuns } from '../lib/api';
import { boardCounts, classifyBoard } from '../lib/board';
import { ProjectSwitch } from '../components/ProjectSwitch';
import { button, Empty, link, Loading, muted, primaryButton } from '../lib/ui';

function ProjectCard({ project, onSetup }: { project: Project; onSetup: () => void }): ReactElement {
  const lanes = useLanes();
  const runs = useRuns();
  const blocks = useBlocks();
  const configured = (lanes.data ?? []).some((l) => l.pmProjectId === project.pmProjectId);
  const lists = usePmLists(configured ? project.pmProjectId : undefined);

  let body: ReactElement;
  if (!configured) {
    body = (
      <>
        <p className="text-sm text-amber-700 dark:text-amber-400">No agent list. The agent takes nothing here.</p>
        <button type="button" className={primaryButton} onClick={onSetup}>Continue</button>
      </>
    );
  } else if (lists.error) {
    body = <p className="text-sm text-red-600 dark:text-red-400">The PM is unavailable, tasks cannot be shown.</p>;
  } else {
    const c = lists.data && lanes.data && runs.data && blocks.data
      ? boardCounts(classifyBoard(project, lists.data, lanes.data, runs.data, blocks.data))
      : null;
    body = (
      <>
        <p className={`text-sm ${muted}`}>
          {c ? `Waiting ${c.waiting} · Working ${c.working} · In review ${c.review} · Blocked ${c.blocked}` : 'Loading...'}
        </p>
        <Link to={`/projects/${project.pmProjectId}`} className={button}>Open</Link>
      </>
    );
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <div>
        <Link to={`/projects/${project.pmProjectId}`} className={`${link} text-base`}>{project.name}</Link>
        <p className={`font-mono text-xs ${muted}`}>{project.repoPath}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        {body}
        <ProjectSwitch project={project} />
      </div>
    </section>
  );
}

export function ProjectsPage(): ReactElement {
  const projects = useProjects();
  const [wizard, setWizard] = useState(false);
  const [setup, setSetup] = useState<Project | null>(null);
  return (
    <div className="space-y-8">
      <p className="max-w-3xl text-base">
        The agent takes tasks on its own from the PM list you assign to it. It plans first and asks when the task is unclear, then works in the project root on a branch for the task, runs a review, pushes the branch and opens a pull request before it moves the task to your review list. You merge it.
      </p>
      <AgentStatusBanner />
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Projects</h2>
          <button type="button" className={primaryButton} onClick={() => setWizard(true)}>+ Add project</button>
        </div>
        <Loading query={projects} />
        {projects.data?.length === 0 && (
          <Empty>
            Add your first project: connect a PM project to a local git repo.{' '}
            <button type="button" className={link} onClick={() => setWizard(true)}>Add project</button>
          </Empty>
        )}
        {projects.data?.map((p) => <ProjectCard key={p.pmProjectId} project={p} onSetup={() => setSetup(p)} />)}
      </div>
      {wizard && <ProjectWizard onClose={() => setWizard(false)} />}
      {setup && <AgentListForm project={setup} onClose={() => setSetup(null)} />}
    </div>
  );
}
