import { rowPaginationFeature, tableFeatures, useTable } from '@tanstack/react-table';
import type { ColumnDef, RowData } from '@tanstack/react-table';
import type { ReactElement, ReactNode } from 'react';
import { button, muted } from '../lib/ui';

const dataTableFeatures = tableFeatures({ rowPaginationFeature });

export type DataTableColumnDef<T extends RowData> = ColumnDef<typeof dataTableFeatures, T>;

export type DataTablePagination = {
  page: number;
  limit: number;
  total: number;
  onPageChange: (page: number) => void;
};

export type DataTableProps<T extends RowData> = {
  columns: DataTableColumnDef<T>[];
  data: T[];
  mobileCard: (row: T) => ReactNode;
  onRowClick?: (row: T) => void;
  pagination?: DataTablePagination;
  emptyText: string;
};

function renderCell<P>(def: ((props: P) => ReactNode) | ReactNode, props: P): ReactNode {
  return typeof def === 'function' ? def(props) : def;
}

const shell = 'w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900';

export function DataTable<T extends RowData>({ columns, data, mobileCard, onRowClick, pagination, emptyText }: DataTableProps<T>): ReactElement {
  const table = useTable({
    features: dataTableFeatures,
    columns,
    data,
    manualPagination: true,
    rowCount: pagination?.total ?? data.length,
    state: {
      pagination: {
        pageIndex: (pagination?.page ?? 1) - 1,
        pageSize: pagination?.limit ?? Math.max(data.length, 1),
      },
    },
  });

  const rows = table.getRowModel().rows;
  const totalPages = pagination ? Math.max(1, Math.ceil(pagination.total / pagination.limit)) : 1;
  const showPagination = pagination !== undefined && totalPages > 1;
  const clickable = onRowClick ? 'cursor-pointer' : '';

  if (data.length === 0) {
    return <p className={`${shell} p-6 text-center text-sm ${muted}`}>{emptyText}</p>;
  }

  return (
    <div className={shell}>
      <div className="hidden overflow-x-auto lg:block">
        <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead className="bg-gray-50 dark:bg-gray-900/60">
            {table.getHeaderGroups().map((group): ReactElement => (
              <tr key={group.id}>
                {group.headers.map((header): ReactElement => (
                  <th
                    key={header.id}
                    scope="col"
                    className="px-4 py-3 text-left text-xs font-semibold tracking-wide text-gray-600 uppercase dark:text-gray-400"
                  >
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {rows.map((row): ReactElement => (
              <tr
                key={row.id}
                className={`even:bg-gray-50 hover:bg-indigo-50 dark:even:bg-gray-900/40 dark:hover:bg-indigo-500/10 ${clickable}`}
                onClick={onRowClick ? (): void => onRowClick(row.original) : undefined}
              >
                {row.getAllCells().map((cell): ReactElement => (
                  <td key={cell.id} className="px-4 py-3 text-gray-900 dark:text-gray-100">
                    {renderCell(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-gray-100 lg:hidden dark:divide-gray-800">
        {rows.map((row): ReactElement => (
          <li key={row.id} className={clickable} onClick={onRowClick ? (): void => onRowClick(row.original) : undefined}>
            {mobileCard(row.original)}
          </li>
        ))}
      </ul>
      {showPagination ? (
        <div className="flex items-center justify-between gap-2 border-t border-gray-200 px-4 py-3 dark:border-gray-800">
          <button type="button" className={button} disabled={pagination.page <= 1} onClick={(): void => pagination.onPageChange(pagination.page - 1)}>
            Prethodna
          </button>
          <span className={`text-sm ${muted}`}>
            Strana {pagination.page} / {totalPages}
          </span>
          <button type="button" className={button} disabled={pagination.page >= totalPages} onClick={(): void => pagination.onPageChange(pagination.page + 1)}>
            Sledeća
          </button>
        </div>
      ) : null}
    </div>
  );
}
