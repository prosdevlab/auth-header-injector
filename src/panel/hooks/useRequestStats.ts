import { statsStore } from '../stores';
import { useStore, valueOr } from '../stores/store';
import type { RequestStatsMap } from '../utils/requestStats';

/** The request stats, kept current from storage. Read them with the functions in utils/requestStats. */
export function useRequestStats(): { stats: RequestStatsMap; loading: boolean } {
  const state = useStore(statsStore);
  return { stats: valueOr(state, {}), loading: state.status === 'loading' };
}
