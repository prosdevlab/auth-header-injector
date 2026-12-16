import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clearReceived, EXTENSION, expect, requestsReceived, rule, test } from './fixtures';
import { releasedBuild } from './release';

// What people on the store's current version get when Chrome updates them to this build.

/** What Chrome asks the user to grant: a change here shows an install warning and turns the update off. */
const grantsOf = (folder: string) => {
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
  const sorted = (list: string[] | undefined) => [...(list ?? [])].sort();
  return {
    permissions: sorted(manifest.permissions),
    host_permissions: sorted(manifest.host_permissions),
    optional_permissions: sorted(manifest.optional_permissions),
    optional_host_permissions: sorted(manifest.optional_host_permissions),
  };
};

test('asks for the same permissions as 2.0.1, so the update shows no install warning', async () => {
  expect(grantsOf(EXTENSION)).toEqual(grantsOf(await releasedBuild('2.0.1')));
});

test.describe('updating from 2.0.1', () => {
  test.use({ startFrom: '2.0.1' });

  test('keeps the rules 2.0.1 saved, and they still apply', async ({ extension, echoPort }) => {
    const site = `http://localhost:${echoPort}`;

    await test.step('on 2.0.1: a rule saved through the panel applies', async () => {
      expect(
        (await extension.add(rule('api', `localhost:${echoPort}`, 'kept-token'))).success,
      ).toBe(true);
      await expect.poll(() => extension.header(site)).toBe('Bearer kept-token');
    });

    await test.step('after the update: the same rule, still applying', async () => {
      await extension.update();
      await expect.poll(() => extension.header(site)).toBe('Bearer kept-token');
      expect(await extension.read('local', ['rules_v2'])).toMatchObject({
        rules_v2: [{ id: 'api', token: 'kept-token', enabled: true }],
      });
    });
  });
});

// The store's rollback republishes 2.0.1 under a new version, and Chrome updates everyone on 2.1 to it, with
// their storage. 2.0.1 must leave alone the rules only 2.1 can read: a header it can't name, or page loads.
test.describe('going back to 2.0.1', () => {
  test.use({ startFrom: '2.0.1' });

  test('leaves the rules 2.1 saved alone, sends nothing for them, and keeps its own working', async ({
    extension,
    echoPort,
  }) => {
    const host = `localhost:${echoPort}`;
    const site = `http://${host}`;
    const opened = (path: string) =>
      requestsReceived()
        .filter((r) => r.path === path)
        .map((r) => r.authorization);
    type Stored = { id: string };
    const saved = async () =>
      ((await extension.read('local', ['rules_v2'])) as { rules_v2: Stored[] }).rules_v2;

    await test.step('on 2.0.1: a rule of its own', async () => {
      expect((await extension.add(rule('mine', `${host}/mine`, 'mine-token'))).success).toBe(true);
    });

    let written: Stored[] = [];
    await test.step('on 2.1: a rule naming X-API-Key, and one with page loads, both applying', async () => {
      await extension.update();
      expect(
        (
          await extension.add(
            { ...rule('keys', `${host}/keys`, 'key-token'), scheme: 'Raw', header: 'X-API-Key' },
            { ...rule('pages', `${host}/pages`, 'page-token'), pageLoads: true },
          )
        ).success,
      ).toBe(true);
      await expect
        .poll(async () => (await extension.headers(site, ['/keys/echo']))[0]?.['x-api-key'])
        .toBe('key-token');
      clearReceived();
      await extension.page(`${site}/pages/opened-on-2.1`);
      expect(opened('/pages/opened-on-2.1')).toEqual(['Bearer page-token']);
      written = await saved();
      expect(written.filter((r) => r.id !== 'mine')).toEqual([
        expect.objectContaining({ id: 'keys', needs: 2 }),
        expect.objectContaining({ id: 'pages', needs: 2 }),
      ]);
    });

    await test.step('rolled back to 2.0.1: nothing for them, the rules kept, its own still applying', async () => {
      await extension.rollBack();
      await expect.poll(() => extension.header(site, '/mine')).toBe('Bearer mine-token');
      await extension.settle();
      const [headers] = await extension.headers(site, ['/keys/echo']);
      expect(headers?.['x-api-key']).toBeUndefined();
      expect(headers?.authorization).toBeUndefined();
      expect(await extension.header(site, '/pages/echo')).toBeNull();
      clearReceived();
      await extension.page(`${site}/pages/opened-on-2.0.1`);
      expect(opened('/pages/opened-on-2.0.1')).toEqual([null]);
      expect(await saved()).toEqual(written);
    });
  });
});
