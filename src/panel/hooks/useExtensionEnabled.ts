import { enabledStore, sendEnabled } from '../stores';
import { useStore, valueOr } from '../stores/store';

interface UseExtensionEnabledReturn {
  isEnabled: boolean;
  loading: boolean;
  error: string | null;
  setEnabled: (enabled: boolean) => Promise<void>;
}

/** Whether Auth HI! is on, kept current from storage, and the switch. */
export function useExtensionEnabled(): UseExtensionEnabledReturn {
  const state = useStore(enabledStore);
  return {
    isEnabled: valueOr(state, true),
    loading: state.status === 'loading',
    error: state.status === 'error' ? state.error : null,
    setEnabled: sendEnabled,
  };
}
