import { type Condition, conditionOf, whereOf } from '../../src/background/rules';
import { checkFilter, covers } from '../../src/background/utils/filters';
import type { Rule } from '../../src/shared/types';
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

/** The condition Chrome gets for an exact site rule typed as `pattern`. */
const exactSite = (pattern: string): Condition =>
  conditionOf({
    ...whereOf(pattern),
    exact: true,
    id: 'x',
    chromeId: 1,
    scheme: 'Bearer',
    token: 't',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
  } satisfies Rule);

test('matches and exact sites cover the addresses Chrome does', async ({ extension, echoPort }) => {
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
  const conditions: Condition[] = [
    ...filters.map((urlFilter) => ({ urlFilter })),
    exactSite(host),
    exactSite('localhost'),
    exactSite(`${host}/admin`),
    exactSite('localhost/api/'),
    exactSite(`127.0.0.1:${echoPort}/x`),
    exactSite(`LOCALHOST:${echoPort}/Admin`),
    exactSite(`localhost:${echoPort}0`), // a longer port
  ];
  // Chrome sends *.localhost to this computer, so a subdomain can be tried here.
  const origins = [
    `http://${host}`,
    `http://127.0.0.1:${echoPort}`,
    `http://api.localhost:${echoPort}`,
  ];

  // One session rule per condition, each setting its own header, so one request shows every one it matched.
  const panel = await extension.openPanel();
  await panel.evaluate(async (all) => {
    await chrome.declarativeNetRequest.updateSessionRules({
      addRules: all.map((condition, i) => ({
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
          ...condition,
          resourceTypes: ['xmlhttprequest' as chrome.declarativeNetRequest.ResourceType],
        },
      })),
    });
  }, conditions);
  await panel.close();

  for (const origin of origins) {
    const seen = await extension.headers(origin, paths);
    paths.forEach((path, p) => {
      const address = `${origin}${path}`;
      conditions.forEach((condition, c) => {
        const chrome = seen[p]?.[`x-filter-${c}`] === '1';
        const label = `${Object.values(condition)[0]} on ${address}`;
        expect.soft(covers(condition, address), label).toBe(chrome);
      });
    });
  }
});
