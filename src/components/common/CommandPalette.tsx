import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import {
  IconArrowDown,
  IconArrowUp,
  IconCornerDownLeft,
  IconDatabase,
  IconGauge,
  IconMapPin,
  IconMessage,
  IconSearch,
  IconX,
} from '@tabler/icons-react';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import { DASHBOARD_TABS } from '../../lib/dashboardRoutes';
import './CommandPalette.css';

type Chat = { id: string; title?: string | null };

type Item = {
  id: string;
  label: string;
  group: string;
  onSelect: () => void;
};

export type CommandPaletteProps = {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: string) => void;
  onOpenDevice: (serial: number) => void;
  onOpenLocation: (id: string) => void;
  onOpenChat: (id: string) => void;
  chats: Chat[];
};

const TAB_LABELS: Record<string, string> = {
  overview: 'Overview',
  devices: 'Devices',
  queries: 'Queries',
  locations: 'Locations',
  games: 'Games',
  radio: 'Radio',
  assistant: 'Iris',
  profile: 'Profile',
  settings: 'Settings',
  notifications: 'Notifications',
  credits: 'Credits',
  users: 'Users',
  team: 'Team',
  integrations: 'Integrations',
  appeal: 'Appeal',
  appeals: 'Appeals',
};

export const CommandPalette = ({
  isOpen,
  onClose,
  onNavigateTab,
  onOpenDevice,
  onOpenLocation,
  onOpenChat,
  chats,
}: CommandPaletteProps) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const devicesQuery = useDevicesMine();
  const locationsQuery = useLocationsMine();

  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const locations = useMemo(() => locationsQuery.data ?? [], [locationsQuery.data]);

  const closePalette = useCallback(() => {
    setQuery('');
    setActiveIndex(0);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      previousFocus?.focus();
    };
  }, [isOpen]);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    for (const tab of DASHBOARD_TABS) {
      list.push({
        id: `tab:${tab}`,
        label: TAB_LABELS[tab] ?? tab,
        group: 'Pages',
        onSelect: () => {
          onNavigateTab(tab);
          closePalette();
        },
      });
    }
    for (const device of devices) {
      const label = device.name?.trim() ? `${device.name} (${device.serial})` : `Device ${device.serial}`;
      list.push({
        id: `device:${device.serial}`,
        label,
        group: 'Devices',
        onSelect: () => {
          onOpenDevice(device.serial);
          closePalette();
        },
      });
    }
    for (const location of locations) {
      list.push({
        id: `location:${location.id}`,
        label: location.name,
        group: 'Locations',
        onSelect: () => {
          onOpenLocation(location.id);
          closePalette();
        },
      });
    }
    for (const chat of chats) {
      list.push({
        id: `chat:${chat.id}`,
        label: chat.title?.trim() || 'Untitled chat',
        group: 'Chats',
        onSelect: () => {
          onOpenChat(chat.id);
          closePalette();
        },
      });
    }
    return list;
  }, [devices, locations, chats, onNavigateTab, onOpenDevice, onOpenLocation, onOpenChat, closePalette]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return items.slice(0, 60);
    return items.filter((item) => item.label.toLowerCase().includes(term)).slice(0, 60);
  }, [items, query]);

  const selectedIndex = filtered.length > 0
    ? Math.min(activeIndex, filtered.length - 1)
    : -1;
  const activeOptionId = selectedIndex >= 0
    ? `${listId}-option-${selectedIndex}`
    : undefined;

  useEffect(() => {
    if (!isOpen || selectedIndex < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, selectedIndex]);

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
      return;
    }

    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'input:not([disabled]), button:not([disabled])',
      ),
    );
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((selectedIndex + 1) % filtered.length);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((selectedIndex - 1 + filtered.length) % filtered.length);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (selectedIndex >= 0) filtered[selectedIndex]?.onSelect();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="command-palette"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onKeyDown={handleDialogKeyDown}
    >
      <div className="command-palette__backdrop" aria-hidden="true" onClick={closePalette} />
      <div className="command-palette__panel">
        <div className="command-palette__search">
          <IconSearch className="command-palette__search-icon" size={20} strokeWidth={1.75} />
          <input
            ref={inputRef}
            className="command-palette__input"
            type="search"
            placeholder="Search pages, devices, locations, chats"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            aria-label="Search dashboard"
            aria-controls={listId}
            aria-activedescendant={activeOptionId}
          />
          <kbd className="command-palette__key">esc</kbd>
        </div>
        <div
          ref={listRef}
          className="command-palette__list"
          id={listId}
          role="listbox"
          aria-label="Search results"
        >
          {filtered.length === 0 ? (
            <div className="command-palette__empty">
              <span className="command-palette__empty-icon" aria-hidden="true">
                <IconSearch size={20} strokeWidth={1.75} />
              </span>
              <p className="command-palette__empty-title">
                {query.trim() ? `No results for “${query.trim()}”` : 'Nothing to show'}
              </p>
              <p className="command-palette__empty-hint">
                Try a page, device, location, or chat name.
              </p>
            </div>
          ) : (
            filtered.map((item, index) => {
              const showHeader = index === 0 || filtered[index - 1]?.group !== item.group;
              const GroupIcon = item.group === 'Devices'
                ? IconDatabase
                : item.group === 'Locations'
                  ? IconMapPin
                  : item.group === 'Chats'
                    ? IconMessage
                    : IconGauge;
              return (
                <div key={item.id}>
                  {showHeader && (
                    <div className="command-palette__group-header" role="presentation">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    id={`${listId}-option-${index}`}
                    data-index={index}
                    aria-selected={index === selectedIndex}
                    className={`command-palette__item ${index === selectedIndex ? 'is-active' : ''}`}
                    onClick={item.onSelect}
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    <span className="command-palette__item-icon" aria-hidden="true">
                      <GroupIcon size={18} strokeWidth={1.75} />
                    </span>
                    <span className="command-palette__label">{item.label}</span>
                    {index === selectedIndex && (
                      <span className="command-palette__enter">
                        <IconCornerDownLeft size={14} strokeWidth={1.75} />
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="command-palette__footer">
          <span className="command-palette__footer-item">
            <span className="command-palette__key command-palette__key--arrows">
              <IconArrowUp size={12} strokeWidth={1.75} />
              <IconArrowDown size={12} strokeWidth={1.75} />
            </span>
            Navigate
          </span>
          <span className="command-palette__footer-item">
            <kbd className="command-palette__key">
              <IconCornerDownLeft size={12} strokeWidth={1.75} />
            </kbd>
            Select
          </span>
          <span className="command-palette__footer-item">
            <kbd className="command-palette__key">
              <IconX size={12} strokeWidth={1.75} />
            </kbd>
            Close
          </span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;