import { useCallback, useState } from 'react';

export function useBulkSelection<T extends string | number = string>() {
  const [selectedIds, setSelectedIds] = useState<Set<T>>(() => new Set());

  const isSelected = useCallback((id: T) => selectedIds.has(id), [selectedIds]);

  const toggle = useCallback((id: T) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAll = useCallback((ids: readonly T[]) => {
    setSelectedIds(new Set(ids));
  }, []);

  const clear = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const toggleAll = useCallback((ids: readonly T[]) => {
    setSelectedIds((prev) => {
      if (ids.length > 0 && ids.every((id) => prev.has(id))) {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      }
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
  }, []);

  const retain = useCallback((validIds: Iterable<T>) => {
    const valid = new Set(validIds);
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<T>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, []);

  return {
    selectedIds,
    setSelectedIds,
    count: selectedIds.size,
    isSelected,
    toggle,
    selectAll,
    clear,
    toggleAll,
    retain,
  };
}
