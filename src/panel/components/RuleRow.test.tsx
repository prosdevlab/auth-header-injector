import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Rule } from '@/shared/types';
import { RuleRow } from './RuleRow';

const token = 'ghp_SECRETabcdefghijkl9f2c';
const rule: Rule = {
  id: 'r1',
  chromeId: 1,
  label: 'GitHub (dev)',
  site: 'api.github.com',
  token,
  scheme: 'Bearer',
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
};
const noop = () => {};
const html = (r: Rule) =>
  renderToStaticMarkup(
    <RuleRow
      rule={r}
      onToggle={noop}
      onEdit={noop}
      onDelete={noop}
      onCopyToken={noop}
      onDuplicate={noop}
    />,
  );

describe('RuleRow', () => {
  it('shows the token as "ends in" and its last 4 characters', () => {
    expect(html(rule)).toContain('Bearer, ends in 9f2c');
  });

  it('never shows any more of the token', () => {
    const out = html(rule);
    for (let i = 0; i + 5 <= token.length; i++) expect(out).not.toContain(token.slice(i, i + 5));
  });

  it('names the rule by its label, with the pattern under it, and names its controls', () => {
    const out = html(rule);
    expect(out).toContain('GitHub (dev)');
    expect(out).toContain('api.github.com');
    expect(out).toContain('aria-label="Use GitHub (dev)"');
    expect(out).toContain('aria-label="More actions for GitHub (dev)"');
  });

  it('names a rule with no label by its pattern, once', () => {
    const { label: _none, ...unlabelled } = rule;
    expect(html(unlabelled).match(/>api\.github\.com</g)).toHaveLength(1); // shown once, as the name
  });
});
