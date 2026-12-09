import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { BoardTask } from '../lib/board';
import { link, muted } from '../lib/ui';

export function BoardColumn({
  title,
  list,
  intro,
  empty,
  tasks,
  render,
}: {
  title: string;
  list?: ReactNode;
  intro?: string;
  empty: ReactNode;
  tasks: BoardTask[];
  render?: (task: BoardTask) => ReactNode;
}): ReactElement {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-900/60">
      <h3 className="flex items-center justify-between px-1 text-sm font-semibold">
        {title}
        <span className={`text-xs ${muted}`}>{tasks.length}</span>
      </h3>
      {list}
      {intro && <p className={`px-1 text-xs ${muted}`}>{intro}</p>}
      {tasks.length === 0 && <p className={`px-1 py-4 text-center text-xs ${muted}`}>{empty}</p>}
      {tasks.map((t) => (
        <article key={t.id} className="space-y-1.5 rounded-lg border border-gray-200 bg-white p-3 text-sm shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium">{t.run ? <Link to={`/runs/${t.run.id}`} className={link}>{t.name}</Link> : t.name}</span>
            {t.next && <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">next</span>}
          </div>
          <p className={`text-xs ${muted}`}>#{t.id}{t.listName && ` · ${t.listName}`}</p>
          {render?.(t)}
        </article>
      ))}
    </section>
  );
}
