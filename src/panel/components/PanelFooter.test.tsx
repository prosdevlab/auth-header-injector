import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HOW_RULES_MATCH_URL } from '../links';
import { PanelFooter } from './PanelFooter';

describe('PanelFooter', () => {
  const html = renderToStaticMarkup(<PanelFooter />);

  it('says when headers go and where tokens stay', () => {
    expect(html).toContain(
      'Headers go on requests a page makes, and when a page opens only if its rule says so.',
    );
    expect(html).toContain('Tokens stay on this computer.');
  });

  it('links to how rules match, in a new tab, without a referrer', () => {
    expect(HOW_RULES_MATCH_URL).toMatch(/^https:\/\//);
    expect(html).toContain(`href="${HOW_RULES_MATCH_URL}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer"');
    expect(html).toContain('How rules match');
  });
});
