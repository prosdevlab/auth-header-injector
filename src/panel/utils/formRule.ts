/**
 * Today's rule form still asks for one pattern; the worker takes v2 rules. These convert between them.
 * Temporary: they go when the rule sheet asks for a site and path.
 */

import type { RuleInput } from '@/background/changes';
import { patternOf, whereOf } from '@/background/rules';
import type { AuthRule, Rule } from '@/shared/types';

/** What the form edits. */
export type FormRule = Omit<AuthRule, 'id' | 'createdAt' | 'updatedAt'>;

/** A v2 rule as the form shows it: its site and path, or its filter, as one pattern. */
export const toFormRule = (rule: Rule): AuthRule => ({
  id: rule.id,
  pattern: patternOf(rule),
  token: rule.token,
  ...(rule.label === undefined ? {} : { label: rule.label }),
  scheme: rule.scheme,
  enabled: rule.enabled,
  createdAt: rule.createdAt,
  updatedAt: rule.updatedAt,
});

/**
 * What the form saved, as the worker takes it. The form's Basic token is already encoded, as in 0.1.x, so
 * it is sent "As is", with the same header: v2's Basic is built from a username and password.
 */
export const fromFormRule = (form: FormRule): Omit<RuleInput, 'id'> => ({
  ...whereOf(form.pattern),
  ...(form.label ? { label: form.label } : {}),
  ...(form.scheme === 'Basic'
    ? { scheme: 'Raw' as const, token: `Basic ${form.token}` }
    : { scheme: form.scheme ?? 'Bearer', token: form.token }),
  enabled: form.enabled,
});
