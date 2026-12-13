// scripts/sign-release.sh with a real Chromium: it packs the built extension into a .crx signed with the key
// it was given. A throwaway key made here; gh is a stand-in that hands over a zip of dist/.
// The script's other checks are in tests/sign-release.test.ts.
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const ROOT = join(import.meta.dirname, '..', '..');
const DIST = join(ROOT, 'dist');

test('sign-release.sh packs the release with the given key in a real Chromium', () => {
  const version = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')).version;
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sign-release-e2e-')));
  try {
    const bin = join(root, 'bin');
    const tmp = join(root, 'tmp');
    mkdirSync(bin);
    mkdirSync(tmp);
    const zip = join(root, 'release.zip');
    spawnSync('zip', ['-qr', zip, '.'], { cwd: DIST });
    writeFileSync(
      join(bin, 'gh'),
      `#!/bin/sh\nwhile [ $# -gt 0 ]; do case "$1" in --dir) dir="$2";; --pattern) name="$2";; esac; shift; done\ncp "${zip}" "$dir/$name"\n`,
    );
    writeFileSync(join(bin, 'pbcopy'), '#!/bin/sh\ncat >/dev/null\n');
    chmodSync(join(bin, 'gh'), 0o755);
    chmodSync(join(bin, 'pbcopy'), 0o755);
    // Linux runners forbid Chromium's sandbox; Playwright launches it with --no-sandbox there too.
    const chrome = join(bin, 'chrome');
    writeFileSync(chrome, `#!/bin/sh\nexec "${chromium.executablePath()}" --no-sandbox "$@"\n`);
    chmodSync(chrome, 0o755);

    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      TMPDIR: tmp,
      CHROME: process.platform === 'linux' ? chrome : chromium.executablePath(),
    };
    delete env.CI;
    const result = spawnSync('bash', [join(ROOT, 'scripts', 'sign-release.sh'), version], {
      cwd: root,
      env,
      input: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);

    // A CRX3 header carries the signer's public key; the zip after it holds exactly dist/.
    const crx = readFileSync(join(root, `auth-hi-${version}.crx`));
    expect(crx.subarray(0, 4).toString()).toBe('Cr24');
    const der = publicKey.export({ type: 'spki', format: 'der' });
    expect(crx.includes(der)).toBe(true);
    const unpacked = join(root, 'unpacked');
    spawnSync('unzip', ['-q', join(root, `auth-hi-${version}.crx`), '-d', unpacked]);
    expect(spawnSync('diff', ['-r', DIST, unpacked]).status).toBe(0);
    expect(readdirSync(tmp)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
