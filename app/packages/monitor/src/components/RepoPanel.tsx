import { useState, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type RepoStatus } from '../lib/api';
import { ErrorText, input, muted, primaryButton } from '../lib/ui';

export const repoQueryKey = (path: string, branch: string): unknown[] => ['repoStatus', path, branch];

export function useRepoStatus(path: string, branch: string): { data?: RepoStatus; isLoading: boolean } {
  const enabled = path.startsWith('/') && branch !== '';
  return useQuery({ queryKey: repoQueryKey(path, branch), queryFn: () => api.repoStatus(path, branch), enabled });
}

export function RepoPanel({ path, branch, suggestedRemote }: { path: string; branch: string; suggestedRemote: string | null }): ReactElement | null {
  const queryClient = useQueryClient();
  const status = useRepoStatus(path, branch);
  const [remote, setRemote] = useState<string | null>(null);
  const remoteValue = remote ?? suggestedRemote ?? '';
  const init = useMutation({
    mutationFn: () => api.initRepo({ path, baseBranch: branch, remoteUrl: remoteValue.trim() === '' ? null : remoteValue.trim() }),
    onSuccess: (data) => queryClient.setQueryData(repoQueryKey(path, branch), data),
  });

  if (!status.data) {
    return null;
  }
  const { state, remote: currentRemote } = status.data;
  if (state === 'ready') {
    return (
      <div className="space-y-1 rounded-lg border border-green-300 bg-green-50 p-4 text-sm dark:border-green-500/40 dark:bg-green-500/10">
        <p className="font-medium text-green-800 dark:text-green-300">Git repo is ready on branch {branch}</p>
        <p className={muted}>
          Remote: <span className="font-mono break-all">{currentRemote ?? 'none'}</span>
        </p>
      </div>
    );
  }
  if (state === 'noBranch') {
    return (
      <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
        This git repo has no branch "{branch}". Enter an existing branch.
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
      <div className="space-y-1">
        <p className="font-medium text-amber-900 dark:text-amber-200">
          {state === 'missing' ? 'This folder does not exist yet' : 'This folder is not a git repo yet'}
        </p>
        <p className={muted}>
          Initialize creates the folder if needed, runs git init on branch {branch}, makes an empty first commit and adds the remote. Nothing is pushed.
        </p>
      </div>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-gray-700 dark:text-gray-300">Remote URL{suggestedRemote ? ' (from the PM project)' : ' (optional)'}</span>
        <input
          className={`${input} block w-full font-mono`}
          value={remoteValue}
          onChange={(e) => setRemote(e.target.value)}
          placeholder="https://github.com/owner/repo.git"
        />
      </label>
      <div className="flex justify-end">
        <button type="button" className={primaryButton} onClick={() => init.mutate()} disabled={init.isPending}>
          {init.isPending ? 'Initializing...' : 'Initialize git repo'}
        </button>
      </div>
      <ErrorText error={init.error} />
    </div>
  );
}
