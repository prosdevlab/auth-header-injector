import { clearReceived, expect, type Received, requestsReceived, rule, test } from './fixtures';

// A request a page makes that the server redirects. Chrome drops `Authorization` when a request is
// redirected to another origin (the Fetch standard, since Chrome 119), but each hop is a request of its
// own, so a rule that covers the hop adds its header there again, and one that doesn't adds nothing.
// `localhost` is the rule's site; `127.0.0.1` is another site.

/** Each request except the favicon: its host name, path, Authorization and X-API-Key. */
const hops = (all: Received[]) =>
  all
    .filter((r) => r.path !== '/favicon.ico' && r.path !== '/')
    .map((r) => [r.host.split(':')[0], r.path, r.authorization, r.apiKey]);

test.beforeEach(() => clearReceived());

test.describe('a request redirected', () => {
  let site = '';
  let other = '';

  /** Fetches `url` from a page on `from`, following redirects; a CORS refusal doesn't matter here. */
  const fetchFrom = async (
    extension: { page(url: string): Promise<import('@playwright/test').Page> },
    from: string,
    url: string,
  ) => {
    const page = await extension.page(`${from}/`);
    await page.evaluate((u) => fetch(u).catch(() => undefined), url);
    await page.close();
  };

  test.beforeEach(async ({ extension, echoPort }) => {
    site = `http://localhost:${echoPort}`;
    other = `http://127.0.0.1:${echoPort}`;
    await extension.add(rule('bearer', `localhost:${echoPort}`, 'site-token'), {
      ...rule('key', `localhost:${echoPort}`, 'site-key'),
      scheme: 'Raw',
      header: 'X-API-Key',
    });
    await expect.poll(() => extension.header(site)).toBe('Bearer site-token');
    clearReceived();
  });

  test('on its own site: both headers arrive at every hop', async ({ extension }) => {
    await fetchFrom(extension, site, `${site}/redirect?to=${encodeURIComponent('/echo')}`);

    await expect
      .poll(() => hops(requestsReceived()))
      .toEqual([
        ['localhost', '/redirect', 'Bearer site-token', 'site-key'],
        ['localhost', '/echo', 'Bearer site-token', 'site-key'],
      ]);
  });

  test('to a site no rule covers: neither header follows it there', async ({ extension }) => {
    await fetchFrom(extension, site, `${site}/redirect?to=${encodeURIComponent(`${other}/echo`)}`);

    await expect
      .poll(() => hops(requestsReceived()))
      .toEqual([
        ['localhost', '/redirect', 'Bearer site-token', 'site-key'],
        ['127.0.0.1', '/echo', null, null],
      ]);
  });

  test("to another site a rule covers: that rule's headers arrive there", async ({
    extension,
    echoPort,
  }) => {
    await extension.add(rule('other', `127.0.0.1:${echoPort}`, 'other-token'));
    await expect.poll(() => extension.header(other)).toBe('Bearer other-token');
    clearReceived();

    await fetchFrom(extension, site, `${site}/redirect?to=${encodeURIComponent(`${other}/echo`)}`);

    await expect
      .poll(() => hops(requestsReceived()))
      .toEqual([
        ['localhost', '/redirect', 'Bearer site-token', 'site-key'],
        ['127.0.0.1', '/echo', 'Bearer other-token', null],
      ]);
  });

  test('from another site to its own: the headers arrive at the hop on its site', async ({
    extension,
  }) => {
    await fetchFrom(extension, other, `${other}/redirect?to=${encodeURIComponent(`${site}/echo`)}`);

    await expect
      .poll(() => hops(requestsReceived()))
      .toEqual([
        ['127.0.0.1', '/redirect', null, null],
        ['localhost', '/echo', 'Bearer site-token', 'site-key'],
      ]);
  });
});
