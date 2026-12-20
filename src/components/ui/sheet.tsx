import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { Icon } from './icon';

interface SheetProps {
  title: string;
  /** Close (×) and Cancel: the sheet's owner decides what closing discards. */
  onClose: () => void;
  /** Called as the sheet opens, to put focus where typing starts; Radix's choice otherwise. */
  onOpenFocus?: (event: Event) => void;
  /** Called as the sheet goes, to put focus somewhere other than where it was before it opened. */
  onCloseFocus?: (event: Event) => void;
  children: ReactNode;
  /** The action row, under a divider. */
  footer: ReactNode;
}

/**
 * A full-panel sheet over the side panel: a header with its title and Close, a scrolling body, and an
 * action row. Radix keeps focus inside and hides the panel behind it from screen readers. Esc and a click
 * outside don't close it: someone typing a token shouldn't lose it to a stray key.
 */
export function Sheet({ title, onClose, onOpenFocus, onCloseFocus, children, footer }: SheetProps) {
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          {...(onOpenFocus ? { onOpenAutoFocus: onOpenFocus } : {})}
          {...(onCloseFocus ? { onCloseAutoFocus: onCloseFocus } : {})}
          className="fixed inset-0 z-50 flex flex-col bg-surface text-on-surface"
        >
          <div className="flex items-center gap-1 border-b border-outline-variant py-1 pr-1 pl-4">
            <DialogPrimitive.Title className="flex-1 text-base font-semibold">
              {title}
            </DialogPrimitive.Title>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="state-layer flex size-12 items-center justify-center rounded-full text-on-surface-variant"
            >
              <Icon name="close" size={24} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">{children}</div>
          <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant px-4 py-3">
            {footer}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
