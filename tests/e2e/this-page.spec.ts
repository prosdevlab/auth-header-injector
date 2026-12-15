import type { Page } from '@playwright/test';
import { type Extension, expect, rule, test } from './fixtures';

// "This page" reads Chrome's record of the active tab in the panel's window. Here the panel is a tab of
// its own, so each test opens it, then brings the site's tab to the front: a tab switch, as the panel
// sees it.

/** Opens the site, fetches from it, then the panel; brings the site back to the front. */
async function siteAndPanel(extension: Extension, origin: string) {
  const site = await extension.page(`${origin}/`);
  await site.evaluate(async () => (await fetch('/echo')).text());
  const panel = await extension.openPanel();
  await countMatchedCalls(panel);
  await site.bringToFront();
  return { site, panel };
}

/** Counts the GET_MATCHED messages the panel sends, in `window.matchedCalls`. */
async function countMatchedCalls(panel: Page) {
  await panel.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    const counted = window as unknown as { matchedCalls: number };
    counted.matchedCalls = 0;
    chrome.runtime.sendMessage = ((message: { type?: string }) => {
      if (message?.type === 'GET_MATCHED') counted.matchedCalls += 1;
      return send(message);
    }) as typeof chrome.runtime.sendMessage;
  });
}

const matchedCalls = (panel: Page) =>
  panel.evaluate(() => (window as unknown as { matchedCalls: number }).matchedCalls);

const thisPage = (panel: Page) => panel.getByRole('region', { name: 'This page' });

test('a tab switch asks for Refresh without calling Chrome; Refresh lists the rule Chrome applied', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add({ ...rule('site', host, 'site-token'), label: 'Local API' });
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer site-token');
  const { panel } = await siteAndPanel(extension, `http://${host}`);

  await expect(thisPage(panel)).toContainText('Refresh to check this tab.');
  await expect(thisPage(panel)).toContainText(host);
  expect(await matchedCalls(panel)).toBe(0);

  await thisPage(panel).getByRole('button', { name: 'Refresh' }).click();
  await expect(thisPage(panel)).toContainText('Local API');
  await expect(thisPage(panel)).toContainText('Added Authorization on this tab, last at');
  expect(await matchedCalls(panel)).toBe(1);
});

test('opening the panel on a tab asks Chrome once, and shows what it applied', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add({ ...rule('site', host, 'site-token'), label: 'Local API' });
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer site-token');
  const { panel } = await siteAndPanel(extension, `http://${host}`);

  // Opening the panel again, with the site in front: its first look asks Chrome.
  await panel.reload();
  await expect(thisPage(panel)).toContainText('Local API');
});

test('a tab no rule matched says so, and offers to add a rule for it', async ({
  extension,
  echoPort,
}) => {
  await extension.add(rule('elsewhere', 'elsewhere.example', 'tok'));
  const { panel } = await siteAndPanel(extension, `http://127.0.0.1:${echoPort}`);
  await thisPage(panel).getByRole('button', { name: 'Refresh' }).click();

  await expect(thisPage(panel)).toContainText('No header added on this tab yet.');
  await thisPage(panel).getByRole('button', { name: 'Add a rule' }).click();
  await expect(panel.getByRole('dialog', { name: 'Add rule' })).toBeVisible();
});

test("on Chrome's own pages it explains that no rule applies, without calling", async ({
  extension,
}) => {
  await extension.add(rule('elsewhere', 'elsewhere.example', 'tok'));
  const site = await extension.page('about:blank');
  const panel = await extension.openPanel();
  await countMatchedCalls(panel);
  await site.bringToFront();

  await expect(thisPage(panel)).toContainText("Chrome doesn't let extensions change requests");
  await expect(thisPage(panel).getByRole('button', { name: 'Refresh' })).toHaveCount(0);
  expect(await matchedCalls(panel)).toBe(0);
});

test('with Auth HI! off, This page is hidden', async ({ extension, echoPort }) => {
  await extension.add(rule('elsewhere', 'elsewhere.example', 'tok'));
  await extension.send({ type: 'SET_ENABLED', data: false });
  const { panel } = await siteAndPanel(extension, `http://127.0.0.1:${echoPort}`);
  await expect(panel.getByText('Off', { exact: true })).toBeVisible();
  await expect(thisPage(panel)).toHaveCount(0);
});

test('each entry names the header it added, and rules setting different headers get no win note', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add(
    { ...rule('partner', host, 'partner-token'), label: 'Partner API' },
    {
      ...rule('keys', host, 'key-token'),
      label: 'Partner keys',
      scheme: 'Raw',
      header: 'X-API-Key',
    },
  );
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer partner-token');
  const { panel } = await siteAndPanel(extension, `http://${host}`);

  await thisPage(panel).getByRole('button', { name: 'Refresh' }).click();
  await expect(thisPage(panel)).toContainText('Added Authorization on this tab, last at');
  await expect(thisPage(panel)).toContainText('Added X-API-Key on this tab, last at');
  await expect(thisPage(panel)).not.toContainText('wins where both match');
  await expect(thisPage(panel)).not.toContainText("For the site's other addresses.");
});
