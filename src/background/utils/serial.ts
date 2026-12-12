/**
 * Runs jobs one after another, in the order they were given. A job that fails rejects its own promise
 * and doesn't stop the next.
 */
export function createQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (job) => {
    const run = tail.then(job);
    tail = run.catch(() => undefined);
    return run;
  };
}

/** Runs `job` on the first call only; every call gets the first call's promise. */
export function once<T>(job: () => Promise<T>): () => Promise<T> {
  let started: Promise<T> | undefined;
  return () => {
    started ??= job();
    return started;
  };
}
