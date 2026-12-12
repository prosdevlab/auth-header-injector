import { expect, rule, test } from './fixtures';

// The side panel's frame: Chrome's side panel can be as narrow as 320px.
test('at 320px the panel has no horizontal scroll', async ({ extension }) => {
  await extension.add(
    {
      ...rule(
        'long',
        'very-long-subdomain-name.staging.internal.example.com/api/v2/users',
        'tok-1234-5678',
      ),
      label: 'A rule with a rather long name for a narrow panel',
    },
    rule('short', 'api.github.com', 'ghp_abcdefghijklmnop9f2c'),
  );
  const panel = await extension.openPanel(320);
  await expect(panel.getByRole('heading', { name: 'All rules: 2' })).toBeVisible();

  const overflow = await panel.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await panel.close();
});

test('the switch is reached by keyboard, shows a focus ring, and turns Auth HI! off and on', async ({
  extension,
}) => {
  await extension.add(rule('a', 'api.github.com', 'ghp_abcdefghijklmnop9f2c'));
  const panel = await extension.openPanel();
  const toggle = panel.getByRole('switch', { name: 'Auth HI!' });
  await expect(panel.getByText('Adding headers with 1 of 1 rule')).toBeVisible();

  // The header's switch is the first thing Tab reaches.
  await panel.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  const ring = await toggle.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  expect(ring).toEqual({ style: 'solid', width: '3px' });

  await panel.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(panel.getByText('No headers are being added')).toBeVisible();
  expect(await extension.send({ type: 'GET_ENABLED' })).toMatchObject({ data: false });

  await panel.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByText('Adding headers with 1 of 1 rule')).toBeVisible();
  await panel.close();
});

// The panel follows storage, not only its own replies, so two windows' panels never disagree.
test('a change in one panel shows in another at once', async ({ extension, echoPort }) => {
  const host = `localhost:${echoPort}`;
  await extension.add(rule('site', host, 'site-token'));
  const [one, two] = [await extension.openPanel(), await extension.openPanel()];
  const switchIn = (panel: typeof one) => panel.getByRole('switch', { name: `Use ${host}` });
  await expect(switchIn(two)).toBeChecked();

  await switchIn(one).click();
  await expect(switchIn(two)).not.toBeChecked();

  await extension.add(rule('other', `127.0.0.1:${echoPort}`, 'other-token'));
  await expect(two.getByRole('heading', { name: 'All rules: 2' })).toBeVisible();
  await Promise.all([one.close(), two.close()]);
});
