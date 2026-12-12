import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from '@/shared/lib/utils';

const buttonVariants = cva(
  // Material 3 buttons: fully round, a state layer for hover and press, and the disabled look (38% content,
  // 12% container). The focus ring is global (globals.css).
  'state-layer inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-colors disabled:pointer-events-none disabled:text-on-surface/[0.38] [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        // Filled
        default: 'bg-primary text-on-primary disabled:bg-on-surface/[0.12]',
        // Destructive text, as the board's "Delete rule"
        destructive: 'text-error',
        // Outlined
        outline: 'border border-outline-variant text-primary disabled:border-on-surface/[0.12]',
        // Tonal
        secondary:
          'bg-secondary-container text-on-secondary-container disabled:bg-on-surface/[0.12]',
        // Text and icon buttons in the surface's own colour
        ghost: 'text-on-surface-variant',
        // Text
        link: 'text-primary',
      },
      size: {
        default: 'h-10 px-6',
        sm: 'h-8 px-3 text-xs',
        lg: 'h-11 px-8',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
