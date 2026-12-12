import type { SVGProps } from 'react';
import { cn } from '@/shared/lib/utils';
import { ICON_PATHS, type IconName } from './icon-paths';

export type { IconName };

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  name: IconName;
  /** Width and height in pixels, unless a class sets them. */
  size?: number;
  /** Names the icon for screen readers. Without it the icon is decorative and hidden from them. */
  label?: string;
}

/** A Material Symbol (Rounded, weight 400), drawn in the text colour. */
export function Icon({ name, size = 20, label, className, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 -960 960 960"
      width={size}
      height={size}
      fill="currentColor"
      className={cn('shrink-0', className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      {...props}
    >
      {label ? <title>{label}</title> : null}
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
