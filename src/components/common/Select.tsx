import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconChevronDown } from '@tabler/icons-react';
import './Select.css';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

export interface SelectProps {
  id?: string;
  name?: string;
  label?: string;
  error?: string;
  helperText?: string;
  fullWidth?: boolean;
  horizontalScroll?: boolean;
  options?: SelectOption[];
  children?: ReactNode;
  placeholder?: string;
  className?: string;
  value?: string | number | readonly string[];
  disabled?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  onBlur?: () => void;
}

function parseOptionChildren(children: ReactNode): SelectOption[] {
  const opts: SelectOption[] = [];
  const visit = (nodes: ReactNode, group?: string) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;
      if (child.type === 'optgroup') {
        const props = child.props as { label?: string; children?: ReactNode };
        visit(props.children, props.label);
        return;
      }
      if (child.type !== 'option') return;
      const props = child.props as { value?: unknown; disabled?: boolean; children?: ReactNode };
      const label = typeof props.children === 'string' ? props.children : String(props.children ?? '');
      opts.push({
        value: String(props.value ?? label),
        label,
        disabled: Boolean(props.disabled),
        group,
      });
    });
  };
  visit(children);
  return opts;
}

/** Custom accessible dropdown styled to match Ayphr's dark graphite surfaces. */
export const Select = ({
  id,
  label,
  error,
  helperText,
  fullWidth = false,
  horizontalScroll = false,
  options,
  children,
  placeholder,
  className = '',
  value,
  disabled = false,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  onChange,
  onBlur,
}: SelectProps) => {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const listboxId = `${selectId}-listbox`;

  const resolvedOptions = useMemo(
    () => options ?? parseOptionChildren(children),
    [options, children],
  );

  const stringValue = value === undefined || value === null ? '' : String(value);
  const selectedOption = resolvedOptions.find((opt) => opt.value === stringValue);
  const displayLabel = selectedOption?.label ?? placeholder ?? resolvedOptions[0]?.label ?? '';
  const isPlaceholder = !selectedOption && Boolean(placeholder);

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() => {
    const idx = resolvedOptions.findIndex((o) => o.value === stringValue);
    return idx >= 0 ? idx : 0;
  });
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = Math.min(resolvedOptions.length * 34 + 12, 248);
    const openUp = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: rect.left,
      width: Math.max(rect.width, 140),
      openUp,
    });
  }, [resolvedOptions.length]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setIsOpen(false);
      onBlur?.();
    };
    const handleReposition = () => updatePosition();
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition, onBlur]);

  const commitValue = useCallback(
    (nextValue: string) => {
      setIsOpen(false);
      if (onChange) {
        const syntheticEvent = {
          target: { value: nextValue },
          currentTarget: { value: nextValue },
        } as unknown as ChangeEvent<HTMLSelectElement>;
        onChange(syntheticEvent);
      }
      triggerRef.current?.focus();
    },
    [onChange],
  );

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = resolvedOptions.findIndex((o) => o.value === stringValue);
        setHighlightedIndex(idx >= 0 ? idx : 0);
      }
      return next;
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        const idx = resolvedOptions.findIndex((o) => o.value === stringValue);
        setHighlightedIndex(idx >= 0 ? idx : 0);
      } else {
        setHighlightedIndex((prev) => Math.min(prev + 1, resolvedOptions.length - 1));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      } else {
        setHighlightedIndex((prev) => Math.max(prev - 1, 0));
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (isOpen) {
        e.preventDefault();
        const opt = resolvedOptions[highlightedIndex];
        if (opt && !opt.disabled) commitValue(opt.value);
      }
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
    } else if (e.key === 'Tab' && isOpen) {
      setIsOpen(false);
    }
  };

  const describedBy =
    [error && `${selectId}-error`, helperText && `${selectId}-helper`, ariaDescribedBy]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div className={`select-wrapper ${fullWidth ? 'select-wrapper--full-width' : ''}`}>
      {label && (
        <label className="select-label" htmlFor={selectId}>
          {label}
        </label>
      )}
      <div className="select-control">
        <button
          ref={triggerRef}
          type="button"
          id={selectId}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-activedescendant={isOpen ? `${listboxId}-opt-${highlightedIndex}` : undefined}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-invalid={Boolean(error) || ariaInvalid}
          aria-describedby={describedBy}
          disabled={disabled}
          className={`select ${isOpen ? 'select--open' : ''} ${error ? 'select--error' : ''} ${isPlaceholder ? 'select--placeholder' : ''} ${horizontalScroll ? 'select--scroll-x' : ''} ${className}`}
          onClick={handleToggle}
          onKeyDown={handleKeyDown}
        >
          <span className="select__value">{displayLabel}</span>
          <span className={`select__chevron ${isOpen ? 'select__chevron--open' : ''}`} aria-hidden="true">
            <IconChevronDown size={15} strokeWidth={1.5} />
          </span>
        </button>
      </div>

      {isOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            className={`select-menu ${horizontalScroll ? 'select-menu--scroll-x' : ''}`}
            style={{
              position: 'fixed',
              left: menuPos.left,
              ...(horizontalScroll
                ? { width: menuPos.width }
                : { minWidth: menuPos.width, maxWidth: 'min(90vw, 420px)' }),
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
            }}
          >
            <div className="select-menu__list">
              {resolvedOptions.map((option, idx) => {
                const isSelected = option.value === stringValue;
                const isHighlighted = idx === highlightedIndex;
                const prevGroup = idx > 0 ? resolvedOptions[idx - 1]?.group : undefined;
                const showGroupHeader = Boolean(option.group) && option.group !== prevGroup;
                return (
                  <div key={`${option.group ?? ''}-${option.value}-${idx}`}>
                    {showGroupHeader && (
                      <div className={`select-menu__group${idx > 0 ? ' select-menu__group--spaced' : ''}`} role="presentation">
                        {option.group}
                      </div>
                    )}
                    <button
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={option.disabled}
                      className={`select-menu__option ${isSelected ? 'select-menu__option--selected' : ''} ${isHighlighted ? 'select-menu__option--highlighted' : ''}`}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => !option.disabled && commitValue(option.value)}
                    >
                      <span className="select-menu__label">{option.label}</span>
                      {isSelected && (
                        <IconCheck size={14} strokeWidth={1.75} className="select-menu__check" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>,
          document.body,
        )}

      {error && (
        <span className="select-error" id={`${selectId}-error`} role="alert">
          {error}
        </span>
      )}
      {helperText && !error && (
        <span className="select-helper" id={`${selectId}-helper`}>
          {helperText}
        </span>
      )}
    </div>
  );
};
