import { forwardRef, useRef } from 'react';
import { Button, type ButtonProps } from './button';

interface FileButtonProps extends Omit<ButtonProps, 'onClick' | 'type'> {
  /** The kinds of file the dialog offers, as `<input accept>` takes them. */
  accept: string;
  onFile: (file: File) => void;
}

/**
 * A button that opens the browser's file dialog, through a hidden `<input type="file">`: the button is
 * what people see and Tab to. Focus stays on it when the dialog is cancelled. The same file can be chosen
 * twice running.
 */
export const FileButton = forwardRef<HTMLButtonElement, FileButtonProps>(
  ({ accept, onFile, children, ...props }, ref) => {
    const input = useRef<HTMLInputElement>(null);
    return (
      <>
        <Button {...props} ref={ref} type="button" onClick={() => input.current?.click()}>
          {children}
        </Button>
        <input
          ref={input}
          type="file"
          accept={accept}
          hidden
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onFile(file);
          }}
        />
      </>
    );
  },
);
FileButton.displayName = 'FileButton';
