import type { ReactNode } from 'react';
import type { RunStatus } from '@harness/shared';
import { STATUS_LABEL } from './format';

export const input =
  'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm transition placeholder:text-gray-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100 dark:focus:border-indigo-400';
export const checkbox = 'size-4 rounded border-gray-300 accent-indigo-600 dark:border-gray-600 dark:accent-indigo-400';
const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium shadow-sm transition focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50';
export const button = `${buttonBase} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700`;
export const primaryButton = `${buttonBase} bg-indigo-600 text-white hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400`;
export const dangerButton = `${buttonBase} border border-red-300 bg-white text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-gray-800 dark:text-red-400 dark:hover:bg-red-950`;
export const link = 'font-medium text-indigo-600 hover:text-indigo-500 hover:underline dark:text-indigo-400 dark:hover:text-indigo-300';
export const muted = 'text-gray-500 dark:text-gray-400';
export const th = 'border-b border-gray-200 bg-gray-50 px-4 py-3 text-left text-xs font-semibold tracking-wide text-gray-500 uppercase dark:border-gray-800 dark:bg-gray-900/60 dark:text-gray-400';
export const td = 'border-b border-gray-100 px-4 py-3 align-middle dark:border-gray-800';
export const tableWrap = 'overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900';
export const table = 'w-full border-collapse text-sm';
export const row = 'transition hover:bg-gray-50 dark:hover:bg-gray-800/50';

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-white">{title}</h1>
        {description && <p className={`mt-1 text-sm ${muted}`}>{description}</p>}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, footer, children, className = '' }: { title?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900 ${className}`}>
      {title && <h2 className="border-b border-gray-200 px-5 py-4 font-semibold text-gray-900 dark:border-gray-800 dark:text-white">{title}</h2>}
      <div className="flex flex-col gap-4 p-5">{children}</div>
      {footer && <div className="flex items-center gap-3 rounded-b-xl border-t border-gray-200 bg-gray-50 px-5 py-3 dark:border-gray-800 dark:bg-gray-900/60">{footer}</div>}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className={`rounded-xl border border-dashed border-gray-300 px-4 py-8 text-center text-sm dark:border-gray-700 ${muted}`}>{children}</p>;
}

const STATUS_STYLE: Record<RunStatus, string> = {
  running: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-400/30',
  succeeded: 'bg-green-50 text-green-700 ring-green-600/20 dark:bg-green-500/10 dark:text-green-300 dark:ring-green-400/30',
  failed: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/30',
  canceled: 'bg-gray-100 text-gray-700 ring-gray-500/20 dark:bg-gray-500/10 dark:text-gray-300 dark:ring-gray-400/30',
  lost: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/30',
  limited: 'bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-400/30',
  blocked: 'bg-purple-50 text-purple-700 ring-purple-600/20 dark:bg-purple-500/10 dark:text-purple-300 dark:ring-purple-400/30',
};

export function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[status]}`}>
      {status === 'running' && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export function SuccessText({ children }: { children: ReactNode }) {
  return <span className="text-sm font-medium text-green-700 dark:text-green-400">{children}</span>;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-1 flex-col gap-1.5">
      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
      {children}
      {hint && <span className={`text-xs ${muted}`}>{hint}</span>}
    </label>
  );
}

export function Loading({ query }: { query: { isLoading: boolean; error: unknown } }) {
  if (query.isLoading) {
    return <p className={`text-sm ${muted}`}>Loading...</p>;
  }
  return <ErrorText error={query.error} />;
}
