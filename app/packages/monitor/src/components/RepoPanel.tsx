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
      <p className="text-sm text-green-700 dark:text-green-400">
        Git repo is ready on branch {branch}. {currentRemote ? `Remote: ${currentRemote}` : 'No remote.'}
      </p>
    );
  }
  if (state === 'noBranch') {
    return <p className="text-sm text-red-600 dark:text-red-400">This git repo has no branch "{branch}". Pick an existing branch.</p>;
  }
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
      <p>{state === 'missing' ? 'This folder does not exist.' : 'This folder is not a git repo.'} The agent needs a git repo to work in.</p>
      <p className={muted}>Initialize creates the folder if needed, runs git init on branch {branch}, makes an empty first commit and adds the remote. Nothing is pushed.</p>
      <input className={`${input} font-mono`} value={remoteValue} onChange={(e) => setRemote(e.target.value)} placeholder="https://github.com/owner/repo.git (optional)" />
      <button type="button" className={primaryButton} onClick={() => init.mutate()} disabled={init.isPending}>
        Initialize git repo
      </button>
      <ErrorText error={init.error} />
    </div>
  );
}
