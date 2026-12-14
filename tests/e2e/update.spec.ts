import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXTENSION, expect, rule, test } from './fixtures';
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

test('asks for the same permissions as 2.0.0, so the update shows no install warning', async () => {
  expect(grantsOf(EXTENSION)).toEqual(grantsOf(await releasedBuild('2.0.0')));
});

test.describe('updating from 2.0.0', () => {
  test.use({ startFrom: '2.0.0' });

  test('keeps the rules 2.0.0 saved, and they still apply', async ({ extension, echoPort }) => {
    const site = `http://localhost:${echoPort}`;

    await test.step('on 2.0.0: a rule saved through the panel applies', async () => {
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
