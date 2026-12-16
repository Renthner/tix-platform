'use client';

import { useMemo } from 'react';

export const COUNTRIES = [
  'DE',
  'AT',
  'CH',
  'LU',
  'NL',
  'BE',
  'FR',
  'DK',
  'PL',
  'CZ',
  'IT',
  'ES',
  'GB',
  'US',
];

/**
 * Country of an address as a native select (ISO code values, names in the visitor's language);
 * shared by the checkout and the customer profile. 16 px text on phones (no iOS zoom).
 */
export function CountrySelect({
  id,
  name,
  autoComplete = 'country',
  locale,
  value,
  defaultValue,
  onChange,
  invalid,
  'aria-describedby': describedBy,
}: {
  id: string;
  name?: string;
  autoComplete?: string;
  locale: string;
  value?: string;
  defaultValue?: string;
  onChange?: (country: string) => void;
  invalid?: boolean;
  'aria-describedby'?: string;
}) {
  const names = useMemo(() => new Intl.DisplayNames([locale], { type: 'region' }), [locale]);
  const current = (value ?? defaultValue ?? '').toUpperCase();
  const options = !current || COUNTRIES.includes(current) ? COUNTRIES : [current, ...COUNTRIES];
  return (
    <select
      id={id}
      name={name}
      autoComplete={autoComplete}
      aria-invalid={invalid ?? false}
      aria-describedby={describedBy}
      className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-base shadow-xs aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30"
      {...(value !== undefined ? { value } : { defaultValue: current || 'DE' })}
      onChange={(e) => onChange?.(e.target.value)}
    >
      {options.map((code) => (
        <option key={code} value={code}>
          {names.of(code) ?? code}
        </option>
      ))}
    </select>
  );
}
