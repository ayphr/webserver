# Festive Logo Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Festive changes" preference (default on) that switches every in-app Ayphr logo to the Christmas variant during December.

**Architecture:** A small `src/lib/festive.ts` module owns the December check, the localStorage preference, the logo source choice, and a `useFestiveLogo()` hook that reacts to preference changes through a window event. Settings expose the preference as a checkbox in the existing Preferences section. Sidebar and landing logos read the hook.

**Tech Stack:** React 19, TypeScript, Vite asset imports, Bun test, localStorage helpers in `src/lib/storage.ts`.

**Spec:** Approved short design in session (2026-12-10): localStorage preference, December-only, dark-background logo asset (`colour-on-transparent`), static favicons/social images untouched.

## Global Constraints

- Preference key value: `ayphr-pref-festive`, stored as `'1'` / `'0'`.
- Default is on: any other stored value, or no stored value, means festive is enabled.
- Festive logo only when the local month is December (`date.getMonth() === 11`) AND the preference is on.
- Use only `colour-on-transparent/logo.svg` from `ayphr christmas/`; other variants bake in a black/white background.
- Do not change `public/logo.png`, `index.html` favicons, or server email templates.
- Existing comments and unrelated behavior stay unchanged.

## Review Focus

- Preference stored by an older/newer build (garbage values) must fall back to on, not crash.
- User toggles the setting while the dashboard is open: sidebar logo must update immediately.
- January 1st with the preference on must show the normal logo.
- Logged-out landing pages have no settings UI but must follow the same default-on preference.
- Missing `localStorage` or `window` (SSR, restricted storage) must not throw.

---

### Task 1: Festive preference module and logo asset

**Files:**
- Create: `src/assets/logo-festive.svg` (copy of `ayphr christmas/colour-on-transparent/logo.svg`)
- Create: `src/lib/festive.ts`
- Create: `src/lib/festive.test.ts`
- Modify: `src/lib/storage.ts` (add `festive` key)

**Interfaces:**
- Consumes: `readStorage`, `writeStorage`, `STORAGE_KEYS` from `src/lib/storage.ts`.
- Produces:
  - `STORAGE_KEYS.festive: 'ayphr-pref-festive'`
  - `isDecember(date?: Date): boolean`
  - `readFestivePref(): boolean`
  - `writeFestivePref(enabled: boolean): void`
  - `shouldUseFestiveLogo(date?: Date): boolean`
  - `getLogoSource(festive: boolean): string`
  - `useFestiveLogo(): boolean`
  - `FESTIVE_PREF_EVENT: 'ayphr:festive-preference-change'`

- [ ] **Step 1: Copy the logo asset**

Run: `cp "ayphr christmas/colour-on-transparent/logo.svg" src/assets/logo-festive.svg`
Expected: file exists, starts with `<svg`, no `<rect>` background element.

- [ ] **Step 2: Write the failing tests**

`src/lib/festive.test.ts`:

```ts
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
  beforeEach(() => {
    installWindow();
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `bun test src/lib/festive.test.ts`
Expected: FAIL because `./festive` does not exist.

- [ ] **Step 4: Add the storage key**

In `src/lib/storage.ts`, add to `STORAGE_KEYS`:

```ts
  festive: 'ayphr-pref-festive',
```

- [ ] **Step 5: Implement `src/lib/festive.ts`**

```ts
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
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `bun test src/lib/festive.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 7: Commit**

```bash
git add src/assets/logo-festive.svg src/lib/festive.ts src/lib/festive.test.ts src/lib/storage.ts
git commit -m "feat: add festive logo preference module"
```

---

### Task 2: Settings toggle

**Files:**
- Modify: `src/pages/dashboard/dashboardSettings.tsx`
- Modify: `src/pages/dashboard/DashboardPage.tsx`

**Interfaces:**
- Consumes: `readFestivePref`, `writeFestivePref`, `useFestiveLogo` from `src/lib/festive.ts`.
- Produces: `SettingsSectionsParams.festiveChanges: boolean` and `SettingsSectionsParams.setFestiveChangesPref: (checked: boolean) => void`; a checkbox option with `id: 'festive-changes'`, `title: 'Festive changes'` in the `preferences` section, placed after `sidebar-pinned`.

- [ ] **Step 1: Add params to `SettingsSectionsParams`**

In `dashboardSettings.tsx`, next to `sidebarPinned` / `setSidebarPinnedPref`:

```ts
  festiveChanges: boolean;
  setFestiveChangesPref: (checked: boolean) => void;
```

Destructure both in `buildSettingsSections`.

- [ ] **Step 2: Add the checkbox option**

In the `preferences` section options, after the `sidebar-pinned` option:

```tsx
        {
          id: 'festive-changes',
          optionType: 'checkbox',
          icon: <IconSnowflake size={18} strokeWidth={1.75} />,
          title: 'Festive changes',
          description: 'Use the Christmas logo around the site during December.',
          checked: festiveChanges,
          onChange: setFestiveChangesPref,
        },
```

Add `IconSnowflake` to the `@tabler/icons-react` import.

- [ ] **Step 3: Wire state in `DashboardPage.tsx`**

Imports:

```ts
import { readFestivePref, writeFestivePref, useFestiveLogo } from '../../lib/festive';
```

Near the `sidebarPinned` state:

```ts
  const [festiveChanges, setFestiveChanges] = useState<boolean>(() => readFestivePref());
  const festiveLogo = useFestiveLogo();
```

Near `setSidebarPinnedPref`:

```ts
  const setFestiveChangesPref = (checked: boolean) => {
    setFestiveChanges(checked);
    writeFestivePref(checked);
  };
```

Pass `festiveChanges` and `setFestiveChangesPref` into `buildSettingsSections`, and add both to the `useMemo` dependency array.

Pass `festive={festiveLogo}` to `<Sidebar … />`.

- [ ] **Step 4: Verify typecheck**

Run: `bun run test:typecheck`
Expected: PASS. (Sidebar prop lands in Task 3; run again there after the prop exists. If Step 4 runs before Task 3, expect a Sidebar prop error and continue.)

- [ ] **Step 5: Commit**

```bash
git add src/pages/dashboard/dashboardSettings.tsx src/pages/dashboard/DashboardPage.tsx
git commit -m "feat: add festive changes setting"
```

---

### Task 3: Apply festive logo to sidebar and landing

**Files:**
- Modify: `src/components/layout/Sidebar.tsx`
- Modify: `src/pages/landing/LandingPage.tsx`
- Modify: `src/pages/landing/LandingSections.tsx`

**Interfaces:**
- Consumes: `getLogoSource`, `useFestiveLogo` from `src/lib/festive.ts`; `festive?: boolean` prop from `DashboardPage`.
- Produces: `SidebarProps.festive?: boolean`.

- [ ] **Step 1: Sidebar reads the prop**

Remove `import logo from '../../assets/logo.svg';`. Add to imports:

```ts
import { getLogoSource } from '../../lib/festive';
```

Add `festive?: boolean` to `SidebarProps` and to the destructured props. Replace the image:

```tsx
        <img src={getLogoSource(festive ?? false)} alt="Ayphr" className="n-sidebar__logo" />
```

- [ ] **Step 2: Landing nav uses the hook**

In `LandingPage.tsx`, remove the `logoSvg` asset import. Import `getLogoSource, useFestiveLogo` and inside the component:

```ts
  const logoSvg = getLogoSource(useFestiveLogo());
```

Hooks must be called at the top level of the component, not inline in JSX. Use:

```ts
  const festiveLogo = useFestiveLogo();
  const logoSvg = getLogoSource(festiveLogo);
```

- [ ] **Step 3: Landing footer uses the hook**

Same change in the `SiteFooter` component in `LandingSections.tsx`.

- [ ] **Step 4: Run full verification**

Run: `bun test && bun run test:typecheck && bun run lint`
Expected: all pass.

- [ ] **Step 5: Remove the source folder**

Run: `rm -rf "ayphr christmas"`
Expected: `ls` shows no `ayphr christmas`.

- [ ] **Step 6: Commit**

```bash
git add src/components/layout/Sidebar.tsx src/pages/landing/LandingPage.tsx src/pages/landing/LandingSections.tsx
git commit -m "feat: use Christmas logo during December"
```
