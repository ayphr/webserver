import { useEffect, useRef, useState } from 'react';
import { IconChevronDown, IconLock } from '@tabler/icons-react';
import { ASSISTANT_DATA, ASSISTANT_VARIANTS, getAssistantData, normalizeAssistantVariant, type AssistantVariant } from '@common';
import { useDismiss } from '../../hooks/useDismiss';
import { Tooltip } from './Tooltip';
import { useTooltip } from '../../context';
import './AssistantDropdown.css';

export interface AssistantDropdownProps {
  value?: AssistantVariant;
  onChange?: (value: AssistantVariant) => void;
  label?: string;
  className?: string;
  disabled?: boolean;
  defaultVariant?: AssistantVariant;
  availableVariants?: AssistantVariant[];
}



export const AssistantDropdown = ({
  value,
  onChange,
  label,
  className = '',
  disabled = false,
  defaultVariant = 'standard',
  availableVariants = ASSISTANT_VARIANTS,
}: AssistantDropdownProps) => {
  const [internal, setInternal] = useState<AssistantVariant>(value ?? defaultVariant ?? 'standard');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const prevOpenRef = useRef(false);
  const { hideTooltip } = useTooltip();

  useEffect(() => {
     
    if (value !== undefined) setInternal(value);
  }, [value]);

  useDismiss(
    containerRef,
    () => { setOpen(false); hideTooltip(); },
    { enabled: open },
  );

  useEffect(() => {
    if (prevOpenRef.current && !open) {
      hideTooltip();
    }
    prevOpenRef.current = open;
  }, [open, hideTooltip]);

  const current = normalizeAssistantVariant(internal);

  const handleSelect = (variant: AssistantVariant) => {
    if (disabled) return;
    setInternal(variant);
    onChange?.(variant);
    setOpen(false);
    hideTooltip();
  };

  return (
    <div className={`assistant-dropdown ${className}`} ref={containerRef}>
      {label && <label className="assistant-dropdown__label">{label}</label>}
      <button
        type="button"
        className="assistant-dropdown__toggle"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          if (open) hideTooltip();
          setOpen((v) => !v);
        }}
      >
        <span className="assistant-dropdown__value">
          <span className="assistant-dropdown__name">{getAssistantData(current).variantLabel}</span>
        </span>
        <IconChevronDown
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className={`assistant-dropdown__chevron${open ? ' assistant-dropdown__chevron--open' : ''}`}
        />
      </button>
      {open && (
        <div className="assistant-dropdown__menu" role="listbox">
          {ASSISTANT_VARIANTS.map((variant) => {
            const active = variant === current;
            const locked = !availableVariants.includes(variant);
            const option = (
              <button
                type="button"
                role="option"
                aria-selected={active}
                aria-disabled={locked || disabled}
                className={`assistant-dropdown__item ${active ? 'is-active' : ''} ${locked ? 'assistant-dropdown__item--locked' : ''}`}
                onClick={() => !locked && handleSelect(variant)}
                disabled={disabled}
              >
                <span className="assistant-dropdown__item-text">
                  <span className="assistant-dropdown__item-heading">
                    <span className="assistant-dropdown__item-name">{ASSISTANT_DATA[variant].variantLabel}</span>
                    <span className="assistant-dropdown__model">{ASSISTANT_DATA[variant].modelLabel}</span>
                  </span>
                  <span className="assistant-dropdown__item-description">{ASSISTANT_DATA[variant].description}</span>
                </span>
                {locked && <IconLock aria-hidden="true" size={14} strokeWidth={1.75} className="assistant-dropdown__item-lock" />}
              </button>
            );

            return locked ? (
              <Tooltip key={variant} content="This variant is not available for your plan">
                <span className="assistant-dropdown__item-tooltip">{option}</span>
              </Tooltip>
            ) : (
              option
            );
          })}
        </div>
      )}
    </div>
  );
};