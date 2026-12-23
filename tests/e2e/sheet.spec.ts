import type { Page } from '@playwright/test';
import { clearReceived, expect, requestsReceived, rule, test } from './fixtures';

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
  const status = panel.getByRole('status').filter({ hasText: 'This address' });
  await expect(status).toContainText('This address would get Authorization from Old API instead');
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
  await expect(panel.getByRole('status').filter({ hasText: 'This address' })).toHaveText(
    'This address would get Authorization from this rule',
  );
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

test('a Custom rule sends the header it names beside another rule, and the panel names it', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add({
    ...rule('partner', host, 'partner-token'),
    exact: true,
    label: 'Partner API',
  });
  const panel = await extension.openPanel();
  await addRule(panel, host, 'key-token-7c1e');
  await panel.getByRole('group', { name: 'Kind of token' }).getByText('Custom').click();

  const header = panel.getByLabel('Header', { exact: true });
  await expect(header).toHaveValue('Authorization');
  await panel.getByRole('button', { name: 'X-API-Key' }).click();
  await expect(header).toHaveValue('X-API-Key');
  await expect(header).toBeFocused();
  await expect(panel.getByRole('button', { name: 'X-API-Key' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Authorization' })).toBeVisible();
  await panel.getByLabel('Name').fill('Partner keys');

  // Different headers don't compete: no tie question, and Try an address lists both.
  await expect(panel.getByRole('group', { name: 'Which rule wins' })).toHaveCount(0);
  await panel.getByLabel('Try an address').fill(`http://${host}/echo`);
  const status = panel.getByRole('status').filter({ hasText: 'This address' });
  await expect(status).toContainText('This address would get X-API-Key from this rule');
  await expect(status).toContainText('Partner API sends Authorization to this address too.');

  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect(panel.getByRole('dialog')).toBeHidden();
  await expect
    .poll(async () => (await extension.headers(`http://${host}`, ['/echo']))[0])
    .toMatchObject({ 'x-api-key': 'key-token-7c1e', authorization: 'Bearer partner-token' });
  await expect(panel.getByText('X-API-Key, ends in 7c1e')).toBeVisible();
  await panel.close();
});

test('page loads, turned on in the sheet, send the header when a page opens, and the row says so', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const site = `http://${host}`;
  const other = `http://127.0.0.1:${echoPort}`;
  const authOn = (path: string) =>
    requestsReceived()
      .filter((r) => r.path === path)
      .map((r) => r.authorization);
  const panel = await extension.openPanel();
  await addRule(panel, host, 'page-token');

  // Named by its label alone: the hint is its description, read once.
  const pageLoads = panel.getByRole('checkbox', {
    name: 'Also when a page of it opens',
    exact: true,
  });
  // A person clicks the label: the drawn box covers the hidden input, as with the radios.
  const togglePageLoads = () =>
    panel.getByRole('dialog').getByText('Also when a page of it opens', { exact: true }).click();
  await expect(pageLoads).toHaveAccessibleDescription(
    'For sites that ask for the header before showing anything, like a protected preview.',
  );
  await expect(pageLoads).not.toBeChecked();
  await expect(panel.getByText('Not when you open the page itself.')).toBeVisible();
  await togglePageLoads();
  await expect(
    panel.getByText('and when a page of it opens, from anywhere', { exact: false }),
  ).toBeVisible();
  await expect(panel.getByText('Not when you open the page itself.')).toHaveCount(0);

  // Advanced shows it too, still on: Chrome applies page loads to a filter as to a site.
  await panel.getByRole('button', { name: 'Advanced: write the address filter yourself' }).click();
  await expect(pageLoads).toBeChecked();
  await expect(panel.getByText('and when a page it matches opens', { exact: false })).toBeVisible();
  await panel.getByRole('button', { name: 'Advanced: write the address filter yourself' }).click();

  await panel.getByRole('button', { name: 'Save rule' }).click();
  await expect(panel.getByRole('dialog')).toBeHidden();
  await expect(panel.getByText('Also when a page of it opens')).toBeVisible();
  await expect.poll(() => extension.header(site)).toBe('Bearer page-token');

  // By typed address, and by a link from another site.
  clearReceived();
  const page = await extension.page(`${site}/page/typed`);
  expect(authOn('/page/typed')).toEqual(['Bearer page-token']);
  await page.goto(`${other}/link?href=${site}/page/linked`);
  await page.click('#go');
  await page.waitForURL('**/page/linked');
  expect(authOn('/page/linked')).toEqual(['Bearer page-token']);

  // A copy starts without page loads, like every new rule.
  await panel.getByRole('button', { name: `More actions for ${host}` }).click();
  await panel.getByRole('button', { name: 'Duplicate for another site' }).click();
  await expect(pageLoads).not.toBeChecked();
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(panel.getByRole('dialog')).toBeHidden();

  // Turned off, the page itself gets nothing, while requests still do.
  await panel.getByRole('button', { name: `More actions for ${host}` }).click();
  await panel.getByRole('button', { name: 'Edit' }).click();
  await expect(pageLoads).toBeChecked();
  await togglePageLoads();
  await panel.getByRole('button', { name: 'Save' }).first().click();
  await expect(panel.getByRole('dialog')).toBeHidden();
  await expect(panel.getByText('Also when a page of it opens')).toHaveCount(0);
  await extension.settle();
  clearReceived();
  await page.goto(`${site}/page/off`);
  expect(authOn('/page/off')).toEqual([null]);
  expect(await extension.header(site)).toBe('Bearer page-token');
  await panel.close();
});

test("a header name Auth HI! won't send is refused on Save, at the field, with the reason", async ({
  extension,
  echoPort,
}) => {
  const panel = await extension.openPanel();
  await addRule(panel, `localhost:${echoPort}`, 'key-token');
  await panel.getByRole('group', { name: 'Kind of token' }).getByText('Custom').click();
  const header = panel.getByLabel('Header', { exact: true });
  const save = panel.getByRole('button', { name: 'Save rule' });

  for (const [name, reason] of [
    ['', 'Enter a header name, like X-API-Key.'],
    ['Cookie', "Setting Cookie would replace the site's cookies and sign you out."],
    [
      'Connection',
      'Connection is about the connection, not the request: setting it can break every request to the site.',
    ],
  ]) {
    await header.fill(name ?? '');
    await save.click();
    await expect(header).toBeFocused();
    await expect(header).toHaveAccessibleDescription(reason ?? '');
  }
  await expect(panel.getByRole('dialog')).toBeVisible();
  await panel.close();
});

// An expired token is worked out from the token, in the panel: the rule still sends its header, its row
// says "Expired", and its sheet says when, until the token is replaced.
test('an expired token says so on its row and in its sheet, and still sends its header', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const origin = `http://${host}`;
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const jwt = (exp: number) => `${part({ alg: 'HS256' })}.${part({ exp })}.c2lnbmF0dXJl`;
  const old = jwt(1_600_000_000); // September 2020
  await extension.add({ ...rule('r', host, old), label: 'Staging API' });
  await expect.poll(() => extension.header(origin)).toBe(`Bearer ${old}`);

  const panel = await extension.openPanel();
  await expect(panel.getByText('Expired', { exact: true })).toBeVisible();
  await expect(panel.getByText('Adding headers with 1 of 1 rule')).toBeVisible();

  await panel.getByRole('button', { name: 'More actions for Staging API' }).click();
  await panel.getByRole('button', { name: 'Edit' }).click();
  const sheet = panel.getByRole('dialog', { name: 'Edit Staging API' });
  await expect(sheet.getByText(/^This token expired on .*2020/)).toBeVisible();
  await expect(
    sheet.getByText('The site will likely refuse it. Replace it with a new one.'),
  ).toBeVisible();

  await sheet.getByRole('button', { name: 'Replace' }).click();
  await expect(sheet.getByText(/^This token expired on/)).toHaveCount(0);
  const fresh = jwt(4_102_444_800); // 2100
  await sheet.getByRole('textbox', { name: 'Token', exact: true }).fill(fresh);
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => extension.header(origin)).toBe(`Bearer ${fresh}`);
  await expect(panel.getByText('Expired', { exact: true })).toHaveCount(0);
  await panel.close();
});

// A token still to expire says when, on its row and under it in its sheet, with its date: true however
// long the panel stays open. Once that time has passed, the next draw says "Expired".
test('a token still to expire says when on its row and in its sheet, then "Expired" once past', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  // Mid-June 2030, so the year is the same in every time zone; the panel's clock stays fixed either side of exp.
  const exp = Date.UTC(2030, 5, 15, 12) / 1000;
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const soon = `${part({ alg: 'HS256' })}.${part({ exp })}.c2lnbmF0dXJl`;
  await extension.add({ ...rule('r', host, soon), label: 'Staging API' });

  const panel = await extension.openPanel();
  await panel.clock.setFixedTime(exp * 1000 - 60_000);
  await panel.reload();
  const year = '2030';
  await expect(panel.getByText(/^Expires /)).toContainText(year);
  await expect(panel.getByText('Expired', { exact: true })).toHaveCount(0);

  await panel.getByRole('button', { name: 'More actions for Staging API' }).click();
  await panel.getByRole('button', { name: 'Edit' }).click();
  const sheet = panel.getByRole('dialog', { name: 'Edit Staging API' });
  await expect(sheet.getByText(/^Expires /)).toContainText(year);
  await expect(sheet.getByText(/^This token expired on/)).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Cancel' }).click();

  // Past exp: the next draw, here the sheet opening again, says so.
  await panel.clock.setFixedTime(exp * 1000 + 60_000);
  await panel.getByRole('button', { name: 'More actions for Staging API' }).click();
  await panel.getByRole('button', { name: 'Edit' }).click();
  await expect(sheet.getByText(/^This token expired on/)).toBeVisible();
  await expect(sheet.getByText(/^Expires /)).toHaveCount(0);
  await expect(panel.getByText('Expired', { exact: true })).toBeVisible();
  await panel.close();
});
