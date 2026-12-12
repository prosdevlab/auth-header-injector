// End-to-end check of which requests get the header, in a real Chromium with the built extension loaded.
//
// Usage: pnpm build && pnpm test:e2e
//        node tests/e2e/matching.mjs <built extension folder>   (default: dist)
//
// A local server answers on both localhost and 127.0.0.1 and echoes back the Authorization header each
// request carried. Before 0.1.3 a rule's pattern matched anywhere in a URL, so a rule for localhost:<port>
// also fired on a 127.0.0.1 request that merely mentioned localhost:<port> in its query string, and a rule
// with a path tied with its site's rule.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const dist = resolve(process.argv[2] ?? 'dist');

const server = createServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><title>test</title>');
    return;
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ authorization: req.headers.authorization ?? null }));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const port = server.address().port;

const profile = mkdtempSync(join(tmpdir(), 'auth-hi-e2e-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});

const results = [];
const check = (ok, what) => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

const rule = (id, pattern, token) => ({
  id,
  pattern,
  token,
  scheme: 'Bearer',
  enabled: true,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

async function extensionId() {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return new URL(worker.url()).host;
}

/** Sends a message the way the side panel does, from one of the extension's own pages. */
async function send(id, message) {
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${id}/src/panel/index.html`);
  const reply = await panel.evaluate((m) => chrome.runtime.sendMessage(m), message);
  await panel.close();
  return reply;
}

/** The Authorization header a fetch to `path` carries, from a page on `origin`. */
async function headerFrom(origin, path) {
  const page = await context.newPage();
  await page.goto(`${origin}/`);
  await page.waitForTimeout(1500);
  const header = await page.evaluate(
    async (p) => (await (await fetch(p)).json()).authorization,
    path,
  );
  await page.close();
  return header;
}

const host = `localhost:${port}`;
const onHost = `http://localhost:${port}`;
const elsewhere = `http://127.0.0.1:${port}`;

try {
  const id = await extensionId();

  await send(id, { type: 'SET_RULES', data: [rule('site', host, 'site-token')] });
  check(
    (await headerFrom(onHost, '/echo')) === 'Bearer site-token',
    `a request to ${host} carries the header`,
  );
  check(
    (await headerFrom(elsewhere, `/echo?next=${host}`)) === null,
    `a request to another host that mentions ${host} in its query string does not`,
  );

  await send(id, {
    type: 'SET_RULES',
    data: [rule('site', host, 'site-token'), rule('path', `${host}/echo`, 'path-token')],
  });
  check(
    (await headerFrom(onHost, '/echo')) === 'Bearer path-token',
    'where a rule with a path and its site both match, the rule with the path wins',
  );
  check(
    (await headerFrom(onHost, '/other')) === 'Bearer site-token',
    "elsewhere on the site, the site's rule applies",
  );
} finally {
  await context.close();
  server.close();
  rmSync(profile, { recursive: true, force: true });
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
