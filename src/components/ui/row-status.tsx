import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Icon, type IconName } from './icon';

const TONES = {
  neutral: 'text-on-surface-variant',
  warning: 'text-warning',
  error: 'text-error',
};

interface RowStatusProps {
  tone: keyof typeof TONES;
  /** Drawn before the words; none for a line that only explains. */
  icon?: IconName;
  /** For a control that the line describes (`aria-describedby`). */
  id?: string;
  children: ReactNode;
}

/** A row's state in a short line under its details: an icon in its tone, and the words. */
export function RowStatus({ tone, icon, id, children }: RowStatusProps) {
  return (
    <span id={id} className={cn('flex gap-1 text-xs leading-[1.4]', TONES[tone])}>
      {icon ? <Icon name={icon} size={16} /> : null}
      <span>{children}</span>
    </span>
  );
}
