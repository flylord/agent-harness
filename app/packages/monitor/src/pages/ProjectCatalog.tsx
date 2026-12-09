import type { ReactElement, ReactNode } from 'react';
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react';
import { useQuery } from '@tanstack/react-query';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from '../lib/api';
import { ErrorText, link, muted } from '../lib/ui';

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
  const page = useQuery({
    queryKey: ['catalog', pmProjectId],
    queryFn: () => api.projectCatalog(pmProjectId),
    retry: false,
  });

  if (page.isLoading) {
    return <p className={`text-sm ${muted}`}>Učitavanje…</p>;
  }
  if (page.error) {
    return <ErrorText error={page.error} />;
  }
  return (
    <div>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {readable(page.data?.markdown ?? '')}
      </ReactMarkdown>
      <p className={`mt-4 text-xs ${muted}`}>catalog/project_docs/project_catalog/{page.data?.file}</p>
    </div>
  );
}

const tabClass =
  'cursor-pointer border-b-2 border-transparent px-4 py-3 text-sm font-medium text-gray-500 outline-none hover:text-gray-800 data-selected:border-indigo-600 data-selected:text-indigo-600 dark:text-gray-400 dark:hover:text-gray-200 dark:data-selected:border-indigo-400 dark:data-selected:text-indigo-400';

export function ProjectTabs({ pmProjectId, settings }: { pmProjectId: number; settings: ReactNode }): ReactElement {
  return (
    <TabGroup>
      <TabList className="flex border-b border-gray-200 px-2 dark:border-gray-800">
        <Tab className={tabClass}>Podešavanja</Tab>
        <Tab className={tabClass}>Katalog</Tab>
      </TabList>
      <TabPanels>
        <TabPanel>{settings}</TabPanel>
        <TabPanel className="p-5">
          <ProjectCatalog pmProjectId={pmProjectId} />
        </TabPanel>
      </TabPanels>
    </TabGroup>
  );
}
