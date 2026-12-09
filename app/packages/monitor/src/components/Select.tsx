import { useState, type ReactElement } from 'react';
import { Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions } from '@headlessui/react';
import { input } from '../lib/ui';

export type SelectOption<T> = { value: T; label: string; disabled?: boolean; note?: string };

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  placeholder,
  disabled,
}: {
  value: T | null;
  options: SelectOption<T>[];
  onChange: (value: T | null) => void;
  placeholder?: string;
  disabled?: boolean;
}): ReactElement {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const filtered = q === '' ? options : options.filter((o) => o.label.toLowerCase().includes(q));
  const labelOf = (v: T | null): string => options.find((o) => o.value === v)?.label ?? '';

  return (
    <Combobox value={value} onChange={onChange} onClose={(): void => setQuery('')} disabled={disabled} immediate>
      <div className="relative">
        <ComboboxInput className={`${input} w-full pr-8`} displayValue={labelOf} onChange={(e): void => setQuery(e.target.value)} placeholder={placeholder} autoComplete="off" />
        <ComboboxButton className="absolute inset-y-0 right-0 flex items-center px-2 text-gray-400">
          <svg className="size-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
          </svg>
        </ComboboxButton>
      </div>
      <ComboboxOptions
        anchor="bottom start"
        className="z-50 mt-1 max-h-72 w-(--input-width) overflow-auto rounded-lg border border-gray-200 bg-white p-1 text-sm shadow-lg empty:invisible dark:border-gray-700 dark:bg-gray-900"
      >
        {filtered.length === 0 && <div className="px-3 py-2 text-gray-500 dark:text-gray-400">Nema rezultata</div>}
        {filtered.map((o) => (
          <ComboboxOption
            key={o.value}
            value={o.value}
            disabled={o.disabled}
            className="cursor-pointer rounded-md px-3 py-1.5 text-gray-900 select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-focus:bg-indigo-600 data-focus:text-white data-selected:font-semibold dark:text-gray-100"
          >
            {o.label}
            {o.note && <span className="ml-2 text-xs opacity-80">({o.note})</span>}
          </ComboboxOption>
        ))}
      </ComboboxOptions>
    </Combobox>
  );
}
