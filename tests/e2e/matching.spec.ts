import { expect, rule, test } from './fixtures';

// The echo server answers on both localhost and 127.0.0.1. Before 0.1.3 a pattern matched anywhere in a
// URL, and a rule with a path tied with its site's rule.

test('a rule sends the token only to the host it names', async ({ extension, echoPort }) => {
  const host = `localhost:${echoPort}`;
  await extension.send({ type: 'SET_RULES', data: [rule('site', host, 'site-token')] });

  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer site-token');
  // Another host whose address merely mentions the rule's host, in its query string.
  expect(await extension.header(`http://127.0.0.1:${echoPort}`, `/echo?next=${host}`)).toBeNull();
});

test("a rule with a path wins over its site's rule", async ({ extension, echoPort }) => {
  const host = `localhost:${echoPort}`;
  await extension.send({
    type: 'SET_RULES',
    data: [rule('site', host, 'site-token'), rule('path', `${host}/echo`, 'path-token')],
  });

  await expect.poll(() => extension.header(`http://${host}`, '/echo')).toBe('Bearer path-token');
  await expect.poll(() => extension.header(`http://${host}`, '/other')).toBe('Bearer site-token');
});
