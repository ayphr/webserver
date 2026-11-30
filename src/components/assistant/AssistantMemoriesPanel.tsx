import { useCallback, useEffect, useState } from 'react';
import { IconHelpCircle, IconTrash } from '@tabler/icons-react';
import type { AssistantMemory } from '@common';
import { api } from '../../lib/api';
import { ConfirmDialog, Modal, Pagination } from '../common';
import { AssistantMemoriesSkeleton } from './AssistantMemoriesSkeleton';
import './AssistantMemoriesPanel.css';

const PAGE_SIZE = 5;

function formatMemoryDate(value: number): string {
  return new Date(value).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

type AssistantMemoriesPanelProps = {
  onLoadingChange?: (loading: boolean) => void;
};

export function AssistantMemoriesPanel({ onLoadingChange }: AssistantMemoriesPanelProps) {
  const [memories, setMemories] = useState<AssistantMemory[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssistantMemory | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const loadMemories = useCallback(async (nextPage: number) => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await api.assistant.getMemories({ page: nextPage, pageSize: PAGE_SIZE });
      const safePage = Math.min(Math.max(1, result.page), Math.max(1, result.totalPages));
      if (safePage !== nextPage) {
        setPage(safePage);
        return;
      }
      setMemories(result.memories);
      setTotalPages(Math.max(1, result.totalPages));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memories');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMemories(page);
  }, [loadMemories, page]);

  useEffect(() => {
    onLoadingChange?.(isLoading);
  }, [isLoading, onLoadingChange]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await api.assistant.deleteMemory(deleteTarget.id);
      setDeleteTarget(null);
      const nextPage = memories.length === 1 && page > 1 ? page - 1 : page;
      if (nextPage !== page) setPage(nextPage);
      else await loadMemories(page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete memory');
    } finally {
      setIsDeleting(false);
    }
  };

  const helpModal = (
    <Modal
      isOpen={showHelp}
      onClose={() => setShowHelp(false)}
      title="Memories"
      showCancel={false}
      confirmText="Done"
      onConfirm={() => setShowHelp(false)}
      size="sm"
    >
      <p className="assistant-memories__help-copy">
        Memories are persistent notes Iris can use across chats. They are text only, can be created, updated,
        or removed by you or Iris, and expire 90 days after the last read or edit.
      </p>
    </Modal>
  );

  const deleteDialog = (
    <ConfirmDialog
      isOpen={Boolean(deleteTarget)}
      title="Remove memory?"
      confirmText={isDeleting ? 'Removing…' : 'Remove'}
      isDangerous
      onConfirm={() => void handleDelete()}
      onCancel={() => !isDeleting && setDeleteTarget(null)}
    >
      Iris will no longer use this memory in future chats.
    </ConfirmDialog>
  );

  if (isLoading) {
    return (
      <>
        <AssistantMemoriesSkeleton />
        {helpModal}
        {deleteDialog}
      </>
    );
  }

  return (
    <div className="assistant-memories">
      <div className="assistant-memories__inner">
        <div className="assistant-memories__header">
          <div className="assistant-memories__title-row">
            <h2 className="assistant-memories__title">Memories</h2>
            <button
              type="button"
              className="assistant-memories__help"
              aria-label="About memories"
              onClick={() => setShowHelp(true)}
            >
              <IconHelpCircle aria-hidden="true" size={18} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div
          className={`assistant-memories__body${memories.length === 0 && !error ? ' assistant-memories__body--centered' : ''}`}
        >
          {error && <div className="assistant-memories__error" role="alert">{error}</div>}

          {memories.length === 0 ? (
            <div className="assistant-memories__state">No memories yet.</div>
          ) : (
            <>
              <ul className="assistant-memories__list">
                {memories.map((memory) => (
                  <li key={memory.id} className="assistant-memories__item">
                    <p className="assistant-memories__content">{memory.content}</p>
                    <div className="assistant-memories__footer">
                      <span className="assistant-memories__meta">
                        Updated {formatMemoryDate(memory.updatedAt)} · Expires {formatMemoryDate(memory.expiresAt)}
                      </span>
                      <button
                        type="button"
                        className="assistant-memories__remove"
                        onClick={() => setDeleteTarget(memory)}
                        aria-label="Remove memory"
                      >
                        <IconTrash aria-hidden="true" size={15} strokeWidth={1.75} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
            </>
          )}
        </div>
      </div>

      {helpModal}
      {deleteDialog}
    </div>
  );
}