import type { AuthRule } from '../../src/shared/types';
import { expect, rule, test } from './fixtures';

// Rules live in chrome.storage.local from this release on, copied once from chrome.storage.sync, where
// 0.1.x kept them and where they stay.

test.describe('updating from 0.1.3', () => {
  test.use({ startFrom: '0.1.3' });

  test('keeps every rule applying, and leaves the copy in sync', async ({
    extension,
    echoPort,
  }) => {
    const host = `localhost:${echoPort}`;
    const site = `http://${host}`;
    const other = `http://127.0.0.1:${echoPort}`;
    const { scheme: _bearer, ...noScheme } = rule('site', host, 'site-token'); // saved before schemes existed
    const rules: AuthRule[] = [
      noScheme,
      { ...rule('path', `${host}/echo`, 'dXNlcjpwYXNz'), scheme: 'Basic' },
      { ...rule('other', `127.0.0.1:${echoPort}`, 'raw-token'), scheme: 'Raw' },
    ];
    const expectHeaders = async () => {
      await expect.poll(() => extension.header(site, '/other')).toBe('Bearer site-token');
      await expect.poll(() => extension.header(site, '/echo')).toBe('Basic dXNlcjpwYXNz');
      await expect.poll(() => extension.header(other)).toBe('raw-token');
    };

    await test.step('on 0.1.3: three rules apply', async () => {
      // As an older version saved them, scheme-less rule included; 0.1.3 applies them as it starts.
      await extension.write('sync', { auth_rules: rules });
      await extension.restart();
      await expectHeaders();
    });

    await test.step('after the update: the same three apply, copied to local', async () => {
      await extension.update();
      await expectHeaders();
      expect(await extension.read('local', ['rules_v2', 'migrated_v2'])).toMatchObject({
        rules_v2: [{ id: 'site', scheme: 'Bearer' }, { id: 'path' }, { id: 'other' }],
        migrated_v2: true,
      });
      const { data } = await extension.send({ type: 'GET_RULES' });
      expect((data as AuthRule[]).map((r) => r.pattern)).toEqual(rules.map((r) => r.pattern));
    });

    await test.step('sync still holds the rules, as 0.1.3 left them', async () => {
      expect((await extension.read('sync', ['auth_rules'])).auth_rules).toEqual(rules);
    });

    await test.step('a save applies from local, and a restart copies nothing twice', async () => {
      const { data } = await extension.send({ type: 'GET_RULES' });
      const edited = (data as AuthRule[]).map((r) =>
        r.id === 'site' ? { ...r, token: 'edited-token' } : r,
      );
      await extension.send({ type: 'SET_RULES', data: edited });
      await expect.poll(() => extension.header(site, '/other')).toBe('Bearer edited-token');

      await extension.restart();
      await expect.poll(() => extension.header(site, '/other')).toBe('Bearer edited-token');
      const after = await extension.send({ type: 'GET_RULES' });
      expect(after.data).toHaveLength(3);
      expect((await extension.read('sync', ['auth_rules'])).auth_rules).toEqual(rules);
    });
  });
});

// v1 kept every rule in one sync item, capped at 8 KB: this many tokens didn't fit.
test('50 rules with 2 KB tokens save, survive a restart and apply', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const token = (i: number) => `${'x'.repeat(2048)}-${i}`;
  const rules = Array.from({ length: 50 }, (_, i) => rule(`r${i}`, `${host}/r${i}`, token(i)));

  expect(await extension.send({ type: 'SET_RULES', data: rules })).toMatchObject({ success: true });
  await expect.poll(() => extension.header(`http://${host}`, '/r49')).toBe(`Bearer ${token(49)}`);

  await extension.restart();
  const { data } = await extension.send({ type: 'GET_RULES' });
  expect((data as AuthRule[]).map((r) => r.token)).toEqual(rules.map((r) => r.token));
  await expect.poll(() => extension.header(`http://${host}`, '/r0')).toBe(`Bearer ${token(0)}`);
  await expect.poll(() => extension.header(`http://${host}`, '/r49')).toBe(`Bearer ${token(49)}`);
});

// A new computer: Chrome sync brings 0.1.x's rules after this release has started, and after someone has
// already added a rule. Without a signed-in account, sync is written here from the extension's own page.
test("rules arriving late from sync are added, and replace none of this computer's", async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const other = `127.0.0.1:${echoPort}`;

  await extension.send({ type: 'SET_RULES', data: [rule('mine', host, 'typed-here')] });
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer typed-here');
  expect(await extension.read('local', ['migrated_v2'])).toEqual({});

  await extension.write('sync', {
    auth_rules: [rule('old-site', host, 'from-sync'), rule('old-other', other, 'other-token')],
  });

  await expect.poll(() => extension.header(`http://${other}`)).toBe('Bearer other-token');
  expect(await extension.header(`http://${host}`)).toBe('Bearer typed-here');
  const { data } = await extension.send({ type: 'GET_RULES' });
  expect((data as AuthRule[]).map((r) => r.id)).toEqual(['mine', 'old-other']);
  expect(await extension.read('local', ['migrated_v2'])).toEqual({ migrated_v2: true });
});
