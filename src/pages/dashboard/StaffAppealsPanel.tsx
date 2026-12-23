import type { Appeal } from '@common';
import { AppBanner, BulkActionBar, Button, Checkbox, ConfirmDialog, Pagination } from '../../components/common';

const APPEALS_PAGE_SIZE = 5;

export type StaffAppealsPanelProps = {
  staffAppeals: Appeal[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  resolvingAppealId: string | null;
  resolveErrors: Record<string, string>;
  page: number;
  onPageChange: (page: number) => void;
  selectedIds: Set<string>;
  selectedCount: number;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[]) => void;
  onClearSelection: () => void;
  bulkAction: 'lift' | 'deny' | 'delete' | null;
  onBulkActionChange: (action: 'lift' | 'deny' | 'delete' | null) => void;
  isBulkWorking: boolean;
  onConfirmBulkAction: () => void;
  onRequestRemovePunishment: (appealId: string, username: string) => void;
  onDenyAppeal: (appealId: string) => void;
  onRequestDeleteAppeal: (appealId: string, username: string) => void;
};

export function StaffAppealsPanel({
  staffAppeals,
  isLoading,
  error,
  onRetry,
  resolvingAppealId,
  resolveErrors,
  page,
  onPageChange,
  selectedCount,
  isSelected,
  onToggle,
  onToggleAll,
  onClearSelection,
  bulkAction,
  onBulkActionChange,
  isBulkWorking,
  onConfirmBulkAction,
  onRequestRemovePunishment,
  onDenyAppeal,
  onRequestDeleteAppeal,
}: StaffAppealsPanelProps) {
  const totalPages = Math.max(1, Math.ceil(staffAppeals.length / APPEALS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleAppeals = staffAppeals.slice(
    (safePage - 1) * APPEALS_PAGE_SIZE,
    safePage * APPEALS_PAGE_SIZE,
  );
  const visibleAppealIds = visibleAppeals.map((appeal) => appeal.id);
  const allVisibleSelected = visibleAppealIds.length > 0 && visibleAppealIds.every((id) => isSelected(id));

  return (
    <>
      {error && (
        <AppBanner
          variant="absolute"
          title="Could not load appeals"
          message={error}
          actionLabel="Retry"
          onAction={onRetry}
        />
      )}
      {isLoading ? (
        <div className="dashboard-page__appeals-list" aria-busy="true" aria-label="Loading appeals">
          {[0, 1, 2].map((i) => (
            <div key={i} className="dashboard-page__appeal-item">
              <div className="dashboard-skeleton__line dashboard-skeleton__line--title" />
              <div className="dashboard-skeleton__line" />
              <div className="dashboard-skeleton__line" />
            </div>
          ))}
        </div>
      ) : staffAppeals.length === 0 ? (
        !error && <p>No pending appeals.</p>
      ) : (
        <>
          <BulkActionBar
            selectedCount={selectedCount}
            totalCount={visibleAppeals.length}
            allSelected={allVisibleSelected}
            onToggleAll={() => onToggleAll(visibleAppealIds)}
            onClear={onClearSelection}
            disabled={isBulkWorking || resolvingAppealId !== null}
          >
            <Button
              variant="primary"
              onClick={() => onBulkActionChange('lift')}
              disabled={isBulkWorking}
            >
              Remove punishments
            </Button>
            <Button
              variant="secondary"
              onClick={() => onBulkActionChange('deny')}
              disabled={isBulkWorking}
            >
              Deny
            </Button>
            <Button
              variant="danger"
              onClick={() => onBulkActionChange('delete')}
              disabled={isBulkWorking}
            >
              Delete
            </Button>
          </BulkActionBar>
          <div className="dashboard-page__appeals-list">
            {visibleAppeals.map((appeal) => (
              <div
                key={appeal.id}
                className={`dashboard-page__appeal-item${isSelected(appeal.id) ? ' dashboard-page__appeal-item--selected' : ''}`}
              >
                <div className="dashboard-page__appeal-item__header">
                  <Checkbox
                    checked={isSelected(appeal.id)}
                    onChange={() => onToggle(appeal.id)}
                    aria-label={`Select appeal from ${appeal.userUsername}`}
                  />
                  <span className="dashboard-page__appeal-item__user">{appeal.userUsername}</span>
                </div>
                <p className="dashboard-page__appeal-item__text">{appeal.text}</p>
                {resolveErrors[appeal.id] && (
                  <p className="dashboard-page__error" role="alert">{resolveErrors[appeal.id]}</p>
                )}
                <div className="dashboard-page__appeal-item__actions">
                  <Button
                    variant="primary"
                    onClick={() => onRequestRemovePunishment(appeal.id, appeal.userUsername)}
                    isLoading={resolvingAppealId === appeal.id}
                    disabled={resolvingAppealId !== null}
                  >
                    Remove punishment
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => onDenyAppeal(appeal.id)}
                    disabled={resolvingAppealId !== null}
                  >
                    Deny
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => onRequestDeleteAppeal(appeal.id, appeal.userUsername)}
                    disabled={resolvingAppealId !== null}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <Pagination page={safePage} totalPages={totalPages} onPageChange={onPageChange} />
          <ConfirmDialog
            isOpen={bulkAction !== null}
            onCancel={() => onBulkActionChange(null)}
            onConfirm={onConfirmBulkAction}
            title={
              bulkAction === 'lift'
                ? `Remove punishments for ${selectedCount} appeal${selectedCount === 1 ? '' : 's'}?`
                : bulkAction === 'deny'
                  ? `Deny ${selectedCount} appeal${selectedCount === 1 ? '' : 's'}?`
                  : `Delete ${selectedCount} appeal${selectedCount === 1 ? '' : 's'}?`
            }
            confirmText={isBulkWorking ? 'Processing...' : 'Confirm'}
            cancelText="Cancel"
            isDangerous={bulkAction === 'delete'}
          >
            <p>
              {bulkAction === 'lift'
                ? 'Selected users will have their active suspensions lifted.'
                : bulkAction === 'deny'
                  ? 'Selected appeals will be marked as denied.'
                  : 'Selected appeals will be permanently deleted.'}
            </p>
          </ConfirmDialog>
        </>
      )}
    </>
  );
}
