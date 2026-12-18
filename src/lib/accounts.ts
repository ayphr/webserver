import type { PublicUser } from '@common';
import { STORAGE_KEYS, removeStorage } from './storage';

export type StoredAccount = {
  user: PublicUser;
  /** ISO timestamp (or Date) after which the saved session is no longer valid. */
  expiresAt?: string | number | Date;
};

let storedAccounts: StoredAccount[] = [];
let activeUserUuid: string | null = null;

function notifyAccountsChanged(): void {
  try {
    (globalThis as unknown as { window?: { dispatchEvent?: (e: unknown) => unknown } }).window?.dispatchEvent?.(
      new CustomEvent('ayphr-accounts-changed'),
    );
  } catch {
    // ignore
  }
}

export function isStoredAccountExpired(account: StoredAccount): boolean {
  if (account.expiresAt === undefined || account.expiresAt === null) return false;
  const time = new Date(account.expiresAt).getTime();
  if (Number.isNaN(time)) return false;
  return time <= Date.now();
}

/** Removes any legacy client-stored session tokens from browser storage. */
export function clearLegacyAuthStorage(): void {
  removeStorage(STORAGE_KEYS.accounts, 'local');
  removeStorage(STORAGE_KEYS.activeToken, 'local');
  removeStorage(STORAGE_KEYS.accounts, 'session');
  removeStorage(STORAGE_KEYS.activeToken, 'session');
}

export function getStoredAccounts(): StoredAccount[] {
  const active = storedAccounts.filter((account) => !isStoredAccountExpired(account));
  if (active.length !== storedAccounts.length) {
    storedAccounts = active;
    if (activeUserUuid && !active.some((account) => account.user.uuid === activeUserUuid)) {
      activeUserUuid = active[0]?.user.uuid ?? null;
    }
    notifyAccountsChanged();
  }
  return active;
}

export function saveStoredAccounts(accounts: StoredAccount[]): void {
  storedAccounts = accounts.filter((account) => !isStoredAccountExpired(account));
  notifyAccountsChanged();
}

export function setStoredAccountsSnapshot(nextActiveUserUuid: string | null, accounts: StoredAccount[]): void {
  storedAccounts = accounts.filter((account) => !isStoredAccountExpired(account));
  activeUserUuid = nextActiveUserUuid;
  notifyAccountsChanged();
}

export function getActiveUserUuid(): string | null {
  return activeUserUuid;
}

export function setActiveUserUuid(userUuid: string | null): void {
  activeUserUuid = userUuid;
  notifyAccountsChanged();
}

const DEFAULT_TOKEN_EXPIRE_MS = 48 * 60 * 60 * 1000;

function normalizeExpiresAt(value: StoredAccount['expiresAt'] | undefined): string {
  if (value === undefined || value === null) {
    return new Date(Date.now() + DEFAULT_TOKEN_EXPIRE_MS).toISOString();
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return new Date(Date.now() + DEFAULT_TOKEN_EXPIRE_MS).toISOString();
  }
  return date.toISOString();
}

export function addStoredAccount(user: PublicUser, expiresAt?: StoredAccount['expiresAt']): void {
  const next = getStoredAccounts().filter((account) => account.user.uuid !== user.uuid);
  next.unshift({ user, expiresAt: normalizeExpiresAt(expiresAt) });
  storedAccounts = next;
  activeUserUuid = user.uuid;
  notifyAccountsChanged();
}

export function updateStoredAccount(user: PublicUser): void {
  const index = storedAccounts.findIndex((account) => account.user.uuid === user.uuid);
  if (index >= 0) {
    const next = [...storedAccounts];
    next[index] = { ...next[index], user };
    storedAccounts = next;
    notifyAccountsChanged();
  }
}

export function removeStoredAccount(userUuid: string): void {
  storedAccounts = storedAccounts.filter((account) => account.user.uuid !== userUuid);
  if (activeUserUuid === userUuid) {
    const nextActive = storedAccounts.find((account) => !isStoredAccountExpired(account));
    activeUserUuid = nextActive?.user.uuid ?? null;
  }
  notifyAccountsChanged();
}
