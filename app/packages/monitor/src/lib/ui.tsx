import type { ReactNode } from 'react';

export const input = 'rounded border border-gray-300 bg-white px-2 py-1';
export const button = 'rounded border border-gray-400 bg-white px-3 py-1 hover:bg-gray-100 disabled:opacity-50';
export const dangerButton = 'rounded border border-red-400 bg-white px-3 py-1 text-red-700 hover:bg-red-50 disabled:opacity-50';
export const th = 'border-b border-gray-300 px-3 py-2 text-left font-semibold';
export const td = 'border-b border-gray-200 px-3 py-2';

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="my-2 text-red-700">{error instanceof Error ? error.message : String(error)}</p>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-gray-600">{label}</span>
      {children}
    </label>
  );
}

export function Loading({ query }: { query: { isLoading: boolean; error: unknown } }) {
  if (query.isLoading) return <p className="text-gray-600">Učitavanje...</p>;
  return <ErrorText error={query.error} />;
}
