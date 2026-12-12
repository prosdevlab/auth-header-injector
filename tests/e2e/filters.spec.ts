import { checkFilter, matches } from '../../src/background/utils/filters';
import { expect, test } from './fixtures';

// The rule sheet tells people what Chrome will do with a filter before they save it: whether Chrome
// accepts it (checkFilter) and which addresses it covers (matches, for "Try an address"). Both are our
// own code, so they're held to Chrome here, with Chrome's session rules, which the extension never uses.

test('checkFilter accepts and refuses the filters Chrome does', async ({ extension }) => {
  const filters = [
    '',
    'a',
    'é',
    '||api.example.com/café',
    '||*a',
    '*a',
    '|a|',
    'a|b',
    '^^',
    '||',
    'a b',
  ];
  const panel = await extension.openPanel();
  const accepted = await panel.evaluate(async (all) => {
    const dnr = chrome.declarativeNetRequest;
    const results: boolean[] = [];
    for (const urlFilter of all) {
      const rule = {
        id: 1,
        priority: 1,
        action: { type: 'block' as chrome.declarativeNetRequest.RuleActionType },
        condition: {
          urlFilter,
          resourceTypes: ['ping' as chrome.declarativeNetRequest.ResourceType],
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
  }, filters);
  await panel.close();

  expect(filters.map((f) => checkFilter(f) === undefined)).toEqual(accepted);
});

test('matches covers the addresses Chrome does', async ({ extension, echoPort }) => {
  const host = `localhost:${echoPort}`;
  const filters = [
    `||${host}^`,
    `||localhost^`,
    `||${host}/admin^`,
    `||${host}/api/`,
    `|http://${host}/x`,
    `${host}/x|`,
    `||${host}/*/v1^`,
    `||LOCALHOST:${echoPort}/Admin^`,
    `||127.0.0.1:${echoPort}^`,
    `||0.0.1:${echoPort}^`,
    `admin^`,
    `/x^`,
  ];
  const paths = [
    '/admin',
    '/admin/users',
    '/administrator',
    '/api/users',
    '/x',
    '/x/y',
    '/a/v1/users',
    '/admin?q=1',
  ];
  const origins = [`http://${host}`, `http://127.0.0.1:${echoPort}`];

  // One session rule per filter, each setting its own header, so one request shows every filter it matched.
  const panel = await extension.openPanel();
  await panel.evaluate(async (all) => {
    await chrome.declarativeNetRequest.updateSessionRules({
      addRules: all.map((urlFilter, i) => ({
        id: 1000 + i,
        priority: 1,
        action: {
          type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
          requestHeaders: [
            {
              header: `x-filter-${i}`,
              operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
              value: '1',
            },
          ],
        },
        condition: {
          urlFilter,
          resourceTypes: ['xmlhttprequest' as chrome.declarativeNetRequest.ResourceType],
        },
      })),
    });
  }, filters);
  await panel.close();

  for (const origin of origins) {
    const seen = await extension.headers(origin, paths);
    paths.forEach((path, p) => {
      const address = `${origin}${path}`;
      filters.forEach((filter, f) => {
        const chrome = seen[p]?.[`x-filter-${f}`] === '1';
        expect.soft(matches(filter, address), `${filter} on ${address}`).toBe(chrome);
      });
    });
  }
});
