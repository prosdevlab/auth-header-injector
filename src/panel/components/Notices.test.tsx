import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FirstRun } from './Notices';

const firstRun = (syncing: boolean) =>
  renderToStaticMarkup(<FirstRun syncing={syncing} onAddRule={() => {}} />);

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
});
