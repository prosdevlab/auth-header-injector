// The built extension in Playwright's Chromium, and a local server that echoes back the Authorization
// header each request carried. Pattern from https://playwright.dev/docs/chrome-extensions.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type BrowserContext, test as base, chromium } from '@playwright/test';
import type { AuthRule } from '../../src/shared/types';

/** The built extension to test: `dist` by default, or an unpacked release zip (RELEASING.md). */
const EXTENSION = resolve(process.env.AUTH_HI_EXTENSION ?? 'dist');

/** How long the extension gets to apply a change before a check that expects no header. */
const SETTLE_MS = 1500;

type Message =
  | { type: 'SET_RULES'; data: AuthRule[] }
  | { type: 'SET_ENABLED'; data: boolean }
  | { type: 'GET_ENABLED' };

export interface Extension {
  /** Sends a message the way the side panel does, from one of the extension's own pages. */
  send(message: Message): Promise<{ success: boolean; data?: unknown }>;
  /** The Authorization header a fetch to `path` carries, from a page on `origin`. */
  header(origin: string, path?: string): Promise<string | null>;
  /** Quits the browser and starts it again on the same profile: the extension's startup code runs again. */
  restart(): Promise<void>;
  /** Waits for the extension to apply a change, before checking that something did not happen. */
  settle(): Promise<void>;
}

export const rule = (id: string, pattern: string, token: string): AuthRule => ({
  id,
  pattern,
  token,
  scheme: 'Bearer',
  enabled: true,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

export const test = base.extend<{ extension: Extension }, { echoPort: number }>({
  echoPort: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern
    async ({}, use) => {
      const server = createServer((req, res) => {
        if (req.url === '/') {
          res.setHeader('content-type', 'text/html');
          res.end('<!doctype html><title>test</title>');
          return;
        }
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ authorization: req.headers.authorization ?? null }));
      });
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      await use((server.address() as AddressInfo).port);
      server.close();
    },
    { scope: 'worker' },
  ],

  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern
  extension: async ({}, use, testInfo) => {
    const profile = mkdtempSync(join(tmpdir(), 'auth-hi-e2e-'));
    let sessions = 0;
    let context: BrowserContext;
    let id = '';

    const launch = async () => {
      context = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: true,
        args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
      });
      await context.tracing.start({ screenshots: true, snapshots: true });
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      id = new URL(worker.url()).host;
    };
    // Each browser session leaves a trace; the config keeps them only for failed tests.
    const close = async () => {
      sessions += 1;
      await context.tracing.stop({ path: testInfo.outputPath(`trace-${sessions}.zip`) });
      await context.close();
    };

    await launch();
    await use({
      async send(message) {
        const panel = await context.newPage();
        await panel.goto(`chrome-extension://${id}/src/panel/index.html`);
        const reply = await panel.evaluate((m) => chrome.runtime.sendMessage(m), message);
        await panel.close();
        return reply;
      },
      async header(origin, path = '/echo') {
        const page = await context.newPage();
        await page.goto(`${origin}/`);
        const header = await page.evaluate(
          async (p): Promise<string | null> => (await (await fetch(p)).json()).authorization,
          path,
        );
        await page.close();
        return header;
      },
      async restart() {
        await close();
        await launch();
      },
      async settle() {
        await new Promise((done) => setTimeout(done, SETTLE_MS));
      },
    });
    await close();
    rmSync(profile, { recursive: true, force: true });
  },
});

export const expect = test.expect;
