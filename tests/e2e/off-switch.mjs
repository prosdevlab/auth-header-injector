// End-to-end check of the on/off switch, in a real Chromium with the built extension loaded.
//
// Usage: pnpm build && pnpm test:e2e
//        node tests/e2e/off-switch.mjs <built extension folder>   (default: dist)
//
// Needs Playwright's Chromium once: pnpm exec playwright install chromium
//
// A local server echoes back the Authorization header each request carried. The script drives the extension
// through the same messages the side panel sends, and checks the header after each step. The restart step quits
// the browser and starts it again on the same profile, so the extension's startup code runs, as it does when
// Chrome restarts the service worker. Before 0.1.2 that startup code turned the rules back on while the extension
// was off.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const dist = resolve(process.argv[2] ?? 'dist');
const TOKEN = 'test123';

const server = createServer((req, res) => {
  if (req.url === '/echo') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ authorization: req.headers.authorization ?? null }));
  } else {
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><title>test</title>');
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const port = server.address().port;
const origin = `http://localhost:${port}`;

const profile = mkdtempSync(join(tmpdir(), 'auth-hi-e2e-'));
const launch = () =>
  chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });

const results = [];
const check = (ok, what) => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

const rule = (token) => ({
  id: 'e2e',
  pattern: `localhost:${port}`,
  token,
  scheme: 'Bearer',
  enabled: true,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

let context = await launch();
let page;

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

async function openTestPage() {
  page = await context.newPage();
  await page.goto(`${origin}/`);
}

/** The Authorization header a fetch from the page carries, once the extension has updated its rules. */
async function headerNow() {
  await page.waitForTimeout(1500);
  return page.evaluate(async () => (await (await fetch('/echo')).json()).authorization);
}

try {
  let id = await extensionId();
  await openTestPage();

  await send(id, { type: 'SET_RULES', data: [rule(TOKEN)] });
  check((await headerNow()) === `Bearer ${TOKEN}`, 'on: the request carries the header');

  await send(id, { type: 'SET_ENABLED', data: false });
  check((await headerNow()) === null, 'off: the header is gone');

  await context.close();
  context = await launch();
  id = await extensionId();
  await openTestPage();
  const status = await send(id, { type: 'GET_ENABLED' });
  check(status?.data === false, 'after a restart, the switch still reads off');
  check((await headerNow()) === null, 'off, after the restart: still no header');

  await send(id, { type: 'SET_RULES', data: [rule('edited456')] });
  check((await headerNow()) === null, 'off, after a rule is saved: still no header');

  await send(id, { type: 'SET_ENABLED', data: true });
  check(
    (await headerNow()) === 'Bearer edited456',
    'on again: the header is back, with the edited token',
  );
} finally {
  await context.close();
  server.close();
  rmSync(profile, { recursive: true, force: true });
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
