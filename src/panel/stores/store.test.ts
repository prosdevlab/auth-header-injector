import { describe, expect, it, vi } from 'vitest';
import { createStore, type Source } from './store';

/** A source whose reads the test finishes by hand, in any order. */
function manualSource<T>() {
  const reads: Array<{ resolve: (value: T) => void; reject: (error: unknown) => void }> = [];
  const watching = { set: (_: T) => {}, reload: () => {}, stopped: 0, started: 0 };
  const source: Source<T> = {
    load: () => new Promise<T>((resolve, reject) => reads.push({ resolve, reject })),
    watch: (set, reload) => {
      watching.started += 1;
      watching.set = set;
      watching.reload = reload;
      return () => {
        watching.stopped += 1;
      };
    },
  };
  return { source, reads, watching };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createStore', () => {
  it('loads when the first subscriber comes, and tells subscribers', async () => {
    const { source, reads } = manualSource<number>();
    const store = createStore(source);
    expect(reads).toHaveLength(0);

    const listener = vi.fn();
    store.subscribe(listener);
    expect(store.getSnapshot()).toEqual({ status: 'loading' });
    reads[0]?.resolve(1);
    await tick();

    expect(store.getSnapshot()).toEqual({ status: 'ready', value: 1 });
    expect(listener).toHaveBeenCalled();
  });

  it('keeps one snapshot object until the value changes, as useSyncExternalStore needs', async () => {
    const { source, reads } = manualSource<number>();
    const store = createStore(source);
    store.subscribe(() => {});
    reads[0]?.resolve(1);
    await tick();
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it('shows what Chrome reports while subscribed', async () => {
    const { source, reads, watching } = manualSource<number>();
    const store = createStore(source);
    store.subscribe(() => {});
    reads[0]?.resolve(1);
    await tick();

    watching.set(2);
    expect(store.getSnapshot()).toEqual({ status: 'ready', value: 2 });
  });

  it('never lets a read that finishes late replace a newer value', async () => {
    const { source, reads, watching } = manualSource<number>();
    const store = createStore(source);
    store.subscribe(() => {});

    watching.set(2); // a change arrives before the first read answers
    reads[0]?.resolve(1);
    await tick();

    expect(store.getSnapshot()).toEqual({ status: 'ready', value: 2 });
  });

  it('shows only the latest of two reads, whichever finishes first', async () => {
    const { source, reads, watching } = manualSource<string>();
    const store = createStore(source);
    store.subscribe(() => {});
    watching.reload();

    reads[1]?.resolve('second');
    reads[0]?.resolve('first');
    await tick();

    expect(store.getSnapshot()).toEqual({ status: 'ready', value: 'second' });
  });

  it('shows a failed read as an error', async () => {
    const { source, reads } = manualSource<number>();
    const store = createStore(source);
    store.subscribe(() => {});
    reads[0]?.reject(new Error('no answer'));
    await tick();
    expect(store.getSnapshot()).toEqual({ status: 'error', error: 'Error: no answer' });
  });

  it('stops listening when the last subscriber leaves, and starts again with the next', () => {
    const { source, reads, watching } = manualSource<number>();
    const store = createStore(source);
    const leaveA = store.subscribe(() => {});
    const leaveB = store.subscribe(() => {});
    expect([watching.started, reads.length]).toEqual([1, 1]);

    leaveA();
    expect(watching.stopped).toBe(0);
    leaveB();
    expect(watching.stopped).toBe(1);

    store.subscribe(() => {});
    expect([watching.started, reads.length]).toEqual([2, 2]);
  });

  it('shows a reply when nothing came before it', () => {
    const { source } = manualSource<number>();
    const store = createStore(source);
    store.set(1);
    const show = store.setLater();
    show(2);
    expect(store.getSnapshot()).toEqual({ status: 'ready', value: 2 });
  });

  it('never lets a reply replace a value that came while it was awaited', async () => {
    const { source, reads, watching } = manualSource<number>();
    const store = createStore(source);
    store.subscribe(() => {});
    reads[0]?.resolve(1);
    await tick();

    const show = store.setLater(); // a change is sent
    watching.set(3); // another window's later change is stored first
    show(2); // then this change's reply arrives

    expect(store.getSnapshot()).toEqual({ status: 'ready', value: 3 });
  });

  it('shows a value set by the panel at once', () => {
    const { source } = manualSource<number>();
    const store = createStore(source);
    store.set(5);
    expect(store.getSnapshot()).toEqual({ status: 'ready', value: 5 });
  });
});
