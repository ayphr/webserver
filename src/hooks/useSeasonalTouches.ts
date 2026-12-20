import { useCallback, useEffect, useState } from 'react';
import {
  SEASONAL_TOUCHES_EVENT,
  getSeasonalTouchesEnabled,
  setSeasonalTouchesEnabled,
} from '../lib/holiday';
import { STORAGE_KEYS } from '../lib/storage';

export function useSeasonalTouches() {
  const [enabled, setEnabledState] = useState<boolean>(getSeasonalTouchesEnabled);

  useEffect(() => {
    const handleCustom = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      setEnabledState(typeof detail === 'boolean' ? detail : getSeasonalTouchesEnabled());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.seasonalTouches || event.key === null) {
        setEnabledState(getSeasonalTouchesEnabled());
      }
    };
    window.addEventListener(SEASONAL_TOUCHES_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SEASONAL_TOUCHES_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    setSeasonalTouchesEnabled(next);
    setEnabledState(next);
  }, []);

  return { enabled, setEnabled };
}
