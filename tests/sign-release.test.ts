// @vitest-environment node
/// <reference types="node" />
// scripts/sign-release.sh with stand-ins for gh, Chrome and pbcopy, and a throwaway key made here. The real
// Chrome packing is in tests/e2e/sign-release.spec.ts.
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  existsSync,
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'sign-release.sh');

const throwawayKey = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();

// gh: copies the fixture zip where the script asked for it, and logs its arguments.
const FAKE_GH = `#!/usr/bin/env node
const { appendFileSync, copyFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_LOG, 'gh ' + JSON.stringify(args) + '\\n');
const at = (flag) => args[args.indexOf(flag) + 1];
copyFileSync(process.env.FAKE_ZIP, require('node:path').join(at('--dir'), at('--pattern')));
`;

// Chrome: logs its arguments and the key file's mode, then zips the folder as Chrome would, unless
// FAKE_CHROME says to misbehave.
const FAKE_CHROME = `#!/usr/bin/env node
const { appendFileSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const args = process.argv.slice(2);
const value = (name) => args.find((a) => a.startsWith(name + '='))?.slice(name.length + 1);
const dir = value('--pack-extension');
const key = value('--pack-extension-key');
const mode = key ? (statSync(key).mode & 0o777).toString(8) : 'none';
appendFileSync(process.env.FAKE_LOG, 'chrome ' + JSON.stringify({ args, mode }) + '\\n');
if (process.env.FAKE_CHROME === 'fail' || !readFileSync(key, 'utf8').includes('PRIVATE KEY')) process.exit(22);
execFileSync('zip', ['-qr', dir + '.crx', '.'], { cwd: dir });
if (process.env.FAKE_CHROME === 'new-key') writeFileSync(dir + '.pem', 'made up');
if (process.env.FAKE_CHROME === 'extra-file') {
  writeFileSync(dir + '/extra.txt', 'x');
  execFileSync('zip', ['-q', dir + '.crx', 'extra.txt'], { cwd: dir });
  require('node:fs').rmSync(dir + '/extra.txt');
}
`;

const FAKE_PBCOPY = `#!/bin/sh
cat >/dev/null
echo pbcopy >> "$FAKE_LOG"
`;

let root: string;
let tmp: string;
let env: NodeJS.ProcessEnv;

const log = () => (existsSync(join(root, 'log')) ? readFileSync(join(root, 'log'), 'utf8') : '');

const releaseZip = (version: string) => {
  const dir = join(root, 'release');
  mkdirSync(join(dir, 'icons'), { recursive: true });
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ manifest_version: 3, name: 'Auth HI!', version }),
  );
  writeFileSync(join(dir, 'icons', 'icon-16.png'), 'png');
  spawnSync('zip', ['-qr', join(root, 'release.zip'), '.'], { cwd: dir });
};

const run = (args: string[], input: string, extra: NodeJS.ProcessEnv = {}) => {
  const result = spawnSync('bash', [SCRIPT, ...args], {
    cwd: root,
    input,
    env: { ...env, ...extra },
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'sign-release-')));
  tmp = join(root, 'tmp');
  const bin = join(root, 'bin');
  mkdirSync(tmp);
  mkdirSync(bin);
  for (const [name, body] of [
    ['gh', FAKE_GH],
    ['chrome', FAKE_CHROME],
    ['pbcopy', FAKE_PBCOPY],
  ]) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  releaseZip('2.0.1');
  env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    TMPDIR: tmp,
    CHROME: join(bin, 'chrome'),
  };
  env.FAKE_LOG = join(root, 'log');
  env.FAKE_ZIP = join(root, 'release.zip');
  delete env.CI;
  delete env.FAKE_CHROME;
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('sign-release.sh', () => {
  it('signs the release zip with the pasted key and prints the .crx and its SHA-256', () => {
    const key = throwawayKey();
    const { status, stdout, stderr } = run(['2.0.1'], key);

    expect(status, stderr).toBe(0);
    const crx = join(root, 'auth-hi-2.0.1.crx');
    expect(existsSync(crx)).toBe(true);
    const sha = spawnSync('shasum', ['-a', '256', crx], { encoding: 'utf8' }).stdout.split(' ')[0];
    expect(stdout).toContain(`Signed: ${crx}`);
    expect(stdout).toContain(`SHA-256: ${sha}`);
    expect(stderr).toContain('Paste the signing key, then press Ctrl-D');
  });

  it('takes the zip from the GitHub release for that version', () => {
    run(['2.0.1'], throwawayKey());
    const gh = JSON.parse(
      log()
        .split('\n')
        .find((line) => line.startsWith('gh '))
        ?.slice(3) ?? '[]',
    );
    expect(gh.slice(0, 7)).toEqual([
      'release',
      'download',
      'v2.0.1',
      '--repo',
      'prosdevlab/auth-header-injector',
      '--pattern',
      'auth-hi-2.0.1.zip',
    ]);
  });

  it('gives Chrome the key as a file only the owner can read, always with --pack-extension-key', () => {
    const key = throwawayKey();
    run(['2.0.1'], key);
    const chrome = JSON.parse(
      log()
        .split('\n')
        .find((line) => line.startsWith('chrome '))
        ?.slice(7) ?? '{}',
    );
    expect(chrome.args.some((a: string) => a.startsWith(`--pack-extension-key=${tmp}`))).toBe(true);
    expect(chrome.mode).toBe('600');
    expect(JSON.stringify(chrome.args)).not.toContain('PRIVATE KEY');
  });

  it('never shows the key, and deletes it and its folder', () => {
    const key = throwawayKey();
    const { stdout, stderr } = run(['2.0.1'], key);
    const body = key.split('\n')[1];
    expect(stdout + stderr).not.toContain(body);
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('clears the clipboard after signing', () => {
    run(['2.0.1'], throwawayKey());
    expect(log()).toContain('pbcopy');
  });

  it('refuses to run in CI, before asking for anything', () => {
    const { status, stderr } = run(['2.0.1'], throwawayKey(), { CI: 'true' });
    expect(status).toBe(1);
    expect(stderr).toContain('refusing to run in CI');
    expect(log()).toBe('');
  });

  it.each([[[]], [['2.0']], [['v2.0.1']], [['2.0.1', 'extra']]])('refuses arguments %j', (args) => {
    const { status, stderr } = run(args, throwawayKey());
    expect(status).toBe(1);
    expect(stderr).toContain('usage');
    expect(log()).toBe('');
  });

  it.each([
    ['empty input', ''],
    ['a public key', '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n'],
    [
      'an encrypted key',
      '-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----\n',
    ],
    ['a key cut short', '-----BEGIN PRIVATE KEY-----\nAAAA\n'],
    ['text after the key', '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\nmore\n'],
  ])('refuses %s without calling Chrome', (_, input) => {
    const { status, stderr } = run(['2.0.1'], input);
    expect(status).toBe(1);
    expect(stderr).toContain("that isn't a PEM private key");
    expect(log()).not.toContain('chrome ');
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('accepts a key pasted with Windows line endings', () => {
    const { status, stderr } = run(['2.0.1'], throwawayKey().replaceAll('\n', '\r\n'));
    expect(status, stderr).toBe(0);
  });

  it('refuses a release zip whose manifest names another version', () => {
    releaseZip('2.0.0');
    const { status, stderr } = run(['2.0.1'], throwawayKey());
    expect(status).toBe(1);
    expect(stderr).toContain('says version 2.0.0, not 2.0.1');
    expect(log()).not.toContain('chrome ');
  });

  it.each([
    ['Chrome fails', 'fail', "Chrome couldn't pack"],
    ['Chrome makes a new key', 'new-key', 'Chrome made a new key'],
    ['the .crx holds other files', 'extra-file', "doesn't hold exactly the release's files"],
  ])('writes no .crx when %s, and deletes the key', (_, mode, message) => {
    const { status, stderr } = run(['2.0.1'], throwawayKey(), { FAKE_CHROME: mode });
    expect(status).toBe(1);
    expect(stderr).toContain(message);
    expect(existsSync(join(root, 'auth-hi-2.0.1.crx'))).toBe(false);
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('refuses to overwrite a .crx that is already there', () => {
    writeFileSync(join(root, 'auth-hi-2.0.1.crx'), 'old');
    const { status, stderr } = run(['2.0.1'], throwawayKey());
    expect(status).toBe(1);
    expect(stderr).toContain('already exists');
    expect(readFileSync(join(root, 'auth-hi-2.0.1.crx'), 'utf8')).toBe('old');
  });
});
