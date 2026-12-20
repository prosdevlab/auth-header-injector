import type { Page } from '@playwright/test';
import { toFile } from '../../src/background/file';
import type { Rule } from '../../src/shared/types';
import { expect, rule, test } from './fixtures';

// Export and import in the panel: the file holds no secret, imported rules send nothing until someone adds
// a token, and Undo keeps a rule that has one. Focus goes where the next step is.

/** Picks `text` as a file in the dialog the button opens. */
async function importText(panel: Page, button: string, text: string) {
  const chooser = panel.waitForEvent('filechooser');
  await panel.getByRole('button', { name: button }).click();
  await (await chooser).setFiles({
    name: 'rules.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
}

/** A rules file, as another computer's Auth HI! would export it. */
const fileOf = (rules: Partial<Rule>[]) =>
  toFile(
    rules.map((r, i) => ({
      id: `f${i}`,
      chromeId: i + 1,
      site: '',
      scheme: 'Bearer' as const,
      token: 'never-in-the-file',
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
      ...r,
    })),
  ).text;

const stored = async (extension: {
  read: (a: 'local', k: string[]) => Promise<Record<string, unknown>>;
}) => ((await extension.read('local', ['rules_v2'])).rules_v2 ?? []) as Rule[];

test('Export saves a file with every rule and no token or username', async ({ extension }) => {
  await extension.add(
    { ...rule('a', 'api.example.com', 'ghp_SECRETabcdefgh9f2c'), label: 'Staging API' },
    {
      ...rule('b', 'billing.example.com', 'basic-password'),
      scheme: 'Basic',
      username: 'dev-user',
    },
    { ...rule('c', 'keys.example.com', 'key-0a77-secret'), scheme: 'Raw', header: 'X-API-Key' },
  );
  const panel = await extension.openPanel();
  const more = panel.getByRole('button', { name: 'More', exact: true });
  await more.click();
  await panel.getByRole('button', { name: 'Export rules' }).click();
  await expect(panel.getByText('Before you save')).toBeFocused();

  const download = panel.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save 3 rules' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/^auth-hi-rules-\d{4}-\d{2}-\d{2}\.json$/);
  const text = await (await saved.createReadStream())
    .toArray()
    .then((parts) => Buffer.concat(parts).toString());
  for (const secret of ['ghp_SECRET', 'basic-password', 'dev-user', 'key-0a77']) {
    expect(text).not.toContain(secret);
  }
  expect(JSON.parse(text)).toMatchObject({
    format: 'auth-hi-rules',
    version: 1,
    rules: [
      { site: 'api.example.com', label: 'Staging API' },
      { site: 'billing.example.com', scheme: 'Basic' },
      { site: 'keys.example.com', scheme: 'Raw', header: 'X-API-Key' },
    ],
  });

  // The card closes; the Snackbar can't know the file was kept, so it says "made".
  await expect(panel.getByText('Before you save')).toBeHidden();
  await expect(
    panel.getByRole('status').getByText(`Rules file made: ${saved.suggestedFilename()}`),
  ).toBeVisible();
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await panel.close();
});

test('an imported rule sends nothing until Add token gives it one, then it does', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const panel = await extension.openPanel();
  await importText(
    panel,
    'Import rules file',
    fileOf([{ site: host, exact: true, label: 'Echo' }, { site: 'other.example.com' }]),
  );

  // Every rule arrives off, without a token, and the summary takes focus.
  await expect(panel.getByText('2 rules added, turned off')).toBeFocused();
  const rules = await stored(extension);
  expect(rules).toHaveLength(2);
  expect(rules.every((r) => !r.enabled && r.token === '')).toBe(true);
  await extension.settle();
  expect(await extension.header(`http://${host}`)).toBeNull();

  // Add token stands in the switch's place; the sheet starts at the token, says why, and turns it on.
  const addToken = panel.getByRole('button', { name: 'Add token to Echo' });
  await expect(panel.getByRole('switch', { name: 'Use Echo' })).toHaveCount(0);
  await addToken.click();
  const sheet = panel.getByRole('dialog');
  await expect(
    sheet.getByText('Add your token to use this rule. It came from a file, so it had none.'),
  ).toBeVisible();
  await expect(sheet.getByLabel('Token', { exact: true })).toBeFocused();
  await sheet.getByLabel('Token', { exact: true }).fill('imported-token');
  await sheet.getByRole('button', { name: 'Save and turn on' }).click();
  await expect(sheet).toBeHidden();

  const toggle = panel.getByRole('switch', { name: 'Use Echo' });
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer imported-token');
  await panel.close();
});

test('Undo after one token is added removes only the rules still without one', async ({
  extension,
}) => {
  const panel = await extension.openPanel();
  await importText(
    panel,
    'Import rules file',
    fileOf([
      { site: 'a.example.com', label: 'Kept' },
      { site: 'b.example.com' },
      { site: 'c.example.com' },
    ]),
  );
  await expect(panel.getByText('3 rules added, turned off')).toBeFocused();

  await panel.getByRole('button', { name: 'Add token to Kept' }).click();
  await panel.getByRole('dialog').getByLabel('Token', { exact: true }).fill('kept-token');
  await panel.getByRole('button', { name: 'Save and turn on' }).click();
  await expect(
    panel.getByText('Undo now removes the 2 still without tokens. Kept keeps its token.'),
  ).toBeVisible();

  await panel.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(panel.getByText('Import undone: 2 rules removed')).toBeFocused();
  await expect(panel.getByText('Kept kept its token, so it stays.')).toBeVisible();
  expect((await stored(extension)).map((r) => r.label ?? r.site)).toEqual(['Kept']);

  // Got it goes back to More.
  await panel.getByRole('button', { name: 'Got it' }).click();
  await expect(panel.getByRole('button', { name: 'More', exact: true })).toBeFocused();
  await panel.close();
});

test('a file already here adds nothing and says so; a file that is not ours is refused', async ({
  extension,
}) => {
  await extension.add(rule('a', 'api.example.com', 'ghp_abcdefghijklmnop9f2c'));
  const panel = await extension.openPanel();
  await panel.getByRole('button', { name: 'More', exact: true }).click();

  await importText(panel, 'Import rules', fileOf([{ site: 'api.example.com' }]));
  await expect(panel.getByText('The rule in the file is already here')).toBeFocused();
  expect(await stored(extension)).toHaveLength(1);
  await panel.getByRole('button', { name: 'Got it' }).click();

  await panel.getByRole('button', { name: 'More', exact: true }).click();
  await importText(panel, 'Import rules', '{"format": "something-else"}');
  const alert = panel.getByRole('alert');
  await expect(alert).toContainText("This isn't an Auth HI! rules file.");
  await expect(alert).toContainText('Choose a file Auth HI! exported.');
  // Focus stays where the file was chosen.
  await expect(panel.getByRole('button', { name: 'Import rules' })).toBeFocused();
  await importText(panel, 'Choose another file', '[]');
  await expect(panel.getByRole('alert')).toContainText("This isn't an Auth HI! rules file.");
  // The card was replaced: focus is back on its own Choose another file, to try again.
  await expect(panel.getByRole('button', { name: 'Choose another file' })).toBeFocused();
  expect(await stored(extension)).toHaveLength(1);
  await panel.close();
});

test('a second import takes focus to its own summary', async ({ extension }) => {
  const panel = await extension.openPanel();
  await importText(panel, 'Import rules file', fileOf([{ site: 'a.example.com' }]));
  await expect(panel.getByText('1 rule added, turned off')).toBeFocused();

  await panel.getByRole('button', { name: 'More', exact: true }).click();
  await importText(
    panel,
    'Import rules',
    fileOf([{ site: 'b.example.com' }, { site: 'c.example.com' }]),
  );
  await expect(panel.getByText('2 rules added, turned off')).toBeFocused();
  await panel.close();
});

test('Tab goes from Add rule to More and on to what it shows; a cancelled dialog keeps focus', async ({
  extension,
}) => {
  await extension.add(rule('a', 'api.example.com', 'ghp_abcdefghijklmnop9f2c'));
  const panel = await extension.openPanel();
  await panel.getByRole('button', { name: 'Add rule' }).focus();
  await panel.keyboard.press('Tab');
  const more = panel.getByRole('button', { name: 'More', exact: true });
  await expect(more).toBeFocused();
  await expect(panel.getByText('up to 1 MB and 300 rules in all')).toBeHidden();
  await panel.keyboard.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(
    panel.getByText('Import takes an Auth HI! rules file, up to 1 MB and 300 rules in all.'),
  ).toBeVisible();
  await panel.keyboard.press('Tab');
  const importButton = panel.getByRole('button', { name: 'Import rules' });
  await expect(importButton).toBeFocused();
  await panel.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Export rules' })).toBeFocused();

  // The dialog opens and nothing is chosen: focus is back on the button, and nothing shows.
  const chooser = panel.waitForEvent('filechooser');
  await importButton.focus();
  await panel.keyboard.press('Enter');
  await chooser;
  await expect(importButton).toBeFocused();
  await expect(panel.getByRole('alert')).toHaveCount(0);

  // More again closes what it shows; focus stays on More.
  await more.click();
  await expect(more).toBeFocused();
  await expect(importButton).toBeHidden();
  await panel.close();
});
