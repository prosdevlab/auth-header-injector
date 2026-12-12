import { tabStore } from '../stores';
import type { CurrentTab } from '../stores/sources';
import { useStore, valueOr } from '../stores/store';

export type { CurrentTab };

const NONE: CurrentTab = { url: null, title: null, isRestricted: false };

/** The active tab's address, kept current as tabs change. */
export function useCurrentTab() {
  const state = useStore(tabStore);
  return { tab: valueOr(state, NONE), loading: state.status === 'loading' };
}
