import type { ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from '../lib/api';
import { button, ErrorText, link, muted } from '../lib/ui';
import { formatDateTime } from '../lib/format';

const components: Components = {
  h1: ({ children }): ReactElement => <h1 className="mt-2 mb-3 text-lg font-semibold text-gray-900 dark:text-white">{children}</h1>,
  h2: ({ children }): ReactElement => <h2 className="mt-5 mb-2 text-base font-semibold text-gray-900 dark:text-white">{children}</h2>,
  h3: ({ children }): ReactElement => <h3 className="mt-4 mb-2 text-sm font-semibold text-gray-900 dark:text-white">{children}</h3>,
  p: ({ children }): ReactElement => <p className="mb-3 text-sm leading-6 text-gray-700 dark:text-gray-300">{children}</p>,
  ul: ({ children }): ReactElement => <ul className="mb-3 list-disc pl-5 text-sm text-gray-700 dark:text-gray-300">{children}</ul>,
  ol: ({ children }): ReactElement => <ol className="mb-3 list-decimal pl-5 text-sm text-gray-700 dark:text-gray-300">{children}</ol>,
  a: ({ children, href }): ReactElement => (
    <a href={href} className={link} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  code: ({ children }): ReactElement => (
    <code className="rounded bg-gray-100 px-1 py-0.5 font-mono text-xs text-gray-800 dark:bg-gray-800 dark:text-gray-200">{children}</code>
  ),
  table: ({ children }): ReactElement => (
    <div className="mb-4 overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }): ReactElement => (
    <th className="border-b border-gray-200 bg-gray-50 px-3 py-2 text-left font-semibold text-gray-600 dark:border-gray-800 dark:bg-gray-900/60 dark:text-gray-400">
      {children}
    </th>
  ),
  td: ({ children }): ReactElement => <td className="border-b border-gray-100 px-3 py-2 align-top text-gray-700 dark:border-gray-800 dark:text-gray-300">{children}</td>,
};

function readable(markdown: string): string {
  return markdown.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!--[\s\S]*?-->\n?/g, '');
}

export function ProjectCatalog({ pmProjectId }: { pmProjectId: number }): ReactElement {
  const queryClient = useQueryClient();
  const job = useQuery({
    queryKey: ['catalogJob', pmProjectId],
    queryFn: () => api.catalogJob(pmProjectId),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 3000 : false),
  });
  const running = job.data?.status === 'running';
  const page = useQuery({
    queryKey: ['catalog', pmProjectId, job.data?.status, job.data?.finishedAt],
    queryFn: () => api.projectCatalog(pmProjectId),
    retry: false,
  });
  const sync = useMutation({
    mutationFn: () => api.syncCatalog(pmProjectId),
    onSuccess: (data) => queryClient.setQueryData(['catalogJob', pmProjectId], data),
  });

  let status: ReactElement | null = null;
  if (running) {
    status = <p className="text-sm text-blue-700 dark:text-blue-300">Generating the catalog page. This takes a few minutes; you can leave this page.</p>;
  } else if (job.data?.status === 'failed') {
    status = <p className="text-sm text-red-600 dark:text-red-400">Last sync failed: {job.data.error}</p>;
  } else if (job.data?.finishedAt) {
    status = <p className={`text-xs ${muted}`}>Last sync {formatDateTime(job.data.finishedAt)}</p>;
  }

  let body: ReactElement;
  if (page.isLoading) {
    body = <p className={`text-sm ${muted}`}>Loading...</p>;
  } else if (page.error) {
    body = <ErrorText error={page.error} />;
  } else if (!page.data) {
    body = (
      <p className={`rounded-xl border border-dashed border-gray-300 px-4 py-8 text-center text-sm dark:border-gray-700 ${muted}`}>
        {running ? 'The page appears here when the sync finishes.' : 'This project is not in the catalog yet. Press Sync to generate its page.'}
      </p>
    );
  } else {
    body = (
      <div>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {readable(page.data.markdown)}
        </ReactMarkdown>
        <p className={`mt-4 text-xs ${muted}`}>catalog/project_docs/project_catalog/{page.data.file}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>{status}</div>
        <button type="button" className={button} onClick={() => sync.mutate()} disabled={running || sync.isPending}>
          {running ? 'Syncing...' : 'Sync'}
        </button>
      </div>
      <ErrorText error={sync.error ?? job.error} />
      {body}
    </div>
  );
}
