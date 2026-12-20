import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Rule } from '@/shared/types';
import { ChromeRefused, FirstRun, LineBreaks } from './Notices';

const firstRun = (syncing: boolean) =>
  renderToStaticMarkup(<FirstRun syncing={syncing} onAddRule={() => {}} onImport={() => {}} />);

describe('FirstRun', () => {
  // Every new install sees this line until rules arrive from 0.1.x, so it must not promise that v2's own
  // rules sync: they stay on each computer.
  it('says only an earlier version’s rules arrive from Chrome sync', () => {
    const html = firstRun(true);
    expect(html).toContain('Used an earlier version on another computer?');
    expect(html).toContain('Its rules will arrive from Chrome sync.');
    expect(html).toContain('Rules made in this version stay on this computer.');
    expect(html).not.toContain('Your rules will arrive');
  });

  it('says nothing about sync once the earlier version’s rules are copied', () => {
    expect(firstRun(false)).not.toContain('Chrome sync');
  });

  // A rule can name its header and can add it when a page opens, so the first run promises neither away.
  it('names no single header, and says a rule can also add it when a page opens', () => {
    const html = firstRun(false);
    expect(html).toContain('sends a token only in its header');
    expect(html).toContain('A rule can also add it when a page opens.');
    expect(html).not.toContain('Authorization');
    expect(html).not.toContain('not when you open a page');
  });
});

const rule = (id: string, label: string): Rule => ({
  id,
  chromeId: 1,
  label,
  site: `${id}.example.com`,
  scheme: 'Bearer',
  token: 'token-abcd9f2c',
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
});
const noop = () => {};
const lineBreaks = (skipped: Rule[]) =>
  renderToStaticMarkup(
    <LineBreaks skipped={skipped} onTurnOff={noop} onEdit={noop} onShow={noop} />,
  );

describe('LineBreaks', () => {
  it('is a section with a heading, not an alert: it is there when the panel opens', () => {
    const html = lineBreaks([rule('a', 'Partner sandbox')]);
    expect(html).toMatch(/^<div[^>]*><section aria-labelledby="([^"]+)"[^>]*>.*<h2 id="\1"/);
    expect(html).not.toContain('role="alert"');
  });

  it('names one rule, says the others still work, and offers Turn off and Edit rule', () => {
    const html = lineBreaks([rule('a', 'Partner sandbox')]);
    expect(html).toContain(
      '&quot;Partner sandbox&quot; isn&#x27;t sent: its token has a line break',
    );
    expect(html).toContain('The other rules still work. Fix the token to use it again.');
    expect(html).toContain('>Turn off<');
    expect(html).toContain('>Edit rule<');
    expect(html).not.toContain('stopped adding every header');
  });

  it('counts and names several, with Show them', () => {
    const html = lineBreaks([rule('a', 'Partner sandbox'), rule('b', 'Old staging')]);
    expect(html).toContain('2 rules aren&#x27;t sent: their tokens have line breaks');
    expect(html).toContain('&quot;Partner sandbox&quot; and &quot;Old staging&quot;');
    expect(html).toContain('>Show them<');
    expect(html).not.toContain('>Edit rule<');
  });
});

describe('ChromeRefused', () => {
  it('is still an alert saying every header stopped', () => {
    const html = renderToStaticMarkup(
      <ChromeRefused
        refusal={{ reason: 'its address is too long' }}
        onTurnOff={noop}
        onEdit={noop}
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('stopped adding every header');
  });
});
