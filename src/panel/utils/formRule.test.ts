import { describe, expect, it } from 'vitest';
import { headerValue, urlFilterOf } from '@/background/rules';
import { toUrlFilter } from '@/background/utils/requestTracking';
import type { Rule } from '@/shared/types';
import { type FormRule, fromFormRule, toFormRule } from './formRule';

const form = (pattern: string, extra: Partial<FormRule> = {}): FormRule => ({
  pattern,
  token: 'abc123',
  scheme: 'Bearer',
  enabled: true,
  ...extra,
});

/** The rule the worker would store from the form. */
const saved = (f: FormRule): Rule => ({
  ...fromFormRule(f),
  id: '1',
  chromeId: 1,
  createdAt: 1,
  updatedAt: 1,
});

describe('fromFormRule', () => {
  it.each([
    ['api.example.com', { site: 'api.example.com' }],
    ['api.example.com/v1', { site: 'api.example.com', path: '/v1' }],
    ['*.example.com', { site: '*.example.com' }],
    ['https://api.example.com', { site: '', filter: 'https://api.example.com' }],
    ['||api.example.com^', { site: '', filter: '||api.example.com^' }],
  ])('saves %s as its site and path, or its filter', (pattern, where) => {
    const rule = fromFormRule(form(pattern));
    expect(rule).toMatchObject(where);
    expect(toFormRule(saved(form(pattern))).pattern).toBe(pattern);
  });

  it('sends the header the form always sent, for every kind of token', () => {
    expect(headerValue(saved(form('a.com')))).toBe('Bearer abc123');
    expect(headerValue(saved(form('a.com', { scheme: 'Raw' })))).toBe('abc123');
    expect(headerValue(saved(form('a.com', { scheme: 'Basic', token: 'dXNlcjpwYXNz' })))).toBe(
      'Basic dXNlcjpwYXNz',
    );
  });

  it('keeps a label only when there is one', () => {
    expect(fromFormRule(form('a.com', { label: 'Staging' })).label).toBe('Staging');
    expect('label' in fromFormRule(form('a.com', { label: '' }))).toBe(false);
  });

  it('matches what a typed site matched before, a path now ending at a path boundary', () => {
    expect(urlFilterOf(saved(form('a.com')))).toBe(toUrlFilter('a.com'));
    expect(urlFilterOf(saved(form('a.com/admin')))).toBe('||a.com/admin^');
  });
});
