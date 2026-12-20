import type { ReactNode } from 'react';
import { Checkbox } from './Checkbox';
import './BulkActionBar.css';

export interface BulkActionBarProps {
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  onToggleAll: () => void;
  onClear: () => void;
  disabled?: boolean;
  children?: ReactNode;
}

export function BulkActionBar({
  selectedCount,
  totalCount,
  allSelected,
  onToggleAll,
  onClear,
  disabled = false,
  children,
}: BulkActionBarProps) {
  if (totalCount === 0 || selectedCount === 0) return null;

  return (
    <div
      className="bulk-action-bar"
      role="region"
      aria-label="Bulk selection"
    >
      <div className="bulk-action-bar__left">
        <Checkbox
          checked={allSelected}
          onChange={onToggleAll}
          disabled={disabled}
          label={
            <span className="bulk-action-bar__count">
              {selectedCount}/{totalCount} selected
            </span>
          }
        />
        <span className="bulk-action-bar__divider" aria-hidden="true" />
        <button
          type="button"
          className="bulk-action-bar__clear"
          onClick={onClear}
          disabled={disabled}
        >
          Clear
        </button>
      </div>
      {children && (
        <div className="bulk-action-bar__actions">
          {children}
        </div>
      )}
    </div>
  );
}
