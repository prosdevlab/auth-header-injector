import type { RuleInput, TieAnswer } from '@/background/changes';
import type { Rule } from '@/shared/types';
import { rulesStore, sendRuleChange } from '../stores';
import { Refused } from '../stores/sources';
import { useStore, valueOr } from '../stores/store';
import { SaveFailed } from '../utils/sheet';

interface UseAuthRulesReturn {
  rules: Rule[];
  loading: boolean;
  error: string | null;
  /**
   * Saves a rule from the sheet, added or edited, with a tie's answer. Rejects with `SaveFailed`: the
   * worker's reason, or none if it didn't answer.
   */
  saveRule: (rule: RuleInput, tie: TieAnswer | undefined) => Promise<void>;
  updateRule: (id: string, updates: Partial<RuleInput>) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;
  /** Deletes a rule from the sheet. Rejects with `SaveFailed`, as `saveRule` does. */
  removeRule: (id: string) => Promise<void>;
  /** Undo for a delete: the rule back exactly as it was, at its place in the list. */
  restoreRule: (rule: Rule, index: number) => Promise<void>;
}

/** Every rule, kept current from storage, and one change at a time to the worker. */
export function useAuthRules(): UseAuthRulesReturn {
  const state = useStore(rulesStore);
  const rules = valueOr(state, []);

  return {
    rules,
    loading: state.status === 'loading',
    error: state.status === 'error' ? state.error : null,
    updateRule: async (id, updates) => {
      const rule = rules.find((r) => r.id === id);
      if (!rule) return;
      await sendRuleChange({ type: 'UPDATE_RULE', data: { ...rule, ...updates } });
    },
    saveRule: async (rule, tie) => {
      const type = rules.some((r) => r.id === rule.id) ? 'UPDATE_RULE' : 'ADD_RULE';
      await failsAsSave(sendRuleChange({ type, data: rule, ...(tie ? { tie } : {}) }));
    },
    deleteRule: (id) => sendRuleChange({ type: 'DELETE_RULE', data: { id } }),
    removeRule: (id) => failsAsSave(sendRuleChange({ type: 'DELETE_RULE', data: { id } })),
    restoreRule: (rule, index) => sendRuleChange({ type: 'RESTORE_RULE', data: { rule, index } }),
  };
}

/** The change, with a failure as the sheet shows it: the worker's reason, or none if it didn't answer. */
async function failsAsSave(change: Promise<void>): Promise<void> {
  try {
    await change;
  } catch (error) {
    throw new SaveFailed(error instanceof Refused ? error.message : undefined);
  }
}
