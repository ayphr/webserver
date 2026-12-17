import type { ReactNode } from 'react';
import { Button } from './Button';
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
  if (totalCount === 0) return null;

  return (
    <div
      className={`bulk-action-bar${selectedCount > 0 ? ' is-active' : ''}`}
      role="region"
      aria-label="Bulk selection"
    >
      <div className="bulk-action-bar__left">
        <Checkbox
          checked={allSelected}
          onChange={onToggleAll}
          disabled={disabled}
          label={
            <span className="bulk-action-bar__label">
              {selectedCount > 0
                ? `${selectedCount} of ${totalCount} selected`
                : `Select all (${totalCount})`}
            </span>
          }
        />
        {selectedCount > 0 && (
          <Button
            variant="secondary"
            onClick={onClear}
            disabled={disabled}
          >
            Clear
          </Button>
        )}
      </div>
      {selectedCount > 0 && children && (
        <div className="bulk-action-bar__actions">
          {children}
        </div>
      )}
    </div>
  );
}
