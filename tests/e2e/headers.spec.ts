import { headerProblem, valueProblem } from '../../src/background/headers';
import { expect, rule, test } from './fixtures';

// A rule can set a header other than Authorization. Which names and values Chrome refuses is held to Auth
// HI!'s own checks here, with Chrome's session rules, which the extension never uses; then what arrives
// when two rules set headers on the same site.

/** Whether Chrome accepts each header, as a session rule setting it to `value`. */
const chromeAccepts = async (
  extension: { openPanel(): Promise<import('@playwright/test').Page> },
  headers: { header: string; value: string }[],
) => {
  const panel = await extension.openPanel();
  const accepted = await panel.evaluate(async (all) => {
    const dnr = chrome.declarativeNetRequest;
    const results: boolean[] = [];
    for (const { header, value } of all) {
      const rule = {
        id: 1,
        priority: 1,
        action: {
          type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
          requestHeaders: [
            { header, operation: 'set' as chrome.declarativeNetRequest.HeaderOperation, value },
          ],
        },
        condition: {
          urlFilter: '||example.invalid^',
          resourceTypes: ['xmlhttprequest' as chrome.declarativeNetRequest.ResourceType],
        },
      };
      try {
        await dnr.updateSessionRules({ removeRuleIds: [1], addRules: [rule] });
        results.push(true);
      } catch {
        results.push(false);
      }
    }
    await dnr.updateSessionRules({ removeRuleIds: [1] });
    return results;
  }, headers);
  await panel.close();
  return accepted;
};

/** The names Auth HI! refuses though Chrome accepts them. */
const OURS = ['Cookie', 'Host', 'Content-Length'];

test('Chrome refuses the header names Auth HI! calls invalid, and accepts the ones it refuses itself', async ({
  extension,
}) => {
  const names = [
    'X-Api-Key',
    'x-ok',
    'Authorization',
    'X-A B',
    'X-A:',
    'X(A)',
    'é',
    '',
    ...OURS,
    // Hop-by-hop: Auth HI! doesn't refuse them; this records what Chrome does.
    'Connection',
    'Transfer-Encoding',
    'Upgrade',
    'TE',
  ];
  const accepted = await chromeAccepts(
    extension,
    names.map((header) => ({ header, value: 'v' })),
  );
  const ours = names.map((name) => headerProblem(name) === undefined || OURS.includes(name));
  expect(Object.fromEntries(names.map((n, i) => [n, accepted[i]]))).toEqual(
    Object.fromEntries(names.map((n, i) => [n, ours[i]])),
  );
});

test('Chrome refuses the values Auth HI! refuses, and accepts the others', async ({
  extension,
}) => {
  const values = ['plain', 'a b\tc', 'café', 'a\nb', 'a\rb', 'a\0b', ''];
  const accepted = await chromeAccepts(
    extension,
    values.map((value) => ({ header: 'X-Api-Key', value })),
  );
  expect(accepted).toEqual(values.map((value) => valueProblem(value) === undefined));
});

test('two rules setting different headers on one site both arrive, and "This page" lists both', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const site = `http://${host}`;
  await extension.add(
    { ...rule('a', host, 'a-value'), scheme: 'Raw', header: 'X-A' },
    { ...rule('b', host, 'b-value'), scheme: 'Raw', header: 'X-B' },
  );
  await expect
    .poll(async () => {
      const [headers] = await extension.headers(site, ['/echo']);
      return [headers?.['x-a'], headers?.['x-b'], headers?.authorization];
    })
    .toEqual(['a-value', 'b-value', undefined]);

  const here = await extension.matched(site);
  expect(
    (here.data as { matches: { rule: { id: string } }[] }).matches.map((m) => m.rule.id).sort(),
  ).toEqual(['a', 'b']);
});

test('two rules setting one header in different case: the higher priority value arrives, and only it is listed', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const site = `http://${host}`;
  // The path rule is more specific, so it has the higher priority on /echo.
  await extension.add(
    { ...rule('site', host, 'site-value'), scheme: 'Raw', header: 'X-Api-Key' },
    { ...rule('path', `${host}/echo`, 'path-value'), scheme: 'Raw', header: 'x-api-key' },
  );
  const apiKey = async (path: string) => (await extension.headers(site, [path]))[0]?.['x-api-key'];
  await expect.poll(() => apiKey('/echo')).toBe('path-value');
  await expect.poll(() => apiKey('/other')).toBe('site-value');

  const here = await extension.matched(site, '/echo');
  expect(
    (here.data as { matches: { rule: { id: string } }[] }).matches.map((m) => m.rule.id),
  ).toEqual(['path']);
});

test('a value with characters outside ASCII arrives as its UTF-8 bytes', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add({ ...rule('a', host, 'café ☕'), scheme: 'Raw', header: 'X-Api-Key' });
  await expect
    .poll(async () => {
      const [headers] = await extension.headers(`http://${host}`, ['/echo']);
      // Node reads a header's bytes as Latin-1: back to the bytes, then to text as UTF-8.
      const raw = headers?.['x-api-key'];
      return raw === undefined ? undefined : Buffer.from(raw, 'latin1').toString('utf8');
    })
    .toBe('café ☕');
});
