import { useEffect, useState } from 'react';
import { IconBrain, IconTrash } from '@tabler/icons-react';
import type { AssistantMemory } from '@common';
import { api } from '../../lib/api';
import { Button, ConfirmDialog } from '../common';
import './AssistantMemoriesPanel.css';

function formatMemoryDate(value: number): string {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function AssistantMemoriesPanel() {
  const [memories, setMemories] = useState<AssistantMemory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssistantMemory | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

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
      <div className="assistant-memories__header">
        <div>
          <p className="assistant-memories__eyebrow">Assistant</p>
          <h2 className="assistant-memories__title">Memories</h2>
          <p className="assistant-memories__description">
            Persistent notes Iris can use across chats. Memories expire 90 days after last read or edit.
          </p>
        </div>
      </div>

      {error && <div className="assistant-memories__error" role="alert">{error}</div>}

      {isLoading ? (
        <div className="assistant-memories__loading">Loading memories…</div>
      ) : memories.length === 0 ? (
        <div className="assistant-memories__empty">
          <IconBrain aria-hidden="true" size={28} strokeWidth={1.5} />
          <p className="assistant-memories__empty-title">No memories yet</p>
          <p className="assistant-memories__empty-copy">When Iris saves something important, it will appear here.</p>
        </div>
      ) : (
        <ul className="assistant-memories__list">
          {memories.map((memory) => (
            <li key={memory.id} className="assistant-memories__item">
              <div className="assistant-memories__content">{memory.content}</div>
              <div className="assistant-memories__meta">
                <span>Updated {formatMemoryDate(memory.updatedAt)}</span>
                <span>Expires {formatMemoryDate(memory.expiresAt)}</span>
              </div>
              <div className="assistant-memories__actions">
                <Button
                  variant="secondary"
                  onClick={() => setDeleteTarget(memory)}
                  aria-label="Delete memory"
                >
                  <IconTrash aria-hidden="true" size={14} strokeWidth={1.75} />
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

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