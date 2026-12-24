import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toFile } from '../../src/background/file';
import type { Rule } from '../../src/shared/types';
import { clearReceived, EXTENSION, expect, requestsReceived, rule, test } from './fixtures';
import { releasedBuild } from './release';

// What people on the store's current version get when Chrome updates them to this build.

/**
 * Waits for the build now loaded to finish starting: its worker answers only after rebuilding Chrome's rules,
 * so a header seen after this is one the new build applied, not one left by the build before it.
 */
const started = async (extension: {
  send: (m: { type: 'GET_RULES' }) => Promise<{ success: boolean }>;
}) => expect((await extension.send({ type: 'GET_RULES' })).success).toBe(true);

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

test('asks for the same permissions as 2.1.0, so the update shows no install warning', async () => {
  expect(grantsOf(EXTENSION)).toEqual(grantsOf(await releasedBuild('2.1.0')));
});

test.describe('updating from 2.1.0', () => {
  test.use({ startFrom: '2.1.0' });

  test('keeps the rules 2.1.0 saved, and they still apply', async ({ extension, echoPort }) => {
    const host = `localhost:${echoPort}`;
    const site = `http://${host}`;

    await test.step('on 2.1.0: a Bearer rule and one naming X-API-Key, both applying', async () => {
      expect(
        (
          await extension.add(rule('api', `${host}/api`, 'kept-token'), {
            ...rule('keys', `${host}/keys`, 'key-token'),
            scheme: 'Raw',
            header: 'X-API-Key',
          })
        ).success,
      ).toBe(true);
      await expect.poll(() => extension.header(site, '/api')).toBe('Bearer kept-token');
    });

    await test.step('after the update: the same rules, still applying', async () => {
      await extension.update();
      await started(extension);
      await expect.poll(() => extension.header(site, '/api')).toBe('Bearer kept-token');
      await expect
        .poll(async () => (await extension.headers(site, ['/keys/echo']))[0]?.['x-api-key'])
        .toBe('key-token');
      expect(await extension.read('local', ['rules_v2'])).toMatchObject({
        rules_v2: [
          { id: 'api', token: 'kept-token', enabled: true },
          { id: 'keys', token: 'key-token', enabled: true, header: 'X-API-Key' },
        ],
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
      await started(extension);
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
      await started(extension);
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

// Rolling 2.2 back republishes 2.1.0, with the rules 2.2 saved: imported ones too, filled in or not.
test.describe('going back to 2.1.0', () => {
  test.use({ startFrom: '2.1.0' });

  test('keeps every rule 2.2 saved, imported ones included, and they still apply', async ({
    extension,
    echoPort,
  }) => {
    const host = `localhost:${echoPort}`;
    const site = `http://${host}`;
    const saved = async () =>
      ((await extension.read('local', ['rules_v2'])) as { rules_v2: Rule[] }).rules_v2;

    await test.step('on 2.1.0: a rule of its own', async () => {
      expect((await extension.add(rule('mine', `${host}/mine`, 'mine-token'))).success).toBe(true);
    });

    let written: Rule[] = [];
    await test.step('on 2.2: two rules imported, one given a token and turned on', async () => {
      await extension.update();
      await started(extension);
      const file = toFile(
        ['filled', 'waiting'].map((path, i) => ({
          id: `f${i}`,
          chromeId: i + 1,
          site: host,
          path: `/${path}`,
          scheme: 'Bearer' as const,
          token: '',
          enabled: true,
          createdAt: 1,
          updatedAt: 1,
        })),
      ).text;
      expect((await extension.send({ type: 'IMPORT_RULES', data: { text: file } })).success).toBe(
        true,
      );
      const filled = (await saved()).find((r) => r.path === '/filled');
      if (!filled) throw new Error('the imported rule is missing');
      expect(filled).toMatchObject({ enabled: false, token: '' });
      expect(
        (
          await extension.send({
            type: 'UPDATE_RULE',
            data: { ...filled, token: 'filled-token', enabled: true },
          })
        ).success,
      ).toBe(true);
      await expect.poll(() => extension.header(site, '/filled')).toBe('Bearer filled-token');
      written = await saved();
      expect(written).toHaveLength(3);
    });

    await test.step('rolled back to 2.1.0: every rule as 2.2 left it, and they still apply', async () => {
      await extension.rollBack();
      await started(extension);
      await expect.poll(() => extension.header(site, '/mine')).toBe('Bearer mine-token');
      await expect.poll(() => extension.header(site, '/filled')).toBe('Bearer filled-token');
      await extension.settle();
      expect(await extension.header(site, '/waiting')).toBeNull();
      expect(await saved()).toEqual(written);
    });

    // 2.1.0 lets a rule with no token be turned on, so the one still waiting is stored where it can't be.
    await test.step('on 2.1.0: the rule still waiting shows as newer, can be deleted, and not turned on', async () => {
      const waiting = written.find((r) => r.path === '/waiting');
      if (!waiting) throw new Error('the waiting rule is missing');
      expect(waiting).toMatchObject({ enabled: false, token: '', needs: 3 });

      const panel = await extension.openPanel();
      await expect(
        panel.getByText(/^Made by a newer Auth HI!, so it isn't used here\./),
      ).toHaveCount(1);
      await panel.close();

      const on = await extension.send({
        type: 'UPDATE_RULE',
        data: { ...waiting, enabled: true },
      });
      expect(on.success).toBe(false);
      await extension.settle();
      expect(await extension.header(site, '/waiting')).toBeNull();
      expect(await saved()).toEqual(written);

      expect(
        (await extension.send({ type: 'DELETE_RULE', data: { id: waiting.id } })).success,
      ).toBe(true);
      expect((await saved()).map((r) => r.path)).toEqual(['/mine', '/filled']);
      await expect.poll(() => extension.header(site, '/filled')).toBe('Bearer filled-token');
    });
  });
});
