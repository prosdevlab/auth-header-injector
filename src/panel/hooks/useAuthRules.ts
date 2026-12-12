import type { RuleInput } from '@/background/changes';
import type { Rule } from '@/shared/types';
import { rulesStore, sendRuleChange } from '../stores';
import { useStore, valueOr } from '../stores/store';

interface UseAuthRulesReturn {
  rules: Rule[];
  loading: boolean;
  error: string | null;
  addRule: (rule: Omit<RuleInput, 'id'>) => Promise<void>;
  updateRule: (id: string, updates: Partial<RuleInput>) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;
}

/** Every rule, kept current from storage, and one change at a time to the worker. */
export function useAuthRules(): UseAuthRulesReturn {
  const state = useStore(rulesStore);
  const rules = valueOr(state, []);

  return {
    rules,
    loading: state.status === 'loading',
    error: state.status === 'error' ? state.error : null,
    addRule: (rule) =>
      sendRuleChange({ type: 'ADD_RULE', data: { ...rule, id: crypto.randomUUID() } }),
    updateRule: async (id, updates) => {
      const rule = rules.find((r) => r.id === id);
      if (!rule) return;
      await sendRuleChange({ type: 'UPDATE_RULE', data: { ...rule, ...updates } });
    },
    deleteRule: (id) => sendRuleChange({ type: 'DELETE_RULE', data: { id } }),
  };
}
