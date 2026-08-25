import type { JSX } from 'react';
import { useRef } from 'react';

export function DateInput({
  'aria-label': ariaLabel,
  value,
  onChange,
  placeholder,
}: {
  'aria-label': string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}): JSX.Element {
  const nativeRef = useRef<HTMLInputElement>(null);

  return (
    <span className="date-input">
      <input
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <button
        type="button"
        aria-label={`${ariaLabel} — pick a date`}
        className="date-input-button"
        onClick={() => nativeRef.current?.showPicker?.()}
      >
        📅
      </button>
      <input
        ref={nativeRef}
        type="date"
        className="date-input-native"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
      />
    </span>
  );
}
