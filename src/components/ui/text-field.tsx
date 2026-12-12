import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Icon } from './icon';

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: ReactNode;
  /** Adds "(optional)" after the label. */
  optional?: boolean;
  /** Help under the field, shown unless there is an error. */
  hint?: ReactNode;
  /** The field's problem: a 2px error outline, an error icon and the message under it. */
  error?: ReactNode;
  /** A control inside the field, after the text: an icon button. */
  trailing?: ReactNode;
  /** Between the field and its hint: suggestion chips. */
  below?: ReactNode;
  /** Monospace text, for addresses and tokens. */
  mono?: boolean;
}

/**
 * Material 3 outlined text field: a label above, a 44px field with a 4px corner and a 1px outline, 2px of
 * primary when focused and 2px of error when invalid, and a hint or error message below it.
 */
export function TextField({
  id,
  label,
  optional,
  hint,
  error,
  trailing,
  below,
  mono,
  className,
  ...input
}: TextFieldProps) {
  const message = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
        {optional ? <span className="font-normal text-on-surface-variant"> (optional)</span> : null}
      </label>
      <div
        className={cn(
          'flex h-11 items-center gap-1 rounded border border-outline bg-surface px-3',
          'focus-within:border-2 focus-within:border-primary focus-within:px-[11px]',
          error && 'border-2 border-error px-[11px] focus-within:border-error',
        )}
      >
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? `${id}-message` : undefined}
          className={cn(
            'min-w-0 flex-1 bg-transparent text-[13px] placeholder:text-outline focus-visible:outline-hidden',
            mono && 'font-mono text-xs',
            className,
          )}
          {...input}
        />
        {error ? <Icon name="error" className="text-error" /> : null}
        {trailing}
      </div>
      {below}
      {message ? (
        <span
          id={`${id}-message`}
          className={cn('text-xs leading-[1.4]', error ? 'text-error' : 'text-on-surface-variant')}
        >
          {message}
        </span>
      ) : null}
    </div>
  );
}
