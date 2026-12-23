import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Rule } from '@/shared/types';
import { RowActions, RuleRow } from './RuleRow';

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
const html = (r: Rule, unused?: 'newer' | 'skipped') =>
  renderToStaticMarkup(
    <RuleRow
      rule={r}
      unused={unused}
      onToggle={noop}
      onEdit={noop}
      onDelete={noop}
      onCopyToken={noop}
      onDuplicate={noop}
      onAddToken={noop}
    />,
  );

describe('RuleRow', () => {
  it('shows the token as "ends in" and its last 4 characters', () => {
    expect(html(rule)).toContain('Bearer, ends in 9f2c');
  });

  it('says when a rule also adds its header as a page opens, and only then', () => {
    expect(html({ ...rule, pageLoads: true })).toContain('Also when a page of it opens');
    expect(html(rule)).not.toContain('when a page');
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

describe('a rule this version does not use', () => {
  it("shows a later release's rule without a switch, and says why, linked to its actions", () => {
    const out = html(rule, 'newer').replaceAll('&#x27;', "'");
    expect(out).not.toContain('role="switch"');
    expect(out).toContain("Made by a newer Auth HI!, so it isn't used here.");
    const id = /<span id="([^"]+)"[^>]*><span>Made by a newer/.exec(out)?.[1];
    expect(out).toContain(`aria-describedby="${id}"`);
  });

  it('keeps the switch for a rule left out for its token, and says how to fix it', () => {
    const out = html(rule, 'skipped').replaceAll('&#x27;', "'");
    expect(out).toContain('role="switch"');
    expect(out).toContain(
      "Its token has a line break, so it isn't sent. Edit it to fix the token.",
    );
  });
});

describe('a rule with no token yet, as an import brings it', () => {
  const imported: Rule = { ...rule, token: '', enabled: false, label: 'Staging v1' };

  it("has Add token in the switch's place, named for the rule, and says so", () => {
    const out = html(imported);
    expect(out).not.toContain('role="switch"');
    expect(out).toContain('aria-label="Add token to Staging v1"');
    expect(out).toContain('No token yet');
    // Only its kind: nothing to show the end of.
    expect(out).toContain('>Bearer<');
    expect(out).not.toContain('short token');
  });

  it('asks a Basic rule for its username too, but not one that has it with an empty password', () => {
    const basic: Rule = { ...imported, scheme: 'Basic' };
    expect(html(basic)).toContain('aria-label="Add token to Staging v1"');
    expect(html(basic)).toContain('>Basic<');
    const user = html({ ...basic, username: 'dev' });
    expect(user).toContain('role="switch"');
    expect(user).not.toContain('No token yet');
  });

  it('names a Custom rule by its header', () => {
    expect(html({ ...imported, scheme: 'Raw', header: 'X-API-Key' })).toContain('>X-API-Key<');
  });

  it('keeps the switch of a rule already on with no token, so it can be turned off', () => {
    const out = html({ ...imported, enabled: true });
    expect(out).toContain('role="switch"');
    expect(out).not.toContain('Add token');
    expect(out).toContain('No token yet');
  });

  it('keeps the switch for a rule with a token', () => {
    expect(html(rule)).not.toContain('Add token');
    expect(html(rule)).not.toContain('No token yet');
  });
});

describe('RowActions', () => {
  const actions = (newer: boolean, tokenless: boolean) =>
    renderToStaticMarkup(
      <RowActions
        id="a"
        newer={newer}
        tokenless={tokenless}
        onEdit={noop}
        onCopyToken={noop}
        onDuplicate={noop}
        onDelete={noop}
      />,
    );

  it('offers every action for a rule with a token', () => {
    const out = actions(false, false);
    for (const name of ['Edit', 'Copy token', 'Duplicate for another site', 'Delete']) {
      expect(out).toContain(name);
    }
  });

  it('hides Copy token when there is nothing to copy', () => {
    const out = actions(false, true);
    expect(out).not.toContain('Copy token');
    expect(out).toContain('Edit');
    expect(out).toContain('Duplicate for another site');
  });

  it("offers only Copy token and Delete for a later release's rule", () => {
    const out = actions(true, false);
    expect(out).not.toContain('Edit');
    expect(out).not.toContain('Duplicate');
    expect(out).toContain('Copy token');
  });
});

describe('a rule whose token has expired', () => {
  const exp = 1_766_066_520; // seconds
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const jwt = `${part({ alg: 'HS256' })}.${part({ exp })}.c2lnbmF0dXJl`;
  const at = (ms: number) => vi.useFakeTimers({ now: ms, toFake: ['Date'] });
  afterEach(() => vi.useRealTimers());

  it('says "Expired", in the warning tone, once exp has passed', () => {
    at(exp * 1000 + 1000);
    expect(html({ ...rule, token: jwt })).toMatch(/text-warning[^>]*>.*<span>Expired<\/span>/);
  });

  it('says when it expires, in the neutral tone, a second before exp', () => {
    at(exp * 1000 - 1000);
    const row = html({ ...rule, token: jwt });
    expect(row).not.toContain('Expired');
    // The status line itself is neutral; how the date is written is checked, per language, in expiry.test.ts.
    expect(row).toMatch(
      /<span class="[^"]*text-on-surface-variant"><svg(?:(?!<\/svg>)[\s\S])*<\/svg><span>Expires [^<]+<\/span><\/span>/,
    );
  });

  it('says "Expired" at exp itself', () => {
    at(exp * 1000);
    expect(html({ ...rule, token: jwt })).toContain('<span>Expired</span>');
  });

  it('says nothing for a token that is not a JWT, or a Basic password', () => {
    at(exp * 1000 + 1000);
    for (const r of [rule, { ...rule, scheme: 'Basic' as const, username: 'me', token: jwt }]) {
      expect(html(r)).not.toContain('Expired');
      expect(html(r)).not.toContain('Expires');
    }
  });

  it("leaves a newer release's rule to its own line", () => {
    at(exp * 1000 + 1000);
    expect(html({ ...rule, token: jwt }, 'newer')).not.toMatch(/Expire/);
  });
});
