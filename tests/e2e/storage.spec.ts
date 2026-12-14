import { patternOf } from '../../src/background/rules';
import { type AuthRule, READER, type Rule } from '../../src/shared/types';
import { expect, rule, test, v1Rule } from './fixtures';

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
    const { scheme: _bearer, ...noScheme } = v1Rule('site', host, 'site-token'); // saved before schemes existed
    const rules: AuthRule[] = [
      noScheme,
      { ...v1Rule('path', `${host}/echo`, 'dXNlcjpwYXNz'), scheme: 'Basic' },
      { ...v1Rule('other', `127.0.0.1:${echoPort}`, 'raw-token'), scheme: 'Raw' },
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

    await test.step('on 0.1.3: requests counted by domain, as 0.1.3 stored them', async () => {
      const counts = { [host]: { count: 3, lastSeen: Date.now(), ruleIds: ['site'] } };
      await extension.write('local', { request_stats: counts });
      expect(await extension.read('local', ['request_stats'])).toEqual({ request_stats: counts });
    });

    await test.step('after the update: the same three apply, copied to local', async () => {
      await extension.update();
      await expectHeaders();
      expect(await extension.read('local', ['rules_v2', 'migrated_v2'])).toMatchObject({
        rules_v2: [{ id: 'site', scheme: 'Bearer' }, { id: 'path' }, { id: 'other' }],
        migrated_v2: true,
      });
      const { data } = await extension.send({ type: 'GET_RULES' });
      expect((data as Rule[]).map(patternOf)).toEqual(rules.map((r) => r.pattern));
      // v2 counts no requests, and keeps none of 0.1.3's counts.
      expect(await extension.read('local', ['request_stats'])).toEqual({});
    });

    await test.step('sync still holds the rules, as 0.1.3 left them', async () => {
      expect((await extension.read('sync', ['auth_rules'])).auth_rules).toEqual(rules);
    });

    await test.step('a save applies from local, and a restart copies nothing twice', async () => {
      const { data } = await extension.send({ type: 'GET_RULES' });
      const siteRule = (data as Rule[]).find((r) => r.id === 'site') as Rule;
      await extension.send({ type: 'UPDATE_RULE', data: { ...siteRule, token: 'edited-token' } });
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

  expect(await extension.add(...rules)).toMatchObject({ success: true });
  await expect.poll(() => extension.header(`http://${host}`, '/r49')).toBe(`Bearer ${token(49)}`);

  await extension.restart();
  const { data } = await extension.send({ type: 'GET_RULES' });
  expect((data as Rule[]).map((r) => r.token)).toEqual(rules.map((r) => r.token));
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

  await extension.add(rule('mine', host, 'typed-here'));
  await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer typed-here');
  expect(await extension.read('local', ['migrated_v2'])).toEqual({});

  await extension.write('sync', {
    auth_rules: [v1Rule('old-site', host, 'from-sync'), v1Rule('old-other', other, 'other-token')],
  });

  await expect.poll(() => extension.header(`http://${other}`)).toBe('Bearer other-token');
  expect(await extension.header(`http://${host}`)).toBe('Bearer typed-here');
  const { data } = await extension.send({ type: 'GET_RULES' });
  expect((data as Rule[]).map((r) => r.id)).toEqual(['mine', 'old-other']);
  expect(await extension.read('local', ['migrated_v2'])).toEqual({ migrated_v2: true });
});

// A rollback from a later release: its rules stay in storage, with fields this release doesn't know.
test("a later release's rule sends nothing, and an edit to another rule leaves it as it was", async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add(rule('mine', `${host}/mine`, 'mine-token'));
  const { rules_v2: stored } = (await extension.read('local', ['rules_v2'])) as {
    rules_v2: Rule[];
  };
  const later = {
    id: 'later',
    chromeId: 500,
    site: host,
    scheme: 'Bearer',
    token: 'later-token',
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
    needs: READER + 1,
    header: 'X-Api-Key',
  };
  await extension.write('local', { rules_v2: [...stored, later] });
  await extension.restart();

  await expect.poll(() => extension.header(`http://${host}`, '/mine')).toBe('Bearer mine-token');
  await extension.settle();
  const [headers] = await extension.headers(`http://${host}`, ['/echo']);
  expect(headers?.authorization).toBeUndefined();
  expect(headers?.['x-api-key']).toBeUndefined();

  const edited = { ...rule('mine', `${host}/mine`, 'new-token') };
  expect(await extension.send({ type: 'UPDATE_RULE', data: edited })).toMatchObject({
    success: true,
  });
  await expect.poll(() => extension.header(`http://${host}`, '/mine')).toBe('Bearer new-token');
  const after = (await extension.read('local', ['rules_v2'])) as { rules_v2: Rule[] };
  expect(after.rules_v2.find((r) => r.id === 'later')).toStrictEqual(later);
});
