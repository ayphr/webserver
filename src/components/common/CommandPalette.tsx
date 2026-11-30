import { useEffect, useMemo, useRef, useState } from 'react';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { IconArrowUp, IconArrowDown, IconCornerDownLeft, IconX } from '@tabler/icons-react';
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
  const devicesQuery = useDevicesMine();
  const locationsQuery = useLocationsMine();

  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const locations = useMemo(() => locationsQuery.data ?? [], [locationsQuery.data]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    for (const tab of DASHBOARD_TABS) {
      list.push({
        id: `tab:${tab}`,
        label: TAB_LABELS[tab] ?? tab,
        group: 'Pages',
        onSelect: () => {
          onNavigateTab(tab);
          onClose();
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
          onClose();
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
          onClose();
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
          onClose();
        },
      });
    }
    return list;
  }, [devices, locations, chats, onNavigateTab, onOpenDevice, onOpenLocation, onOpenChat, onClose]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return items.slice(0, 60);
    return items.filter((item) => item.label.toLowerCase().includes(term)).slice(0, 60);
  }, [items, query]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      filtered[activeIndex]?.onSelect();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="command-palette" role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="command-palette__backdrop" onClick={onClose} />
      <div className="command-palette__panel">
        <input
          ref={inputRef}
          className="command-palette__input"
          type="search"
          placeholder="Search pages, devices, locations, chats…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          aria-label="Search"
        />
        <div className="command-palette__list" role="listbox">
          {filtered.length === 0 ? (
            <p className="command-palette__empty">No results.</p>
          ) : (
            filtered.map((item, index) => {
              const showHeader = index === 0 || filtered[index - 1]?.group !== item.group;
              return (
                <div key={item.id}>
                  {showHeader && <div className="command-palette__group-header">{item.group}</div>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    className={`command-palette__item ${index === activeIndex ? 'is-active' : ''}`}
                    onClick={item.onSelect}
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    <span className="command-palette__label">{item.label}</span>
                    {index === activeIndex && (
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
            <IconArrowUp size={12} strokeWidth={1.75} />
            <IconArrowDown size={12} strokeWidth={1.75} />
            Navigate
          </span>
          <span className="command-palette__footer-item">
            <IconCornerDownLeft size={12} strokeWidth={1.75} />
            Select
          </span>
          <span className="command-palette__footer-item">
            <IconX size={12} strokeWidth={1.75} />
            Close
          </span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;