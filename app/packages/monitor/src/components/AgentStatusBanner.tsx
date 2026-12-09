import { useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { agentStatus, type AgentStatus } from '../lib/agentStatus';
import { api, useLanes, useProjects, useRuns, useSettings } from '../lib/api';
import { useNow } from '../lib/useNow';
import { ErrorText, link, primaryButton } from '../lib/ui';
import { AgentListForm } from './AgentListForm';
import { ProjectWizard } from './ProjectWizard';

const time = (d: Date): string => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const TONE: Record<AgentStatus['kind'], string> = {
  disabled: 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40',
  noLanes: 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
  paused: 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
  offHours: 'border-gray-300 bg-gray-50 dark:border-gray-700 dark:bg-gray-900',
  working: 'border-blue-300 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/40',
  ready: 'border-green-300 bg-green-50 dark:border-green-900 dark:bg-green-950/40',
};
const DOT: Record<AgentStatus['kind'], string> = {
  disabled: 'bg-red-500',
  noLanes: 'bg-amber-500',
  paused: 'bg-amber-500',
  offHours: 'bg-gray-400',
  working: 'bg-blue-500 animate-pulse',
  ready: 'bg-green-500',
};

export function AgentStatusBanner(): ReactElement | null {
  const queryClient = useQueryClient();
  const settings = useSettings();
  const lanes = useLanes();
  const runs = useRuns();
  const now = useNow(true);
  const projects = useProjects();
  const [wizard, setWizard] = useState(false);
  const enable = useMutation({
    mutationFn: () => api.saveSettings({ enabled: true }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['settings'] }),
  });
  if (!settings.data || !lanes.data || !runs.data) {
    return <ErrorText error={settings.error ?? lanes.error ?? runs.error} />;
  }
  const unconfigured = projects.data?.find((p) => !lanes.data.some((l) => l.pmProjectId === p.pmProjectId));
  const s = agentStatus(settings.data, lanes.data, runs.data, new Date(now));

  let text: ReactElement | string;
  let action: ReactElement | null = null;
  switch (s.kind) {
    case 'disabled':
      text = 'The agent is off. It takes no tasks.';
      action = <button type="button" className={primaryButton} onClick={() => enable.mutate()} disabled={enable.isPending}>Turn agent on</button>;
      break;
    case 'noLanes':
      text = 'The agent is on, but has no list to take tasks from.';
      action = <button type="button" className={primaryButton} onClick={() => setWizard(true)}>Set up project</button>;
      break;
    case 'paused':
      text = `Paused until ${time(s.until)} because of the Claude account limit.`;
      break;
    case 'offHours':
      text = `Outside working hours (${s.start} to ${s.end}). Resumes at ${s.resumesAt}.`;
      action = <Link to="/settings" className={link}>Change working hours</Link>;
      break;
    case 'working':
      text = (
        <>
          Working on {s.runs.length} {s.runs.length === 1 ? 'task' : 'tasks'}:{' '}
          {s.runs.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ', '}
              <Link to={`/runs/${r.id}`} className={link}>{r.taskName}</Link>
            </span>
          ))}
        </>
      );
      break;
    case 'ready':
      text = 'Ready. Checks the lists every 2 minutes.';
      break;
  }

  return (
    <div className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border px-5 py-4 ${TONE[s.kind]}`}>
      <p className="flex items-center gap-3 text-sm font-medium">
        <span className={`size-2.5 shrink-0 rounded-full ${DOT[s.kind]}`} />
        <span>{text}</span>
      </p>
      {action}
      <ErrorText error={enable.error} />
      {wizard && unconfigured && <AgentListForm project={unconfigured} onClose={() => setWizard(false)} />}
      {wizard && !unconfigured && <ProjectWizard onClose={() => setWizard(false)} />}
    </div>
  );
}
