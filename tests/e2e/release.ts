// A released build of the extension, as users installed it: the zip from its GitHub release, checked
// against a pinned SHA-256 and unpacked once into node_modules/.cache.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RELEASES: Record<string, string> = {
  '0.1.3': '69d1442e0af93fb9435d59d7f73a98d8d946def67a63a0f464ae97df81dd55fa',
  '2.0.0': 'c0bc06eb0a039ce0818838038c115186a37fab0d1a048ad02e69b07538566bc7',
  '2.0.1': '1ca46ca4a1ad69c927e9f94757d59b3bb44b6cb0e177ec2d8de21eb1cfa026a3',
  '2.1.0': '17fcbbdcd7a1b50110c67737f293e8721b36186439c3dc43cb9dbe1f13193244',
};

/** The unpacked folder of a released version, downloaded on first use. */
export async function releasedBuild(version: string): Promise<string> {
  const sha256 = RELEASES[version];
  if (!sha256) throw new Error(`No pinned checksum for release ${version}`);
  const folder = resolve('node_modules/.cache/auth-hi-e2e', version);
  if (existsSync(join(folder, 'manifest.json'))) return folder;

  const url = `https://github.com/prosdevlab/auth-header-injector/releases/download/v${version}/auth-hi-${version}.zip`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Downloading ${url}: HTTP ${response.status}`);
  const zip = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(zip).digest('hex');
  if (actual !== sha256) throw new Error(`Release ${version} has SHA-256 ${actual}, not ${sha256}`);

  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const file = `${folder}.zip`;
  writeFileSync(file, zip);
  execFileSync('unzip', ['-q', file, '-d', folder]);
  rmSync(file);
  return folder;
}
