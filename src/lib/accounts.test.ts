import { beforeEach, describe, expect, test } from 'bun:test';
import type { PublicUser } from '@common';
import { STORAGE_KEYS } from './storage';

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
  const sessionStorage = new MemoryStorage();
  const listeners: Record<string, Array<(e: unknown) => void>> = {};
  (globalThis as unknown as { window: unknown }).window = {
    localStorage,
    sessionStorage,
    dispatchEvent: (event: { type: string }) => {
      (listeners[event.type] ?? []).forEach((fn) => fn(event));
      return true;
    },
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      listeners[type] ??= [];
      listeners[type].push(fn);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorage, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'CustomEvent', {
    value: class CustomEvent<T = unknown> { type: string; detail: T | undefined; constructor(type: string, init?: { detail?: T }) { this.type = type; this.detail = init?.detail; } },
    configurable: true,
    writable: true,
  });
  return { localStorage, sessionStorage };
}

describe('accounts in-memory store', () => {
  beforeEach(() => {
    installWindow();
  });

  test('clearLegacyAuthStorage removes legacy token keys from local and session storage', async () => {
    const { localStorage, sessionStorage } = installWindow();
    localStorage.setItem(STORAGE_KEYS.accounts, 'legacy');
    localStorage.setItem(STORAGE_KEYS.activeToken, 't1');
    sessionStorage.setItem(STORAGE_KEYS.accounts, 'legacy');
    sessionStorage.setItem(STORAGE_KEYS.activeToken, 't2');

    const mod = await import(`./accounts.ts?clear=${Date.now()}`);
    mod.clearLegacyAuthStorage();

    expect(localStorage.getItem(STORAGE_KEYS.accounts)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.activeToken)).toBeNull();
    expect(sessionStorage.getItem(STORAGE_KEYS.accounts)).toBeNull();
    expect(sessionStorage.getItem(STORAGE_KEYS.activeToken)).toBeNull();
  });

  test('expired accounts are filtered and never written to localStorage', async () => {
    const { localStorage } = installWindow();
    const mod = await import(`./accounts.ts?expire=${Date.now()}`);
    const oldUser = { uuid: 'u1', username: 'old' } as PublicUser;
    const newUser = { uuid: 'u2', username: 'new' } as PublicUser;

    mod.setStoredAccountsSnapshot('u1', [
      { user: oldUser, expiresAt: new Date(Date.now() - 60_000).toISOString() },
      { user: newUser, expiresAt: new Date(Date.now() + 60_000).toISOString() },
    ]);

    expect(mod.getStoredAccounts().map((a: { user: { username: string } }) => a.user.username)).toEqual(['new']);
    expect(localStorage.getItem(STORAGE_KEYS.accounts)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.activeToken)).toBeNull();
  });
});
