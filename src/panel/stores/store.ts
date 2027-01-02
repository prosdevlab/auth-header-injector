/**
 * Data the panel follows from Chrome, without effects: a store loads on its first subscriber, keeps itself
 * current from Chrome's events while anyone subscribes, and React reads it with useSyncExternalStore.
 */

import { useSyncExternalStore } from 'react';

export type Loadable<T> =
  { status: 'loading' } | { status: 'ready'; value: T } | { status: 'error'; error: string };

/** Where a store's data comes from. */
export interface Source<T> {
  /** Reads the current value. */
  load(): Promise<T>;
  /**
   * Starts listening to Chrome: calls `set` with a new value, or `reload` to read it afresh; `current`
   * gives what the store shows now. Returns the function that stops listening.
   */
  watch(set: (value: T) => void, reload: () => void, current: () => Loadable<T>): () => void;
}

export interface Store<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): Loadable<T>;
  /** Shows a value the panel already knows. */
  set(value: T): void;
  /**
   * For a value asked for now and known later, such as a save's reply: returns a `set` that does nothing if
   * the store has shown another value in the meantime, since that one may be newer.
   */
  setLater(): (value: T) => void;
  /** Reads the value afresh. */
  reload(): Promise<void>;
}

export function createStore<T>(source: Source<T>): Store<T> {
  let snapshot: Loadable<T> = { status: 'loading' };
  /** Counts every new value, so a read that finishes late never replaces a newer one. */
  let version = 0;
  /** Counts reads: only the latest one started shows its result. */
  let reads = 0;
  let stop: (() => void) | undefined;
  const listeners = new Set<() => void>();

  const show = (next: Loadable<T>) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  const set = (value: T) => {
    version += 1;
    show({ status: 'ready', value });
  };
  const reload = async () => {
    const read = ++reads;
    const started = version;
    const current = () => read === reads && version === started;
    try {
      const value = await source.load();
      if (current()) set(value);
    } catch (error) {
      if (current()) show({ status: 'error', error: String(error) });
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (!stop) {
        stop = source.watch(
          set,
          () => void reload(),
          () => snapshot,
        );
        void reload();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop?.();
          stop = undefined;
        }
      };
    },
    getSnapshot: () => snapshot,
    set,
    setLater() {
      const asked = version;
      return (value) => {
        if (version === asked) set(value);
      };
    },
    reload,
  };
}

/** The store's current state, re-rendering when it changes. */
export function useStore<T>(store: Store<T>): Loadable<T> {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

/** The value, or `fallback` while loading or after a failed read. */
export function valueOr<T>(state: Loadable<T>, fallback: T): T {
  return state.status === 'ready' ? state.value : fallback;
}
