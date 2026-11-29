import { useEffect, useState } from 'react';
import { IconHelpCircle, IconTrash } from '@tabler/icons-react';
import type { AssistantMemory } from '@common';
import { api } from '../../lib/api';
import { ConfirmDialog, Modal } from '../common';
import './AssistantMemoriesPanel.css';

function formatMemoryDate(value: number): string {
  return new Date(value).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function AssistantMemoriesPanel() {
  const [memories, setMemories] = useState<AssistantMemory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssistantMemory | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadMemories = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const next = await api.assistant.getMemories();
        if (!cancelled) setMemories(next);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load memories');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void loadMemories();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await api.assistant.deleteMemory(deleteTarget.id);
      setMemories((current) => current.filter((memory) => memory.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete memory');
    } finally {
      setIsDeleting(false);
    }
  };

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

        {error && <div className="assistant-memories__error" role="alert">{error}</div>}

        {isLoading ? (
          <div className="assistant-memories__state">Loading memories…</div>
        ) : memories.length === 0 ? (
          <div className="assistant-memories__state">No memories yet.</div>
        ) : (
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
        )}
      </div>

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
    </div>
  );
}