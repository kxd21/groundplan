/**
 * Small pieces the AV calculators share. Kept free of app state so the
 * calculators can be mounted in the docked panel or a pop-out window alike.
 */

import { formatLength, parseLength, type UnitSystem } from '../../../format/units.js';

export const other = (units: UnitSystem): UnitSystem => (units === 'metric' ? 'imperial' : 'metric');

/** A length in the user's units, with the other system underneath. */
export function Dual({ value, units }: { value: number; units: UnitSystem }) {
  if (!Number.isFinite(value)) return <>—</>;
  return (
    <>
      {formatLength(value, units)}
      <em className="calc-alt">{formatLength(value, other(units))}</em>
    </>
  );
}

export const ratio = (value: number, digits = 2) => (Number.isFinite(value) ? `${value.toFixed(digits)}:1` : '—');

export function LengthField({
  label,
  value,
  onChange,
  units,
  hint,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  units: UnitSystem;
  hint?: string;
  placeholder?: string;
}) {
  const parsed = value.trim() ? parseLength(value, units) : null;
  const invalid = value.trim() !== '' && parsed == null;
  return (
    <label className={`calc-field${invalid ? ' is-invalid' : ''}`}>
      <span>{label}</span>
      <input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} aria-invalid={invalid || undefined} />
      {hint && <em>{hint}</em>}
    </label>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="calc-segmented" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button type="button" key={id} className={value === id ? 'is-active' : ''} aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export const lengthOr = (text: string, units: UnitSystem, fallback = 0): number => {
  const value = parseLength(text, units);
  return value != null && Number.isFinite(value) ? value : fallback;
};
