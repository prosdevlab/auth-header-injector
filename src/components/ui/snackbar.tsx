/**
 * Material 3 snackbar: a short message at the bottom of the panel, on the inverse surface. Announced as it
 * appears; it holds no action, so it can go on its own.
 */
export function Snackbar({ message }: { message: string | null }) {
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-3 bottom-3 z-40 flex justify-center"
    >
      {message ? (
        <div className="flex min-h-12 w-full items-center rounded bg-inverse-surface px-4 text-inverse-on-surface">
          {message}
        </div>
      ) : null}
    </div>
  );
}
