import type { Page } from '@playwright/test';
import { expect, rule, test } from './fixtures';

// The rule sheet: what someone types there reaches Chrome as they meant it. Chrome sends *.localhost to
// this computer, so "this site only" can be checked against a subdomain.

/** Opens the sheet to add a rule, and fills the site and token. */
async function addRule(panel: Page, site: string, token: string) {
  await panel
    .getByRole('button', { name: /^Add (your first )?rule$/ })
    .first()
    .click();
  await panel.getByLabel('Site that receives the token').fill(site);
  await panel.getByLabel('Token', { exact: true }).fill(token);
}

test('a rule made in the sheet sends its header to that site only', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const panel = await extension.openPanel();
  await addRule(panel, host, 'sheet-token');
  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect(panel.getByRole('dialog')).toBeHidden();

  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer sheet-token');
  await extension.settle();
  expect(await extension.header(`http://api.localhost:${echoPort}`)).toBeNull();
  expect(await extension.header(`http://127.0.0.1:${echoPort}`)).toBeNull();
  await panel.close();
});

test('a tie asks which rule wins; Save without an answer keeps the older rule winning', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add({ ...rule('old', host, 'old-token'), exact: true, label: 'Old API' });
  const panel = await extension.openPanel();

  await addRule(panel, host, 'new-token');
  const question = panel.getByRole('group', { name: 'Which rule wins' });
  await expect(question).toBeVisible();
  await expect(question.getByRole('radio', { checked: true })).toHaveCount(0);
  await panel.getByLabel('Try an address').fill(`http://${host}/echo`);
  const status = panel.getByRole('status');
  await expect(status).toContainText('This address would get the header from Old API instead');
  await expect(status).toContainText(`${host}, the older rule`);
  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect(panel.getByRole('dialog')).toBeHidden();
  await extension.settle();
  expect(await extension.header(`http://${host}`)).toBe('Bearer old-token');

  await addRule(panel, host, 'newest-token');
  // As a person does: the radio itself is hidden, drawn by its label.
  await panel.getByRole('group', { name: 'Which rule wins' }).getByText('This rule').click();
  await expect(panel.getByRole('radio', { name: 'This rule' })).toBeChecked();
  await panel.getByLabel('Try an address').fill(`http://${host}/echo`);
  await expect(panel.getByRole('status')).toHaveText('This address would get the header');
  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer newest-token');
  await panel.close();
});

test('a failed save keeps everything typed, and Save works once Auth HI! answers', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const panel = await extension.openPanel();
  await addRule(panel, host, 'kept-token');
  await panel.getByLabel('Name').fill('Kept');
  // As if the worker had stopped answering.
  await panel.evaluate(() => {
    const send = chrome.runtime.sendMessage;
    (window as unknown as { restore: () => void }).restore = () => {
      chrome.runtime.sendMessage = send;
    };
    chrome.runtime.sendMessage = (() => Promise.reject(new Error('gone'))) as never;
  });

  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect(panel.getByRole('alert')).toContainText("Couldn't save this rule");
  await expect(panel.getByLabel('Site that receives the token')).toHaveValue(host);
  await expect(panel.getByLabel('Token', { exact: true })).toHaveValue('kept-token');
  await expect(panel.getByLabel('Name')).toHaveValue('Kept');

  await panel.evaluate(() => (window as unknown as { restore: () => void }).restore());
  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer kept-token');
  await panel.close();
});

test('the sheet works from the keyboard, and Esc leaves it open', async ({ extension }) => {
  const panel = await extension.openPanel();
  await panel
    .getByRole('button', { name: /^Add (your first )?rule$/ })
    .first()
    .click();
  await expect(panel.getByLabel('Site that receives the token')).toBeFocused();

  await panel.keyboard.press('Tab');
  await expect(panel.getByRole('radio', { name: 'This site only' })).toBeFocused();
  await panel.keyboard.press('ArrowDown');
  await expect(panel.getByRole('radio', { name: /This site and its subdomains/ })).toBeChecked();

  const kind = panel.getByRole('group', { name: 'Kind of token' });
  await kind.getByRole('radio', { name: 'Bearer' }).focus();
  await panel.keyboard.press('ArrowRight');
  await expect(kind.getByRole('radio', { name: 'Basic' })).toBeChecked();
  await expect(panel.getByLabel('Username')).toBeVisible();

  await panel.keyboard.press('Escape');
  await expect(panel.getByRole('dialog')).toBeVisible();
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel.getByRole('dialog')).toBeHidden();
  await panel.close();
});

test('Edit turns a rule off, replaces its token and deletes it', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const origin = `http://${host}`;
  await extension.add({ ...rule('r', host, 'first-token-1234'), label: 'Staging API' });
  await expect.poll(() => extension.header(origin)).toBe('Bearer first-token-1234');
  const panel = await extension.openPanel();
  const edit = async () => {
    await panel.getByRole('button', { name: /More actions/ }).click();
    await panel.getByRole('button', { name: 'Edit' }).click();
  };

  await edit();
  await expect(panel.getByRole('dialog', { name: 'Edit Staging API' })).toBeVisible();
  await expect(panel.getByRole('dialog').getByText('Ends in 1234')).toBeVisible();
  await panel.getByRole('switch', { name: 'Use this rule' }).click();
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await extension.settle();
  expect(await extension.header(origin)).toBeNull();

  await edit();
  await panel.getByRole('switch', { name: 'Use this rule' }).click();
  await panel.getByRole('button', { name: 'Replace' }).click();
  await expect(panel.getByLabel('Token', { exact: true })).toBeFocused();
  await panel.getByLabel('Token', { exact: true }).fill('second-token-5678');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => extension.header(origin)).toBe('Bearer second-token-5678');

  await edit();
  // Records whether the first-run screen shows at any moment, however briefly.
  await panel.evaluate(() => {
    const seen = window as unknown as { sawFirstRun: boolean };
    seen.sawFirstRun = false;
    new MutationObserver(() => {
      if (document.body.textContent?.includes('Add your token to the requests you choose')) {
        seen.sawFirstRun = true;
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await panel.getByRole('button', { name: 'Delete rule' }).click();
  // The rule stays listed as deleted, with Undo, until the panel closes.
  await expect(panel.getByRole('dialog')).toBeHidden();
  await expect(panel.getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'All rules: 0' })).toBeVisible();
  expect(
    await panel.evaluate(() => (window as unknown as { sawFirstRun: boolean }).sawFirstRun),
  ).toBe(false);
  await extension.settle();
  expect(await extension.header(origin)).toBeNull();
  await panel.close();
});
