import { READER, type Rule } from '../../src/shared/types';
import { expect, rule, test, v1Rule } from './fixtures';

// The side panel's frame: Chrome's side panel can be as narrow as 320px.
test('at 320px the panel has no horizontal scroll', async ({ extension }) => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  // A token that expires in a year, so its row says when, the longest line a row has.
  const later = Math.floor(Date.now() / 1000) + 365 * 24 * 3600;
  const jwt = `${part({ alg: 'HS256' })}.${part({ exp: later })}.c2lnbmF0dXJl`;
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
    { ...rule('jwt', 'staging.example.com', jwt), label: 'Staging with a JWT' },
    {
      ...rule('org', 'org.partner.dev', 'org-key-0a77'),
      scheme: 'Raw',
      header: 'X-Partner-Organization-Subscription-Key-For-Narrow-Panels',
    },
  );
  const panel = await extension.openPanel(320);
  await expect(panel.getByRole('heading', { name: 'All rules: 4' })).toBeVisible();
  await expect(panel.getByText(/^Expires /)).toBeVisible();
  await expect(panel.getByText(/^X-Partner-Organization-.*, ends in 0a77$/)).toBeVisible();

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

// After a rollback from a later release: its rule is listed, never used, and kept exactly as it was.
test("a later release's rule has no switch, offers only Copy token and Delete, and Undo keeps it exact", async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add(rule('mine', `${host}/mine`, 'mine-token-1234'));
  const { rules_v2: stored } = (await extension.read('local', ['rules_v2'])) as {
    rules_v2: Rule[];
  };
  const later = {
    id: 'later',
    chromeId: 500,
    label: 'Staging preview',
    site: host,
    scheme: 'Raw',
    token: 'later-token-7c1e',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    needs: READER + 1,
    header: 'X-API-Key',
  };
  await extension.write('local', { rules_v2: [...stored, later] });
  await extension.restart();

  const panel = await extension.openPanel();
  await expect(panel.getByText('Adding headers with 1 of 2 rules')).toBeVisible();
  await expect(panel.getByRole('switch', { name: 'Use Staging preview' })).toHaveCount(0);
  const more = panel.getByRole('button', { name: 'More actions for Staging preview' });
  await expect(more).toHaveAccessibleDescription(/Made by a newer Auth HI!, so it isn't used here/);

  await more.click();
  const row = panel.locator('li', { has: more });
  await expect(row.getByRole('button')).toHaveText(['', 'Copy token', 'Delete']);

  await row.getByRole('button', { name: 'Delete' }).click();
  await panel.getByRole('button', { name: 'Undo' }).click();
  await expect(more).toBeVisible();
  const after = (await extension.read('local', ['rules_v2'])) as { rules_v2: Rule[] };
  expect(after.rules_v2.find((r) => r.id === 'later')).toStrictEqual(later);
  await panel.close();
});

// A token with a line break, as 0.1.x could store it: that rule alone is left out, and the sheet fixes it.
test('a token with a line break is left out, the others still apply, and Remove the line break fixes it', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const other = `127.0.0.1:${echoPort}`;
  await extension.add(rule('mine', host, 'mine-token-1234'));
  await extension.write('sync', { auth_rules: [v1Rule('old', other, 'old-token-0c4e\n')] });

  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer mine-token-1234');
  await extension.settle();
  expect(await extension.header(`http://${other}`)).toBeNull();

  const panel = await extension.openPanel();
  const notice = panel.getByRole('region', {
    name: `"${other}" isn't sent: its token has a line break`,
  });
  await expect(notice).toContainText('The other rules still work.');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByText('Adding headers with 1 of 2 rules')).toBeVisible();
  await expect(panel.getByText("Its token has a line break, so it isn't sent.")).toBeVisible();

  await notice.getByRole('button', { name: 'Edit rule' }).click();
  const fix = panel.getByRole('button', { name: 'Remove the line break' });
  await expect(fix).toBeFocused();
  await expect(
    panel.getByText("This token ends with a line break, so Chrome can't send it."),
  ).toBeVisible();
  await fix.click();
  await expect(panel.getByRole('button', { name: 'Save', exact: true })).toBeFocused();
  await panel.keyboard.press('Enter');

  await expect.poll(() => extension.header(`http://${other}`)).toBe('Bearer old-token-0c4e');
  await expect(notice).toHaveCount(0);
  await expect(panel.getByText('Adding headers with 2 of 2 rules')).toBeVisible();
  await panel.close();
});

// Material 3's state layer: 8% over a control while it's hovered, 12% while it's pressed, on the label's
// words as on the control itself.
test('the checkbox, the round radios and the kind of token show hover and press', async ({
  extension,
}) => {
  const panel = await extension.openPanel();
  await panel.getByRole('button', { name: 'Add your first rule' }).click();
  const sheet = panel.getByRole('dialog');
  const layer = (text: string, drawn: string) =>
    sheet.getByText(text, { exact: true }).evaluate((words, selector) => {
      const label = words.closest('label') as HTMLElement;
      const box = label.querySelector(selector) as HTMLElement;
      return Number(getComputedStyle(box, '::before').opacity);
    }, drawn);

  for (const [text, drawn] of [
    ['Also when a page of it opens', 'span[aria-hidden="true"]'],
    ['This site and its subdomains', 'span[aria-hidden="true"]'],
    ['Basic', 'span'],
  ] as const) {
    expect(await layer(text, drawn), `${text} at rest`).toBe(0);
    await sheet.getByText(text, { exact: true }).hover();
    await expect.poll(() => layer(text, drawn), `${text} hovered`).toBeCloseTo(0.08);
    await panel.mouse.down();
    await expect.poll(() => layer(text, drawn), `${text} pressed`).toBeCloseTo(0.12);
    await panel.mouse.up();
    await panel.mouse.move(0, 0);
  }
  await panel.close();
});
