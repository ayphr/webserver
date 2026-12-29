import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconChevronDown, IconTag } from '@tabler/icons-react';
import '../common/Select.css';

export interface PropertyMenuOption {
  value: string;
  label: string;
}

interface PropertyMenuProps {
  icon: ReactNode;
  value: string;
  label: string;
  ariaLabel: string;
  options: PropertyMenuOption[];
  disabled?: boolean;
  onSelect: (value: string) => void;
}

/**
 * Content-hugging transparent pill trigger that opens the app's custom
 * `.select-menu` portal dropdown. Clicking anywhere on the icon or text opens it.
 */
export function PropertyMenu({
  icon,
  value,
  label,
  ariaLabel,
  options,
  disabled = false,
  onSelect,
}: PropertyMenuProps) {
  const id = useId();
  const listboxId = `${id}-listbox`;
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 34 + 12, 248);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, window.innerWidth - 196),
      openUp,
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const optionEl = menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[highlightedIndex];
    optionEl?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReposition = () => updatePosition();
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition]);

  const openMenu = () => {
    const idx = options.findIndex((o) => o.value === value);
    setHighlightedIndex(idx >= 0 ? idx : 0);
    setIsOpen(true);
  };

  const handleToggle = () => {
    if (disabled) return;
    if (isOpen) {
      setIsOpen(false);
    } else {
      openMenu();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setHighlightedIndex((prev) => (prev + delta + options.length) % options.length);
    } else if (e.key === 'Home' && isOpen) {
      e.preventDefault();
      setHighlightedIndex(0);
    } else if (e.key === 'End' && isOpen) {
      e.preventDefault();
      setHighlightedIndex(options.length - 1);
    } else if ((e.key === 'Enter' || e.key === ' ') && isOpen) {
      e.preventDefault();
      const option = options[highlightedIndex];
      setIsOpen(false);
      if (option && option.value !== value) onSelect(option.value);
    } else if (e.key === 'Tab' && isOpen) {
      setIsOpen(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        className={`ticket-view__prop-pill${isOpen ? ' is-open' : ''}`}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
      >
        <span className="ticket-view__prop-pill-icon">{icon}</span>
        <span className="ticket-view__prop-pill-label">{label}</span>
        <IconChevronDown
          size={13}
          strokeWidth={1.75}
          className={`ticket-view__prop-pill-chevron${isOpen ? ' is-open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {isOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            className="select-menu"
            style={{
              position: 'fixed',
              left: Math.max(8, menuPos.left),
              minWidth: 180,
              maxWidth: 'min(90vw, 280px)',
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
            }}
          >
            <div className="select-menu__list">
              {options.map((option, idx) => {
                const isSelected = option.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`select-menu__option${isSelected ? ' select-menu__option--selected' : ''}${isHighlighted ? ' select-menu__option--highlighted' : ''}`}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => {
                      setIsOpen(false);
                      if (option.value !== value) onSelect(option.value);
                      triggerRef.current?.focus();
                    }}
                  >
                    <span className="select-menu__label">{option.label}</span>
                    {isSelected && (
                      <IconCheck size={14} strokeWidth={1.75} className="select-menu__check" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

interface LabelsMenuProps<T extends string> {
  options: Array<{ value: T; label: string }>;
  selected: readonly T[];
  disabled?: boolean;
  onToggle: (value: T) => void;
}

/**
 * Portal popover menu for toggling multiple labels; stays open after each click.
 */
export function LabelsMenu<T extends string>({
  options,
  selected,
  disabled = false,
  onToggle,
}: LabelsMenuProps<T>) {
  const id = useId();
  const menuId = `${id}-labels`;
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 34 + 12, 248);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, window.innerWidth - 196),
      openUp,
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const optionEl = menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[highlightedIndex];
    optionEl?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReposition = () => updatePosition();
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        disabled={disabled}
        className={`ticket-view__prop-pill${isOpen ? ' is-open' : ''}`}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
      >
        <IconTag size={14} strokeWidth={1.5} className="ticket-view__prop-icon" />
        <span className="ticket-view__prop-pill-label ticket-view__prop-pill-label--muted">
          {selected.length > 0 ? 'Edit labels' : 'Add label'}
        </span>
      </button>

      {isOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            className="select-menu"
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              const items = Array.from(
                menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]:not(:disabled)') ?? [],
              );
              if (items.length === 0) return;
              e.preventDefault();
              const current = items.indexOf(document.activeElement as HTMLButtonElement);
              const delta = e.key === 'ArrowDown' ? 1 : -1;
              const next = current === -1 ? 0 : (current + delta + items.length) % items.length;
              items[next]?.focus();
            }}
            style={{
              position: 'fixed',
              left: Math.max(8, menuPos.left),
              minWidth: 180,
              maxWidth: 'min(90vw, 260px)',
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
            }}
          >
            {options.map((option, idx) => {
              const isSelected = selected.includes(option.value);
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={isSelected}
                  disabled={disabled}
                  className={`select-menu__option${isSelected ? ' select-menu__option--selected' : ''}${isHighlighted ? ' select-menu__option--highlighted' : ''}`}
                  onClick={() => onToggle(option.value)}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                >
                  <span className="select-menu__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span className="ticket-view__label-dot" style={{ opacity: isSelected ? 1 : 0.45 }} />
                    {option.label}
                  </span>
                  {isSelected && (
                    <IconCheck size={14} strokeWidth={1.75} className="select-menu__check" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
