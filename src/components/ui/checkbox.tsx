import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Icon } from './icon';

/**
 * A yes or no, with the browser's own `<input type="checkbox">`: Space, one Tab stop and its screen-reader
 * role come from the browser. The input is hidden visually, and what follows it is drawn with `peer-*`, as
 * the radios are: the Material 3 look, the state layer and the focus ring.
 */

interface CheckboxProps {
  /** The input's id, unique on the page. */
  id: string;
  label: ReactNode;
  /** A second line, under the label. */
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** A Material 3 checkbox: an 18px box with 4px corners (the house minimum), filled in primary with a tick when checked. */
export function Checkbox({ id, label, description, checked, onChange }: CheckboxProps) {
  // The label names the box and the description describes it, so a screen reader says each once.
  const describedBy = description ? `${id}-description` : undefined;
  return (
    <label htmlFor={id} className="group relative flex min-h-10 cursor-pointer items-center gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-labelledby={`${id}-label`}
        aria-describedby={describedBy}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          // The box, with the state layer as ::before; the tick, shown when checked.
          'relative flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border-2 border-on-surface-variant text-on-primary',
          'peer-checked:border-primary peer-checked:bg-primary [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100',
          'before:absolute before:-inset-[11px] before:rounded-full before:bg-on-surface before:opacity-0 before:transition-opacity',
          // Hover and press anywhere on the label, the words included: 8% and 12%, as `state-layer`.
          'group-hover:before:opacity-8 peer-focus-visible:before:opacity-12 group-active:before:opacity-12',
          'peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-focus-visible:outline',
        )}
      >
        <Icon name="check" size={16} />
      </span>
      <span className="flex flex-col gap-0.5">
        <span id={`${id}-label`}>{label}</span>
        {description ? (
          <span id={describedBy} className="text-xs text-on-surface-variant">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}
