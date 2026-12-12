import { expect, rule, test } from './fixtures';

// "This page" asks Chrome which rules it applied on a tab (declarativeNetRequest.getMatchedRules).
test('after a request a rule matched, GET_MATCHED for that tab returns the rule', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add(rule('site', host, 'site-token'));
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer site-token');

  const here = await extension.matched(`http://${host}`);
  expect(here).toMatchObject({
    success: true,
    data: {
      status: 'ok',
      matches: [{ rule: { id: 'site', pattern: host }, at: expect.any(Number) }],
    },
  });

  // A tab whose requests no rule matched.
  const elsewhere = await extension.matched(`http://127.0.0.1:${echoPort}`);
  expect(elsewhere).toMatchObject({ success: true, data: { status: 'ok', matches: [] } });
});
