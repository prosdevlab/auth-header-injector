import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * Choices made with the browser's own radio buttons: a group of `<input type="radio">` sharing a `name`
 * gets the arrow keys, one Tab stop and its screen-reader roles from the browser. Each input is hidden
 * visually, and what follows it is drawn with `peer-*`: the Material 3 look, the state layer and the focus
 * ring.
 */

interface Option<T extends string> {
  value: T;
  label: ReactNode;
  /** A second line, under the label. */
  description?: ReactNode;
}

interface RadioGroupProps<T extends string> {
  /** The group's name, as a screen reader says it. */
  label: string;
  /** The inputs' shared `name`, unique on the page. */
  name: string;
  options: Option<T>[];
  /** The chosen value, or null for none yet. */
  value: T | null;
  onChange: (value: T) => void;
}

/** A Material 3 radio: a 20px circle, a 10px dot when chosen, and a 40px state layer around it. */
export function RadioGroup<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
}: RadioGroupProps<T>) {
  return (
    <fieldset className="flex flex-col">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option.value} className="group flex min-h-10 cursor-pointer items-center gap-3">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={cn(
              // The circle, with the dot as ::after, and the state layer as ::before.
              'relative flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-on-surface-variant',
              'after:size-2.5 after:scale-0 after:rounded-full after:bg-primary after:transition-transform',
              'peer-checked:border-primary peer-checked:after:scale-100',
              'before:absolute before:-inset-2.5 before:rounded-full before:bg-on-surface before:opacity-0 before:transition-opacity',
              // Hover and press anywhere on the label, the words included: 8% and 12%, as `state-layer`.
              'group-hover:before:opacity-8 peer-focus-visible:before:opacity-12 group-active:before:opacity-12',
              'peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-focus-visible:outline',
            )}
          />
          <span className="flex flex-col gap-0.5">
            <span>{option.label}</span>
            {option.description ? (
              <span className="text-xs text-on-surface-variant">{option.description}</span>
            ) : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Material 3 Expressive connected button group, as one choice: outlined buttons 2px apart, the outer ends
 * round and the inner corners 8px; the chosen one filled in primary and round all over.
 */
export function ButtonGroup<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
}: Omit<RadioGroupProps<T>, 'options'> & { options: Omit<Option<T>, 'description'>[] }) {
  const last = options.length - 1;
  return (
    <fieldset className="flex gap-0.5">
      <legend className="sr-only">{label}</legend>
      {options.map((option, i) => (
        <label key={option.value} className="flex flex-1">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="peer sr-only"
          />
          <span
            className={cn(
              'state-layer flex h-10 flex-1 cursor-pointer items-center justify-center gap-1 border border-outline text-[13px] font-medium text-on-surface-variant transition-[border-radius]',
              // The outer ends are 20px, half the height: an infinite radius (rounded-*-full) would make CSS
              // shrink the 8px corners beside it to nothing.
              i === 0
                ? 'rounded-l-[20px] rounded-r-md'
                : i === last
                  ? 'rounded-l-md rounded-r-[20px]'
                  : 'rounded-md',
              'peer-checked:rounded-full peer-checked:border-transparent peer-checked:bg-primary peer-checked:font-semibold peer-checked:text-on-primary',
              'peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-focus-visible:outline peer-focus-visible:before:opacity-12',
              // Pressed by Space on the input too, not only by the pointer on the segment.
              'peer-active:before:opacity-12',
            )}
          >
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
