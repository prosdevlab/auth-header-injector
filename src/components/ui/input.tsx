import * as React from 'react';

import { cn } from '@/shared/lib/utils';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          // The board's text field: 44px, a 4px corner, a 1px outline; 2px of primary when focused, 2px of
          // error when invalid.
          'flex h-11 w-full rounded border border-outline bg-surface px-3 text-[13px] transition-colors placeholder:text-on-surface-variant focus-visible:border-2 focus-visible:border-primary focus-visible:px-[11px] focus-visible:outline-none aria-[invalid=true]:border-2 aria-[invalid=true]:border-error aria-[invalid=true]:px-[11px] disabled:cursor-not-allowed disabled:border-on-surface/[0.12] disabled:text-on-surface/[0.38]',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input };
