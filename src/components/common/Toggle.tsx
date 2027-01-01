import './Toggle.css';
import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';

export interface ToggleProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role'> {
  label?: ReactNode;
  error?: string;
}

export const Toggle = ({
  label,
  error,
  className = '',
  id,
  ...props
}: ToggleProps) => {
  const generatedId = useId();
  const toggleId = id ?? generatedId;
  const errorId = `${toggleId}-error`;
  const describedBy = [error && errorId, props['aria-describedby']]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className="toggle-wrapper">
      <label className={`toggle ${error ? 'toggle--error' : ''} ${className}`} htmlFor={toggleId}>
        <input
          {...props}
          id={toggleId}
          type="checkbox"
          role="switch"
          className="toggle__input"
          aria-invalid={Boolean(error) || props['aria-invalid']}
          aria-describedby={describedBy}
        />
        <span className="toggle__track" aria-hidden="true">
          <span className="toggle__thumb" />
        </span>
        {label && <span className="toggle__label">{label}</span>}
      </label>
      {error && <span className="toggle__error" id={errorId} role="alert">{error}</span>}
    </div>
  );
};
