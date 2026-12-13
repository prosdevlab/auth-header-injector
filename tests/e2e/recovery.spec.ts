import type { Page } from '@playwright/test';
import type { Rule } from '../../src/shared/types';
import { expect, rule, test, v1Rule } from './fixtures';

// Recovering from a mistake, and the first launch: Undo, a copy confirmed, Duplicate, Chrome refusing a
// rule, the first run and what an update changed.

const actions = async (panel: Page, name: string) =>
  panel.getByRole('button', { name: `More actions for ${name}` }).click();

test('a delete stops the header at once; Undo brings the rule back exactly as it was', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add(
    { ...rule('first', `127.0.0.1:${echoPort}`, 'first-token'), label: 'First' },
    { ...rule('staging', host, 'staging-token'), label: 'Staging API' },
  );
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer staging-token');
  const before = ((await extension.read('local', ['rules_v2'])).rules_v2 as Rule[])[1];
  const panel = await extension.openPanel();

  await actions(panel, 'Staging API');
  await panel.getByRole('button', { name: 'Delete' }).click();
  const undo = panel.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeFocused();
  await expect(panel.getByText('Deleted', { exact: true })).toBeVisible();
  // The panel is still open: the token has stopped already.
  await extension.settle();
  expect(await extension.header(`http://${host}`)).toBeNull();

  await undo.click();
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer staging-token');
  const rules = (await extension.read('local', ['rules_v2'])).rules_v2 as Rule[];
  expect(rules.map((r) => r.id)).toEqual(['first', 'staging']);
  expect(rules[1]).toEqual(before);
  await panel.close();
});

test('a delete stays deleted once the panel closes', async ({ extension, echoPort }) => {
  const host = `localhost:${echoPort}`;
  await extension.add({ ...rule('staging', host, 'staging-token'), label: 'Staging API' });
  const panel = await extension.openPanel();
  await actions(panel, 'Staging API');
  await panel.getByRole('button', { name: 'Delete' }).click();
  await panel.close();

  const again = await extension.openPanel();
  await expect(again.getByRole('button', { name: 'Add your first rule' })).toBeVisible();
  await expect(again.getByText('Staging API')).toHaveCount(0);
  expect(await extension.header(`http://${host}`)).toBeNull();
});

test('Duplicate opens Add with the kind and token, for another site', async ({
  extension,
  echoPort,
}) => {
  const other = `127.0.0.1:${echoPort}`;
  await extension.add({
    ...rule('staging', 'staging.example', 'shared-token-9f2c'),
    label: 'Staging API',
  });
  const panel = await extension.openPanel();
  await actions(panel, 'Staging API');
  await panel.getByRole('button', { name: 'Duplicate for another site' }).click();

  const sheet = panel.getByRole('dialog', { name: 'Add rule' });
  await expect(sheet.getByLabel('Site that receives the token')).toHaveValue('');
  await expect(sheet.getByText('Ends in 9f2c')).toBeVisible();
  await sheet.getByLabel('Site that receives the token').fill(other);
  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect.poll(() => extension.header(`http://${other}`)).toBe('Bearer shared-token-9f2c');
});

test('Copy token says so, without showing the token', async ({ extension }) => {
  await extension.add({
    ...rule('staging', 'staging.example', 'secret-token-9f2c'),
    label: 'Staging API',
  });
  const panel = await extension.openPanel();
  await actions(panel, 'Staging API');
  await panel.getByRole('button', { name: 'Copy token' }).click();
  const status = panel.getByRole('status').filter({ hasText: /cop(y|ied)/ });
  await expect(status).toHaveText(/^(Token copied|Couldn't copy the token)$/);
  await expect(panel.getByText('secret-token-9f2c')).toHaveCount(0);
});

test('a rule Chrome refuses is named, with its reason, and turning it off brings headers back', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add({ ...rule('good', host, 'good-token'), label: 'Good API' });
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer good-token');
  // Stored before the worker checked, as in apply.spec: the rebuild at startup refuses it.
  const { rules_v2 } = await extension.read('local', ['rules_v2']);
  const bad = {
    ...rule('bad', `127.0.0.1:${echoPort}/café`, 'bad-token'),
    label: 'Partner sandbox',
    chromeId: 99,
    createdAt: 1,
    updatedAt: 1,
  };
  await extension.write('local', { rules_v2: [...(rules_v2 as unknown[]), bad] });
  await extension.restart();
  await expect.poll(() => extension.header(`http://${host}`)).toBeNull();

  const panel = await extension.openPanel();
  const alert = panel.getByRole('alert');
  await expect(alert).toContainText('Chrome couldn\'t use "Partner sandbox"');
  await expect(alert).toContainText(
    "Chrome's reason: its address has a character Chrome can't use.",
  );
  await expect(panel.getByText('No headers are being added: Chrome refused a rule')).toBeVisible();
  await expect(panel.getByText('Chrome refused this rule')).toBeVisible();

  await alert.getByRole('button', { name: 'Turn that rule off' }).click();
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer good-token');
  await expect(panel.getByRole('alert')).toHaveCount(0);
});

test('off keeps the rules listed, so a token can be fixed first', async ({ extension }) => {
  await extension.add({
    ...rule('staging', 'staging.example', 'tok-12345678'),
    label: 'Staging API',
  });
  await extension.send({ type: 'SET_ENABLED', data: false });
  const panel = await extension.openPanel();
  await expect(panel.getByText('Off: no headers are added. Your rules are kept.')).toBeVisible();
  await expect(panel.getByText('Staging API')).toBeVisible();
});

test('the first run says what Auth HI! does, and that an earlier version’s synced rules will arrive', async ({
  extension,
}) => {
  const panel = await extension.openPanel();
  await expect(
    panel.getByRole('heading', { name: 'Add your token to the requests you choose' }),
  ).toBeVisible();
  await expect(
    panel.getByText('Its rules will arrive from Chrome sync.', { exact: false }),
  ).toBeVisible();

  // Once rules have been copied on this computer, there's nothing left to arrive.
  await extension.write('local', { migrated_v2: true });
  await expect(
    panel.getByText('Its rules will arrive from Chrome sync.', { exact: false }),
  ).toHaveCount(0);
  await panel.getByRole('button', { name: 'Add your first rule' }).click();
  await expect(panel.getByRole('dialog', { name: 'Add rule' })).toBeVisible();
});

test.describe('updating from 0.1.3', () => {
  test.use({ startFrom: '0.1.3' });

  test('"What changed" shows once, names the rule kept as written, and goes for good', async ({
    extension,
  }) => {
    await extension.write('sync', {
      auth_rules: [
        { ...v1Rule('site', 'api.example.com', 'site-token'), label: 'Staging API' },
        { ...v1Rule('raw', '||sandbox.partner.dev', 'raw-token'), label: 'Partner sandbox' },
      ],
    });
    await extension.update();
    const panel = await extension.openPanel();
    const card = panel.getByRole('region', { name: 'What changed in this update' });
    await expect(card).toContainText('Your 2 rules came across, with their tokens.');
    await expect(card).toContainText(
      '1 rule is kept exactly as you wrote it: ||sandbox.partner.dev',
    );
    await expect(card).toContainText('the synced copy from the old version is left as it was');

    await card.getByRole('button', { name: 'Review that rule' }).click();
    await expect(panel.getByRole('dialog', { name: 'Edit Partner sandbox' })).toBeVisible();
    await panel.getByRole('button', { name: 'Cancel' }).click();

    await card.getByRole('button', { name: 'Got it' }).click();
    await expect(card).toHaveCount(0);
    const again = await extension.openPanel();
    await expect(again.getByText('Staging API')).toBeVisible();
    await expect(again.getByRole('region', { name: 'What changed in this update' })).toHaveCount(0);
  });
});
