import { useState, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Lane, Project } from '@harness/shared';
import { api, useLanes, usePmLists, useSettings } from '../lib/api';
import { button, ErrorText, Field, input, primaryButton } from '../lib/ui';
import { emptyWizard, stepErrors, type WizardValues } from '../lib/wizard';
import { AgentFields, HINT_AGENT_LIST } from './AgentFields';
import { Modal } from './Modal';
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
  const lanes = useLanes();
  const ctx = {
    otherAgentLists: (lanes.data ?? []).filter((l) => l.pmProjectId === v.pmProjectId && l.id !== lane?.id).map((l) => l.pmTaskListId),
    editedAgentList: lane?.pmTaskListId,
    currentStatusLists: [project?.inProgressListId, project?.inReviewListId].filter((id): id is number => id !== null && id !== undefined),
  };
  const listOptions = (lists.data ?? []).map((l) => ({
    value: l.id,
    label: l.name,
    disabled: l.finishedTask,
    note: l.finishedTask ? 'lista završenih taskova' : undefined,
  }));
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
      const statusTakesOwn = lane !== undefined && [v.inProgressListId, v.inReviewListId].includes(lane.pmTaskListId);
      if (statusTakesOwn) {
        await saveLane();
        await saveProject();
        return;
      }
      await saveProject();
      try {
        await saveLane();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'nepoznata greška';
        throw new Error(`Projekat je sačuvan, ali lista za agenta nije: ${message}`);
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
    const e = stepErrors(step, v, lists.data ?? [], ctx);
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
      <Modal open title="Projekat je podešen" onClose={onClose}>
        <div className="space-y-4 p-6 text-sm">
          <p>Kad staviš task u listu {listName(v.agentListId)}, agent ga uzima u roku od 2 minuta.</p>
          {settings.data && !settings.data.enabled && (
            <div className="space-y-2">
              <p>Agent je sada isključen i ne uzima nijedan task.</p>
              <button type="button" className={primaryButton} onClick={() => enable.mutate()} disabled={enable.isPending || enable.isSuccess}>
                {enable.isSuccess ? 'Agent je uključen' : 'Uključi agenta'}
              </button>
              <ErrorText error={enable.error} />
            </div>
          )}
          <button type="button" className={button} onClick={onClose}>Zatvori</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open title={project ? `Podešavanja projekta ${project.name}` : 'Novi projekat'} onClose={onClose}>
      <div className="space-y-5 p-6">
        <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">Korak {step} od 3</p>
        {step === 1 && (
          <>
            <Field label="PM projekat" hint="Projekat u project manageru iz kog agent uzima taskove.">
              <Select
                value={v.pmProjectId ?? null}
                options={(pmProjects.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
                onChange={(id) => set({ pmProjectId: id ?? undefined, agentListId: undefined, inProgressListId: undefined, inReviewListId: undefined })}
                placeholder="Izaberi projekat"
                disabled={project !== undefined}
              />
            </Field>
            <Field label="Putanja do lokalnog git repoa" hint="Agent radi u zasebnom folderu unutar ovog repoa, tvoje fajlove ne dira.">
              <input className={`${input} font-mono`} value={v.repoPath} onChange={(e) => set({ repoPath: e.target.value })} placeholder="/home/korisnik/projects/ime" />
            </Field>
            <Field label="Osnovna grana" hint="Grana od koje agent pravi svoju granu za svaki task.">
              <input className={`${input} font-mono`} value={v.baseBranch} onChange={(e) => set({ baseBranch: e.target.value })} />
            </Field>
            <Field
              label="Komanda provere (opciono)"
              hint="Važi za ceo projekat. Pokreće se posle agenta. Ako padne, task se vraća i blokira. Prazno: bez provere, uspeh čim agent nešto izmeni."
            >
              <input className={`${input} font-mono`} value={v.checkCommand} onChange={(e) => set({ checkCommand: e.target.value })} placeholder="npr. composer test" />
            </Field>
          </>
        )}
        {step === 2 && (
          <>
            <ErrorText error={lists.error} />
            <Field label="Lista za agenta" hint={HINT_AGENT_LIST}>
              <Select value={v.agentListId ?? null} options={listOptions} onChange={(id) => set({ agentListId: id ?? undefined })} placeholder="Izaberi listu" />
            </Field>
            <Field label="Lista dok radi" hint="Agent premešta task ovde čim počne.">
              <Select value={v.inProgressListId ?? null} options={listOptions} onChange={(id) => set({ inProgressListId: id ?? undefined })} placeholder="Izaberi listu" />
            </Field>
            <Field label="Lista za pregled" hint="Ovde stiže task kad agent završi; ti pregledaš granu i mergeuješ.">
              <Select value={v.inReviewListId ?? null} options={listOptions} onChange={(id) => set({ inReviewListId: id ?? undefined })} placeholder="Izaberi listu" />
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
            {step === 1 ? 'Otkaži' : 'Nazad'}
          </button>
          <button type="button" className={primaryButton} onClick={next} disabled={save.isPending}>
            {step === 3 ? 'Sačuvaj' : 'Dalje'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
