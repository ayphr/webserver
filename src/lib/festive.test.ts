import { beforeEach, describe, expect, test } from 'bun:test';
import { STORAGE_KEYS } from './storage';
import {
  getLogoSource,
  isDecember,
  readFestivePref,
  shouldUseFestiveLogo,
  writeFestivePref,
} from './festive';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.has(key) ? this.data.get(key)! : null; }
  key(index: number) { return Array.from(this.data.keys())[index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, value); }
}

function installWindow() {
  const localStorage = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true, writable: true });
  (globalThis as unknown as { window: unknown }).window = {
    localStorage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return localStorage;
}

describe('festive logo preference', () => {
  let localStorage: Storage;

  beforeEach(() => {
    localStorage = installWindow();
  });

  test('detects December only', () => {
    expect(isDecember(new Date('2026-12-01T12:00:00'))).toBe(true);
    expect(isDecember(new Date('2026-12-31T23:59:59'))).toBe(true);
    expect(isDecember(new Date('2026-11-30T23:59:59'))).toBe(false);
    expect(isDecember(new Date('2026-01-01T00:00:00'))).toBe(false);
  });

  test('defaults to enabled when nothing is stored', () => {
    expect(readFestivePref()).toBe(true);
  });

  test('round-trips the stored preference', () => {
    writeFestivePref(false);
    expect(localStorage.getItem(STORAGE_KEYS.festive)).toBe('0');
    expect(readFestivePref()).toBe(false);
    writeFestivePref(true);
    expect(localStorage.getItem(STORAGE_KEYS.festive)).toBe('1');
    expect(readFestivePref()).toBe(true);
  });

  test('falls back to enabled for unrecognised stored values', () => {
    localStorage.setItem(STORAGE_KEYS.festive, 'banana');
    expect(readFestivePref()).toBe(true);
  });

  test('uses the festive logo only in December with the preference on', () => {
    const december = new Date('2026-12-10T12:00:00');
    const january = new Date('2026-01-10T12:00:00');
    expect(shouldUseFestiveLogo(december)).toBe(true);
    writeFestivePref(false);
    expect(shouldUseFestiveLogo(december)).toBe(false);
    writeFestivePref(true);
    expect(shouldUseFestiveLogo(january)).toBe(false);
  });

  test('selects distinct logo sources', () => {
    expect(getLogoSource(false)).toContain('logo');
    expect(getLogoSource(true)).not.toBe(getLogoSource(false));
  });
});
