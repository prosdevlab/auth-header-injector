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

  test("leaves 2.1's rules alone, sends nothing for them, and keeps its own working", async ({
    extension,
    echoPort,
  }) => {
    const host = `localhost:${echoPort}`;
    const site = `http://${host}`;
    // As 2.1 stores them: each needs reader 2.
    const keys = {
      ...rule('keys', `${host}/keys`, 'key-token'),
      scheme: 'Raw',
      header: 'X-API-Key',
      chromeId: 900,
      needs: 2,
      createdAt: 1,
      updatedAt: 1,
    };
    const pages = {
      ...rule('pages', host, 'page-token'),
      chromeId: 901,
      pageLoads: true,
      pageChromeIds: [902, 903],
      needs: 2,
      createdAt: 1,
      updatedAt: 1,
    };
    expect((await extension.add(rule('mine', `${host}/mine`, 'mine-token'))).success).toBe(true);
    const { rules_v2: stored } = (await extension.read('local', ['rules_v2'])) as {
      rules_v2: unknown[];
    };
    await extension.write('local', { rules_v2: [...stored, keys, pages] });
    await extension.restart();

    await expect.poll(() => extension.header(site, '/mine')).toBe('Bearer mine-token');
    await extension.settle();
    const [headers] = await extension.headers(site, ['/keys/echo']);
    expect(headers?.['x-api-key']).toBeUndefined();
    expect(headers?.authorization).toBeUndefined();

    clearReceived();
    await extension.page(`${site}/page/opened`);
    expect(
      requestsReceived()
        .filter((r) => r.path === '/page/opened')
        .map((r) => r.authorization),
    ).toEqual([null]);

    const after = (await extension.read('local', ['rules_v2'])) as { rules_v2: unknown[] };
    expect(after.rules_v2).toEqual(expect.arrayContaining([keys, pages]));
  });
});
