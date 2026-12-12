import { useCallback, useEffect, useState } from 'react';
import type { AuthRule } from '@/shared/types';

/** The worker's rule messages: one change each. */
type RuleChange =
  | { type: 'ADD_RULE'; data: AuthRule }
  | { type: 'UPDATE_RULE'; data: AuthRule }
  | { type: 'DELETE_RULE'; data: { id: string } };

interface UseAuthRulesReturn {
  rules: AuthRule[];
  loading: boolean;
  error: string | null;
  addRule: (rule: Omit<AuthRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateRule: (id: string, updates: Partial<AuthRule>) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;
  refreshRules: () => Promise<void>;
}

export function useAuthRules(): UseAuthRulesReturn {
  const [rules, setRules] = useState<AuthRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchRules = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const response = await chrome.runtime.sendMessage({ type: 'GET_RULES' });

      if (response.success) {
        setRules(response.data || []);
      } else {
        setError(response.error || 'Failed to fetch rules');
      }
    } catch (err) {
      setError(String(err));
      console.error('[useAuthRules] Error fetching rules:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  /** Sends one change to the worker, then shows every rule as the worker now has them. */
  const sendChange = useCallback(async (change: RuleChange) => {
    try {
      const response = await chrome.runtime.sendMessage(change);

      if (response.success) {
        setRules(response.data || []);
      } else {
        throw new Error(response.error || 'Failed to save rules');
      }
    } catch (err) {
      setError(String(err));
      console.error('[useAuthRules] Error saving rules:', err);
      throw err;
    }
  }, []);

  const addRule = useCallback(
    async (rule: Omit<AuthRule, 'id' | 'createdAt' | 'updatedAt'>) => {
      const newRule: AuthRule = {
        ...rule,
        scheme: rule.scheme || 'Bearer', // Default to Bearer if not provided
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await sendChange({ type: 'ADD_RULE', data: newRule });
    },
    [sendChange],
  );

  const updateRule = useCallback(
    async (id: string, updates: Partial<AuthRule>) => {
      const rule = rules.find((r) => r.id === id);
      if (!rule) return;
      await sendChange({
        type: 'UPDATE_RULE',
        data: { ...rule, ...updates, updatedAt: Date.now() },
      });
    },
    [rules, sendChange],
  );

  const deleteRule = useCallback(
    async (id: string) => {
      await sendChange({ type: 'DELETE_RULE', data: { id } });
    },
    [sendChange],
  );

  // Initial fetch
  useEffect(() => {
    fetchRules();
  }, [fetchRules]);

  return {
    rules,
    loading,
    error,
    addRule,
    updateRule,
    deleteRule,
    refreshRules: fetchRules,
  };
}
