import * as SwitchPrimitives from '@radix-ui/react-switch';
import * as React from 'react';
import { cn } from '@/shared/lib/utils';
import { Icon } from './icon';

/**
 * Material 3 switch, one size: 52×32. Off is an outlined track with a 16px handle; on is a primary track
 * with a 24px handle and a check. Hover and press show a 40px state layer around the handle; the focus ring
 * is global. Name it with `aria-label` or a `<label htmlFor>`.
 */
const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      'group relative inline-flex h-8 w-[52px] shrink-0 items-center rounded-full border-2 transition-colors',
      'border-outline bg-surface-container-highest',
      'data-[state=checked]:border-primary data-[state=checked]:bg-primary',
      'disabled:cursor-not-allowed disabled:opacity-38',
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        // The state layer: a 40px circle around the handle, in the handle's content colour.
        'pointer-events-none relative flex items-center justify-center rounded-full transition-all',
        'before:absolute before:left-1/2 before:top-1/2 before:size-10 before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-full before:bg-on-surface before:opacity-0 before:transition-opacity',
        'group-hover:before:opacity-8 group-active:before:opacity-12 group-disabled:before:opacity-0',
        // Off: a 16px handle in the outline colour, 6px from the left edge (4px inside the 2px border).
        'size-4 translate-x-1 bg-outline',
        // On: a 24px handle with a check, 4px from the right edge.
        'data-[state=checked]:size-6 data-[state=checked]:translate-x-[22px] data-[state=checked]:bg-on-primary',
      )}
    >
      <Icon
        name="check"
        size={16}
        className="hidden text-on-primary-container group-data-[state=checked]:block"
      />
    </SwitchPrimitives.Thumb>
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
