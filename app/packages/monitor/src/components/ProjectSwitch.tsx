import type { ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Project } from '@harness/shared';
import { api } from '../lib/api';
import { ErrorText } from '../lib/ui';

export function ProjectSwitch({ project }: { project: Project }): ReactElement {
  const queryClient = useQueryClient();
  const on = project.enabled === true;
  const toggle = useMutation({
    mutationFn: () => api.setProjectEnabled(project.pmProjectId, !on),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['projects'] }),
  });
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => toggle.mutate()}
        disabled={toggle.isPending}
        className="flex items-center gap-2 rounded-full text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
      >
        <span className={`relative h-6 w-11 rounded-full transition ${on ? 'bg-green-600' : 'bg-gray-300 dark:bg-gray-700'}`}>
          <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition ${on ? 'translate-x-5' : ''}`} />
        </span>
        <span className={on ? 'text-green-700 dark:text-green-400' : 'text-gray-500 dark:text-gray-400'}>{on ? 'Agent on' : 'Agent off'}</span>
      </button>
      <ErrorText error={toggle.error} />
    </div>
  );
}
