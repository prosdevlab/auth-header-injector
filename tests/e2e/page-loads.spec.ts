import { clearReceived, expect, type Received, requestsReceived, rule, test } from './fixtures';

// A rule with page loads also applies when a page opens: a GET of the page itself, and frames whose page is
// on the same site. Each test opens pages and reads what the echo server received. `localhost` is the
// rule's site; `127.0.0.1` is another site.

/** The Authorization each request to `path` carried, oldest first. */
const authOn = (path: string) =>
  requestsReceived()
    .filter((r) => r.path === path)
    .map((r) => r.authorization);

/** Each request except the favicon: its host name, path and Authorization. */
const hops = (all: Received[]) =>
  all
    .filter((r) => r.path !== '/favicon.ico')
    .map((r) => [r.host.split(':')[0], r.path, r.authorization]);

test.beforeEach(() => clearReceived());

test.describe('a rule with page loads', () => {
  const TOKEN = 'Bearer page-token';
  let site = '';
  let other = '';

  test.beforeEach(async ({ extension, echoPort }) => {
    site = `http://localhost:${echoPort}`;
    other = `http://127.0.0.1:${echoPort}`;
    await extension.add({
      ...rule('paged', `localhost:${echoPort}`, 'page-token'),
      pageLoads: true,
    });
    await expect.poll(() => extension.header(site)).toBe(TOKEN);
    clearReceived();
  });

  test('sends the header when the page opens by address, by link or by a GET form, from any site', async ({
    extension,
  }) => {
    const page = await extension.page(`${site}/page/typed`);
    expect(authOn('/page/typed')).toEqual([TOKEN]);

    // Like a cookie that allows top-level GETs: another site's link carries it.
    await page.goto(`${other}/link?href=${site}/page/linked`);
    await page.click('#go');
    await page.waitForURL('**/page/linked');
    expect(authOn('/page/linked')).toEqual([TOKEN]);

    await page.goto(`${other}/form?method=get&action=${site}/page/got`);
    await page.click('#go');
    await page.waitForURL('**/page/got**');
    expect(authOn('/page/got')).toEqual([TOKEN]);
  });

  test("doesn't send it when a form posts the page, from the same site or another", async ({
    extension,
  }) => {
    const page = await extension.page(`${site}/form?action=/page/posted`);
    await page.click('#go');
    await page.waitForURL('**/page/posted');

    await page.goto(`${other}/form?action=${site}/page/posted-across`);
    await page.click('#go');
    await page.waitForURL('**/page/posted-across');

    expect(authOn('/page/posted')).toEqual([null]);
    expect(authOn('/page/posted-across')).toEqual([null]);
  });

  test("doesn't send it when a page on its site posts a form into a frame", async ({
    extension,
  }) => {
    const page = await extension.page(`${site}/form?action=/page/posted-in-frame&target=inner`);
    await page.click('#go');
    await expect.poll(() => authOn('/page/posted-in-frame')).toEqual([null]);
  });

  test('sends it to a frame in a page on the same site, not in a page on another site', async ({
    extension,
  }) => {
    const page = await extension.page(`${site}/frame?src=/page/framed-here`);
    await expect.poll(() => authOn('/page/framed-here')).toEqual([TOKEN]);

    await page.goto(`${other}/frame?src=${site}/page/framed-across`);
    await expect.poll(() => authOn('/page/framed-across')).toEqual([null]);
  });

  test('sends it at each hop of a redirect on its site, and not at a hop elsewhere', async ({
    extension,
  }) => {
    const landed = encodeURIComponent(`${site}/page/landed`);
    const via = encodeURIComponent(`${site}/redirect?to=${landed}`);
    await extension.page(`${other}/redirect?to=${via}`);

    expect(hops(requestsReceived())).toEqual([
      ['127.0.0.1', '/redirect', null],
      ['localhost', '/redirect', TOKEN],
      ['localhost', '/page/landed', TOKEN],
    ]);
  });

  // Chrome documents none of these three; they record what it does, so a change shows up here first.
  test('a prefetch and a prerender carry it; going back to a cached page asks for nothing', async ({
    extension,
  }) => {
    const page = await extension.page(
      `${site}/speculate?prefetch=/page/prefetched&prerender=/page/prerendered`,
    );
    await expect.poll(() => authOn('/page/prerendered'), { timeout: 10_000 }).toEqual([TOKEN]);
    await expect.poll(() => authOn('/page/prefetched'), { timeout: 10_000 }).toEqual([TOKEN]);

    await page.goto(`${site}/page/one`);
    await page.goto(`${site}/page/two`);
    await page.goBack();
    await expect(page).toHaveURL(/\/page\/one$/);
    expect(authOn('/page/one')).toEqual([TOKEN]);
  });
});

test.describe("a site's service worker answering a page with fetch()", () => {
  // Chrome's docs say rules don't change what a service worker answers; the worker's own fetch to the
  // network is a request like any other, so the rule's request half covers it, page loads or not.
  for (const pageLoads of [true, false]) {
    test(`still sends the header to the network, page loads ${pageLoads ? 'on' : 'off'}`, async ({
      extension,
      echoPort,
    }) => {
      const site = `http://localhost:${echoPort}`;
      await extension.add({
        ...rule('r', `localhost:${echoPort}`, 'sw-token'),
        ...(pageLoads ? { pageLoads: true as const } : {}),
      });
      await expect.poll(() => extension.header(site)).toBe('Bearer sw-token');
      const page = await extension.page(`${site}/sw/register`);
      await page.waitForFunction(() => document.title === 'ready');

      clearReceived();
      await page.goto(`${site}/sw/page`);
      expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
      expect(authOn('/sw/page')).toEqual(['Bearer sw-token']);
    });
  }
});

test('a rule without page loads sends nothing when a page opens or a frame loads', async ({
  extension,
  echoPort,
}) => {
  const site = `http://localhost:${echoPort}`;
  await extension.add(rule('plain', `localhost:${echoPort}`, 'plain-token'));
  await expect.poll(() => extension.header(site)).toBe('Bearer plain-token');

  clearReceived();
  await extension.page(`${site}/frame?src=/page/framed`);
  await extension.settle();
  expect(authOn('/frame')).toEqual([null]);
  expect(authOn('/page/framed')).toEqual([null]);
});
