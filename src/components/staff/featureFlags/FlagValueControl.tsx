import { useState } from 'react';
import type { FeatureFlagDefinition, FeatureFlagValue } from '@common';
import { Input, Select, Toggle } from '../../common';

export function FlagValueControl({
  def,
  value,
  onChange,
}: {
  def: FeatureFlagDefinition;
  value: FeatureFlagValue;
  onChange: (next: FeatureFlagValue) => void;
}) {
  const [jsonError, setJsonError] = useState<string | null>(null);

  if (def.valueType === 'boolean') {
    const checked = Boolean(value);
    return (
      <Toggle
        checked={checked}
        aria-label={def.title}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  }
  if (def.valueType === 'number') {
    return (
      <Input
        type="number"
        fullWidth
        value={typeof value === 'number' ? value : Number(def.seedDefault)}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
      />
    );
  }
  if (def.valueType === 'enum' && def.constraints?.options) {
    return (
      <Select
        fullWidth
        value={String(value)}
        options={def.constraints.options.map((opt) => ({ value: opt, label: opt }))}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (def.valueType === 'json') {
    return (
      <div className="ff-json-field">
        <textarea
          className="ff-textarea"
          defaultValue={JSON.stringify(value, null, 2)}
          aria-invalid={Boolean(jsonError)}
          onBlur={(e) => {
            try {
              const parsed = JSON.parse(e.target.value) as FeatureFlagValue;
              setJsonError(null);
              onChange(parsed);
            } catch {
              setJsonError('Invalid JSON — previous value kept');
            }
          }}
        />
        {jsonError && <span className="ff-field-error" role="alert">{jsonError}</span>}
      </div>
    );
  }
  return (
    <Input
      type="text"
      fullWidth
      value={typeof value === 'string' ? value : String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
