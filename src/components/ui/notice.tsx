import { type ReactNode, useId } from 'react';
import { cn } from '@/shared/lib/utils';
import { Icon, type IconName } from './icon';

const TONES = {
  error: 'bg-error-container text-on-error-container',
  warning: 'bg-warning-container text-on-surface',
  info: 'bg-surface-container text-on-surface',
};

/** Focuses an element as it appears. Stable, so React calls it once per element, not on every render. */
const focusNow = (element: HTMLElement | null) => element?.focus();

interface NoticeProps {
  tone: keyof typeof TONES;
  icon: IconName;
  title: ReactNode;
  /**
   * Something just went wrong: an alert, read out at once. Otherwise a section labelled by its heading,
   * for a state that is already there when the panel opens.
   */
  urgent?: boolean;
  children: ReactNode;
  /** Its buttons, on their own line at the end. */
  actions?: ReactNode;
  /**
   * It answers what someone just did: focus moves to its heading as it appears. Give it a new `key` to
   * move focus there again.
   */
  focus?: boolean;
}

/** A card above the list: an icon, a heading, what it means, and what to do about it. */
export function Notice({ tone, icon, title, urgent, children, actions, focus }: NoticeProps) {
  const id = useId();
  const box = cn('flex gap-2.5 rounded-lg p-3 leading-normal', TONES[tone]);
  const heading = focus ? { tabIndex: -1, ref: focusNow } : {};
  const body = (
    <>
      <Icon name={icon} />
      <div className="flex flex-1 flex-col gap-1.5">
        {urgent ? (
          <strong {...heading}>{title}</strong>
        ) : (
          <h2 id={id} {...heading} className="font-semibold">
            {title}
          </h2>
        )}
        {children}
        {actions ? <div className="flex flex-wrap justify-end gap-2">{actions}</div> : null}
      </div>
    </>
  );
  return (
    <div className="mx-4 mt-3 mb-1">
      {urgent ? (
        <div role="alert" className={box}>
          {body}
        </div>
      ) : (
        <section aria-labelledby={id} className={box}>
          {body}
        </section>
      )}
    </div>
  );
}
