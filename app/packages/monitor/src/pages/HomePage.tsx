import { useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import type { Project } from '@harness/shared';
import { AgentListForm } from '../components/AgentListForm';
import { AgentStatusBanner } from '../components/AgentStatusBanner';
import { ProjectWizard } from '../components/ProjectWizard';
import { useBlocks, useLanes, usePmLists, useProjects, useRuns } from '../lib/api';
import { boardCounts, classifyBoard } from '../lib/board';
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
        <p className="text-sm text-amber-700 dark:text-amber-400">Nema liste za agenta. Agent ovde ništa ne uzima.</p>
        <button type="button" className={primaryButton} onClick={onSetup}>Nastavi</button>
      </>
    );
  } else if (lists.error) {
    body = <p className="text-sm text-red-600 dark:text-red-400">PM nije dostupan, taskovi se ne mogu prikazati.</p>;
  } else {
    const c = lists.data && lanes.data && runs.data && blocks.data
      ? boardCounts(classifyBoard(project, lists.data, lanes.data, runs.data, blocks.data))
      : null;
    body = (
      <>
        <p className={`text-sm ${muted}`}>
          {c ? `Čeka ${c.waiting} · Radi ${c.working} · Za pregled ${c.review} · Blokirano ${c.blocked}` : 'Učitavanje...'}
        </p>
        <Link to={`/projects/${project.pmProjectId}`} className={button}>Otvori</Link>
      </>
    );
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <div>
        <Link to={`/projects/${project.pmProjectId}`} className={`${link} text-base`}>{project.name}</Link>
        <p className={`font-mono text-xs ${muted}`}>{project.repoPath}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">{body}</div>
    </section>
  );
}

export function HomePage(): ReactElement {
  const projects = useProjects();
  const [wizard, setWizard] = useState(false);
  const [setup, setSetup] = useState<Project | null>(null);
  return (
    <div className="space-y-8">
      <p className="max-w-3xl text-base">
        Agent sam uzima taskove iz PM liste koju mu dodeliš, piše kod na posebnoj grani i vraća task u tvoju listu za pregled. Merge radiš ti.
      </p>
      <AgentStatusBanner />
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Projekti</h2>
          <button type="button" className={primaryButton} onClick={() => setWizard(true)}>+ Dodaj projekat</button>
        </div>
        <Loading query={projects} />
        {projects.data?.length === 0 && (
          <Empty>
            Dodaj prvi projekat: poveži PM projekat sa lokalnim git repoom.{' '}
            <button type="button" className={link} onClick={() => setWizard(true)}>Dodaj projekat</button>
          </Empty>
        )}
        {projects.data?.map((p) => <ProjectCard key={p.pmProjectId} project={p} onSetup={() => setSetup(p)} />)}
      </div>
      {wizard && <ProjectWizard onClose={() => setWizard(false)} />}
      {setup && <AgentListForm project={setup} onClose={() => setSetup(null)} />}
    </div>
  );
}
