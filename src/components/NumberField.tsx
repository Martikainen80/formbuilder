import React, { useEffect, useState } from 'react';

interface NumberFieldProps {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  allowDecimal?: boolean;
  onCommit: (nextValue: number) => void;
  className?: string;
}

/**
 * Ergonomic numeric input that allows freely clearing & typing digits (no mid-keystroke clamping!)
 * and commits the clamped value cleanly on blur or Enter.
 */
export const NumberField: React.FC<NumberFieldProps> = ({
  id,
  value,
  min,
  max,
  allowDecimal = false,
  onCommit,
  className = 'text-input mono',
}) => {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commitDraft = (raw: string) => {
    const normalized = raw.replace(',', '.').trim();
    const parsed = Number(normalized);
    if (normalized === '' || Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, allowDecimal ? Number(parsed.toFixed(1)) : Math.round(parsed)));
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <input
      id={id}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      className={className}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const next = e.target.value;
        // Allow empty string or valid numeric/decimal partial input while typing
        const pattern = allowDecimal ? /^[0-9]*[.,]?[0-9]*$/ : /^[0-9]*$/;
        if (pattern.test(next)) {
          setDraft(next);
          const parsed = Number(next.replace(',', '.'));
          if (next !== '' && !Number.isNaN(parsed) && parsed >= min && parsed <= max) {
            onCommit(allowDecimal ? Number(parsed.toFixed(1)) : Math.round(parsed));
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
    />
  );
};
