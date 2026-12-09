import { useState, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Lane, Project } from '@harness/shared';
import { api, usePmLists, useSettings } from '../lib/api';
import { button, ErrorText, Field, input, primaryButton } from '../lib/ui';
import { emptyWizard, stepErrors, type WizardValues } from '../lib/wizard';
import { AgentFields, HINT_AGENT_LIST } from './AgentFields';
import { Modal } from './Modal';
import { RepoPanel, useRepoStatus } from './RepoPanel';
import { Select } from './Select';

type Step = 1 | 2 | 3;

const fromExisting = (project?: Project, lane?: Lane): WizardValues =>
  project
    ? {
        pmProjectId: project.pmProjectId,
        repoPath: project.repoPath,
        baseBranch: project.baseBranch,
        checkCommand: project.checkCommand ?? '',
        agentListId: lane?.pmTaskListId,
        inProgressListId: project.inProgressListId ?? undefined,
        inReviewListId: project.inReviewListId ?? undefined,
        model: lane?.model ?? emptyWizard.model,
        effort: lane?.effort ?? emptyWizard.effort,
        enabled: lane?.enabled ?? true,
      }
    : emptyWizard;

export function ProjectWizard({ project, lane, onClose }: { project?: Project; lane?: Lane; onClose: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>(1);
  const [v, setV] = useState<WizardValues>(() => fromExisting(project, lane));
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const pmProjects = useQuery({ queryKey: ['pmProjects'], queryFn: api.pmProjects });
  const lists = usePmLists(v.pmProjectId);
  const settings = useSettings();
  const repo = useRepoStatus(v.repoPath.trim(), v.baseBranch.trim());
  const pmProject = pmProjects.data?.find((p) => p.id === v.pmProjectId);

  const listOptions = (lists.data ?? []).map((l) => ({ value: l.id, label: l.name }));
  const set = (patch: Partial<WizardValues>): void => setV((old) => ({ ...old, ...patch }));
  const listName = (id?: number): string => lists.data?.find((l) => l.id === id)?.name ?? '';

  const save = useMutation({
    mutationFn: async (): Promise<void> => {
      const name = pmProjects.data?.find((p) => p.id === v.pmProjectId)?.name ?? project?.name ?? '';
      const saveProject = async (): Promise<void> => {
        await api.saveProject({
          pmProjectId: v.pmProjectId as number,
          name,
          repoPath: v.repoPath.trim(),
          baseBranch: v.baseBranch.trim(),
          checkCommand: v.checkCommand.trim() === '' ? null : v.checkCommand.trim(),
          inProgressListName: '',
          inReviewListName: '',
          inProgressListId: v.inProgressListId as number,
          inReviewListId: v.inReviewListId as number,
          blockedListId: project?.blockedListId ?? null,
        });
        void queryClient.invalidateQueries({ queryKey: ['projects'] });
      };
      const body = {
        pmProjectId: v.pmProjectId as number,
        pmTaskListId: v.agentListId as number,
        name: listName(v.agentListId),
        model: v.model,
        effort: v.effort,
        enabled: v.enabled,
      };
      const saveLane = async (): Promise<void> => {
        if (lane) {
          await api.updateLane(lane.id, body);
        } else {
          await api.createLane(body);
        }
      };
      await saveProject();
      try {
        await saveLane();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown error';
        throw new Error(`The project was saved, but the agent list was not: ${message}`);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lanes'] });
      setDone(true);
    },
  });
  const enable = useMutation({
    mutationFn: () => api.saveSettings({ enabled: true }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['settings'] }),
  });

  const next = (): void => {
    const e = stepErrors(step, v, lists.data ?? []);
    if (step === 1 && e.length === 0 && repo.data?.state !== 'ready') {
      e.push('The path must be a git repo with the base branch. Initialize it above, or fix the path or branch.');
    }
    setErrors(e);
    if (e.length > 0) {
      return;
    }
    if (step < 3) {
      setStep((step + 1) as Step);
    } else {
      save.mutate();
    }
  };

  if (done) {
    return (
      <Modal open title="Project is set up" onClose={onClose}>
        <div className="space-y-4 p-6 text-sm">
          <p>When you put a task in the {listName(v.agentListId)} list, the agent picks it up within 2 minutes.</p>
          {settings.data && !settings.data.enabled && (
            <div className="space-y-2">
              <p>The agent is currently off and takes no tasks.</p>
              <button type="button" className={primaryButton} onClick={() => enable.mutate()} disabled={enable.isPending || enable.isSuccess}>
                {enable.isSuccess ? 'Agent is on' : 'Turn agent on'}
              </button>
              <ErrorText error={enable.error} />
            </div>
          )}
          <button type="button" className={button} onClick={onClose}>Close</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open title={project ? `Project settings: ${project.name}` : 'New project'} onClose={onClose}>
      <div className="space-y-5 p-6">
        <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">Step {step} of 3</p>
        {step === 1 && (
          <>
            <Field label="PM project" hint="The project in the project manager that the agent takes tasks from.">
              <Select
                value={v.pmProjectId ?? null}
                options={(pmProjects.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
                onChange={(id) => set({ pmProjectId: id ?? undefined, agentListId: undefined, inProgressListId: undefined, inReviewListId: undefined })}
                placeholder="Choose a project"
                disabled={project !== undefined}
              />
            </Field>
            <Field label="Path to the local git repo" hint="The agent works in a separate folder inside this repo and does not touch your files.">
              <input className={`${input} font-mono`} value={v.repoPath} onChange={(e) => set({ repoPath: e.target.value })} placeholder="/home/user/projects/name" />
            </Field>
            <Field label="Base branch" hint="The branch the agent creates its own branch from for each task.">
              <input className={`${input} font-mono`} value={v.baseBranch} onChange={(e) => set({ baseBranch: e.target.value })} />
            </Field>
            <RepoPanel path={v.repoPath.trim()} branch={v.baseBranch.trim()} suggestedRemote={pmProject?.repoUrl ?? null} />
            <Field
              label="Check command (optional)"
              hint="Applies to the whole project. Runs after the agent. If it fails, the task is sent back and blocked. Empty: no check, success as soon as the agent changes something."
            >
              <input className={`${input} font-mono`} value={v.checkCommand} onChange={(e) => set({ checkCommand: e.target.value })} placeholder="e.g. composer test" />
            </Field>
          </>
        )}
        {step === 2 && (
          <>
            <ErrorText error={lists.error} />
            <Field label="Agent list" hint={HINT_AGENT_LIST}>
              <Select value={v.agentListId ?? null} options={listOptions} onChange={(id) => set({ agentListId: id ?? undefined })} placeholder="Choose a list" />
            </Field>
            <Field label="In progress list" hint="The agent moves the task here as soon as it starts.">
              <Select value={v.inProgressListId ?? null} options={listOptions} onChange={(id) => set({ inProgressListId: id ?? undefined })} placeholder="Choose a list" />
            </Field>
            <Field label="Review list" hint="The task lands here when the agent finishes; you review the branch and merge it.">
              <Select value={v.inReviewListId ?? null} options={listOptions} onChange={(id) => set({ inReviewListId: id ?? undefined })} placeholder="Choose a list" />
            </Field>
          </>
        )}
        {step === 3 && <AgentFields model={v.model} effort={v.effort} enabled={v.enabled} onChange={set} />}
        {errors.length > 0 && (
          <ul className="list-inside list-disc text-sm text-red-600 dark:text-red-400">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
        <ErrorText error={save.error} />
        <div className="flex justify-between">
          <button type="button" className={button} onClick={() => (step === 1 ? onClose() : setStep((step - 1) as Step))}>
            {step === 1 ? 'Cancel' : 'Back'}
          </button>
          <button type="button" className={primaryButton} onClick={next} disabled={save.isPending}>
            {step === 3 ? 'Save' : 'Next'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
