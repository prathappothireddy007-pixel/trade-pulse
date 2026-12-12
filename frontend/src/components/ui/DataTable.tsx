import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from 'lucide-react';
import { cn } from '../../lib/cn';
import { exportCsv } from '../../lib/format';
import { Button } from './Button';
import { TableSkeleton } from './Skeleton';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  numeric?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  csvValue?: (row: T) => string | number | boolean | null | undefined;
  hideMobile?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  rowKey: (row: T, idx: number) => string | number;
  loading?: boolean;
  emptyState?: React.ReactNode;
  maxHeight?: string;
  onRowClick?: (row: T) => void;
  highlightRowKey?: string | number | null;
  exportFileName?: string;
  defaultSortKey?: string;
  defaultSortDir?: 'asc' | 'desc';
  mobileRender?: (row: T) => React.ReactNode;
  className?: string;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  loading = false,
  emptyState,
  maxHeight,
  onRowClick,
  highlightRowKey,
  exportFileName,
  defaultSortKey,
  defaultSortDir = 'desc',
  mobileRender,
  className,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey || null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(defaultSortDir);

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return data;
    const copy = [...data];
    copy.sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      const as = String(av ?? '');
      const bs = String(bv ?? '');
      return sortDir === 'asc' ? as.localeCompare(bs) : bs.localeCompare(as);
    });
    return copy;
  }, [data, columns, sortKey, sortDir]);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  if (loading) {
    return <TableSkeleton rows={5} cols={Math.min(columns.length, 6)} className={className} />;
  }

  if (data.length === 0 && emptyState) {
    return <div className={className}>{emptyState}</div>;
  }

  const handleExport = () => {
    if (!exportFileName) return;
    const exportCols = columns.filter((c) => c.csvValue);
    if (exportCols.length === 0) return;
    exportCsv(
      exportFileName,
      exportCols.map((c) => c.header),
      sortedData.map((row) => exportCols.map((c) => c.csvValue!(row)))
    );
  };

  return (
    <div className={cn('space-y-2', className)}>
      {exportFileName && data.length > 0 && (
        <div className="flex justify-end">
          <Button variant="secondary" size="sm" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={handleExport}>
            Export CSV
          </Button>
        </div>
      )}

      {/* Desktop sticky sortable table */}
      <div
        style={maxHeight ? { maxHeight } : undefined}
        className="hidden md:block overflow-auto rounded-xl border border-terminal-border bg-terminal-surface"
      >
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 z-10 bg-terminal-card/95 backdrop-blur-sm border-b border-terminal-border text-terminal-muted">
            <tr>
              {columns.map((col) => {
                const isRight = col.align === 'right' || col.numeric;
                const isCenter = col.align === 'center';
                const sortable = Boolean(col.sortValue);
                const activeSort = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    className={cn(
                      'px-3 py-2.5 text-2xs font-semibold uppercase tracking-wider whitespace-nowrap select-none',
                      isRight ? 'text-right' : isCenter ? 'text-center' : 'text-left',
                      col.className
                    )}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-terminal-fg cursor-pointer',
                          isRight && 'flex-row-reverse'
                        )}
                      >
                        <span>{col.header}</span>
                        {activeSort ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-accent" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-accent" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-40" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border">
            {sortedData.map((row, idx) => {
              const key = rowKey(row, idx);
              const isHighlight = highlightRowKey !== undefined && highlightRowKey !== null && key === highlightRowKey;
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    'transition-colors hover:bg-terminal-card/70',
                    onRowClick && 'cursor-pointer',
                    isHighlight && 'ring-1 ring-inset ring-accent bg-accent/10'
                  )}
                >
                  {columns.map((col) => {
                    const isRight = col.align === 'right' || col.numeric;
                    const isCenter = col.align === 'center';
                    return (
                      <td
                        key={col.key}
                        className={cn(
                          'px-3 py-2.5 text-terminal-fg',
                          col.numeric && 'tp-num',
                          isRight ? 'text-right' : isCenter ? 'text-center' : 'text-left',
                          col.className
                        )}
                      >
                        {col.render(row)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards (< md) to guarantee zero horizontal scroll */}
      <div className="md:hidden space-y-2.5">
        {sortedData.map((row, idx) => {
          const key = rowKey(row, idx);
          const isHighlight = highlightRowKey !== undefined && highlightRowKey !== null && key === highlightRowKey;
          return (
            <div
              key={key}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn(
                'p-3 rounded-xl bg-terminal-surface border border-terminal-border space-y-2 text-xs',
                onRowClick && 'cursor-pointer',
                isHighlight && 'ring-1 ring-accent bg-accent/10'
              )}
            >
              {mobileRender ? (
                mobileRender(row)
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {columns
                    .filter((c) => !c.hideMobile)
                    .map((col) => (
                      <div key={col.key} className="min-w-0">
                        <div className="tp-label">{col.header}</div>
                        <div className={cn('text-terminal-fg mt-0.5 truncate', col.numeric && 'tp-num')}>
                          {col.render(row)}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
