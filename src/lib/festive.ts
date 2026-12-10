import { useEffect, useState } from 'react';
import logo from '../assets/logo.svg';
import festiveLogo from '../assets/logo-festive.svg';
import { readStorage, STORAGE_KEYS, writeStorage } from './storage';

export const FESTIVE_PREF_EVENT = 'ayphr:festive-preference-change';

export function isDecember(date: Date = new Date()): boolean {
  return date.getMonth() === 11;
}

export function readFestivePref(): boolean {
  return readStorage(STORAGE_KEYS.festive, 'local') !== '0';
}

export function writeFestivePref(enabled: boolean): void {
  writeStorage(STORAGE_KEYS.festive, enabled ? '1' : '0', 'local');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(FESTIVE_PREF_EVENT));
  }
}

export function shouldUseFestiveLogo(date: Date = new Date()): boolean {
  return isDecember(date) && readFestivePref();
}

export function getLogoSource(festive: boolean): string {
  return festive ? festiveLogo : logo;
}

export function useFestiveLogo(): boolean {
  const [festive, setFestive] = useState<boolean>(() => shouldUseFestiveLogo());

  useEffect(() => {
    const refresh = () => setFestive(shouldUseFestiveLogo());
    window.addEventListener(FESTIVE_PREF_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(FESTIVE_PREF_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  return festive;
}
