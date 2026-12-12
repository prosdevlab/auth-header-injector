import { expect, rule, test } from './fixtures';

// The echo server answers on both localhost and 127.0.0.1. Before 0.1.3 a pattern matched anywhere in a
// URL, and a rule with a path tied with its site's rule.

test('a rule sends the token only to the host it names', async ({ extension, echoPort }) => {
  const host = `localhost:${echoPort}`;
  await extension.add(rule('site', host, 'site-token'));

  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer site-token');
  // Another host whose address merely mentions the rule's host, in its query string.
  expect(await extension.header(`http://127.0.0.1:${echoPort}`, `/echo?next=${host}`)).toBeNull();
});

test("a rule with a path wins over its site's rule", async ({ extension, echoPort }) => {
  const host = `localhost:${echoPort}`;
  await extension.add(rule('site', host, 'site-token'), rule('path', `${host}/echo`, 'path-token'));

  await expect.poll(() => extension.header(`http://${host}`, '/echo')).toBe('Bearer path-token');
  await expect.poll(() => extension.header(`http://${host}`, '/other')).toBe('Bearer site-token');
});

test('a path rule ends at a path boundary; a path ending in / stays open', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const origin = `http://${host}`;
  await extension.add(
    rule('admin', `${host}/admin`, 'admin-token'),
    rule('api', `${host}/api/`, 'api-token'),
  );

  await expect.poll(() => extension.header(origin, '/admin')).toBe('Bearer admin-token');
  await expect.poll(() => extension.header(origin, '/admin/users')).toBe('Bearer admin-token');
  await expect.poll(() => extension.header(origin, '/api/users')).toBe('Bearer api-token');
  await extension.settle();
  expect(await extension.header(origin, '/administrator')).toBeNull();
});

test('a Basic rule sends the base64 of username:password, from UTF-8', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  // RFC 7617's UTF-8 example.
  await extension.add({ ...rule('basic', host, '123£'), scheme: 'Basic', username: 'test' });
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Basic dGVzdDoxMjPCow==');
});
