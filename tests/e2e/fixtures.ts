// The built extension in Playwright's Chromium (or Edge, with AUTH_HI_CHANNEL=msedge), and a local server
// that echoes back the Authorization header each request carried.
// Pattern from https://playwright.dev/docs/chrome-extensions.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type BrowserContext,
  test as base,
  chromium,
  type Page,
  type Worker,
} from '@playwright/test';
import type { RuleChange, RuleInput } from '../../src/background/changes';
import { whereOf } from '../../src/background/rules';
import type { AuthRule } from '../../src/shared/types';
import { releasedBuild } from './release';

/** The built extension to test: `dist` by default, or an unpacked release zip (RELEASING.md). */
export const EXTENSION = resolve(process.env.AUTH_HI_EXTENSION ?? 'dist');

/** The browsers the suite runs in: Playwright's Chromium, or the installed Microsoft Edge. */
const CHANNELS = ['chromium', 'msedge'] as const;

/** The browser to test in: `chromium` by default, or `msedge` (RELEASING.md). Anything else is refused. */
export const channelOf = (value: string | undefined): (typeof CHANNELS)[number] => {
  const channel = value ?? 'chromium';
  const known = CHANNELS.find((c) => c === channel);
  if (!known) throw new Error(`AUTH_HI_CHANNEL is "${channel}": use ${CHANNELS.join(' or ')}`);
  return known;
};

const CHANNEL = channelOf(process.env.AUTH_HI_CHANNEL);

/** How long the extension gets to apply a change before a check that expects no header. */
const SETTLE_MS = 1500;

type Message =
  | RuleChange
  | { type: 'SET_ENABLED'; data: boolean }
  | { type: 'GET_ENABLED' }
  | { type: 'GET_RULES' }
  | { type: 'IMPORT_RULES'; data: { text: string } }
  | { type: 'GET_MATCHED'; data: { tabId: number } };

type Area = 'local' | 'sync';

/** One request the echo server received, newest last. */
export interface Received {
  path: string;
  method: string;
  /** The Host header: `localhost:<port>` or `127.0.0.1:<port>`. */
  host: string;
  authorization: string | null;
  /** `X-API-Key`, for rules that name their header. */
  apiKey: string | null;
  /** `Sec-Purpose` (or `Purpose`) for a prefetch or prerender. */
  purpose: string | string[] | null;
}

const received: Received[] = [];

/** The requests the echo server has received, oldest first; `clearReceived` empties the log. */
export const requestsReceived = (): Received[] => [...received];
export const clearReceived = (): void => {
  received.length = 0;
};

interface Served {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
}

const html = (body: string): Served => ({
  headers: { 'content-type': 'text/html' },
  body: `<!doctype html><title>test</title>${body}`,
});

/**
 * The echo server's pages, for page loads: everything else answers with the headers it received, as JSON.
 * - `/`, `/page/*`: a page.
 * - `/form?action=…`: a form that POSTs (or GETs, with `method=get`) to `action`, submitted by `#go`; with
 *   `target=…`, into a frame of that name on the page.
 * - `/frame?src=…`: a page framing `src`.
 * - `/link?href=…`: a page with a link `#go` to `href`.
 * - `/redirect?to=…`: a 302 to `to`.
 * - `/sw/register`, `/sw/worker.js`: a service worker over `/sw/`, answering pages with `fetch(e.request)`.
 * - `/speculate?prefetch=…&prerender=…`: speculation rules for those addresses.
 */
function pageFor(url: URL): Served | undefined {
  const q = (name: string) => url.searchParams.get(name) ?? '';
  const attr = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  switch (url.pathname) {
    case '/':
      return html('');
    case '/form':
      return html(
        `<form method="${q('method') || 'post'}" action="${attr(q('action'))}"${q('target') ? ` target="${attr(q('target'))}"` : ''}><input name="a" value="1"><button id="go">Go</button></form>${q('target') ? `<iframe name="${attr(q('target'))}"></iframe>` : ''}`,
      );
    case '/frame':
      return html(`<iframe id="framed" src="${attr(q('src'))}"></iframe>`);
    case '/link':
      return html(`<a id="go" href="${attr(q('href'))}">Go</a>`);
    case '/redirect':
      return { status: 302, headers: { location: q('to') } };
    case '/sw/register':
      return html(
        `<script>navigator.serviceWorker.register('/sw/worker.js', { scope: '/sw/' }).then(() => navigator.serviceWorker.ready).then(() => { document.title = 'ready'; });</script>`,
      );
    case '/sw/worker.js':
      return {
        headers: { 'content-type': 'text/javascript' },
        body: `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => { if (e.request.mode === 'navigate') e.respondWith(fetch(e.request)); });`,
      };
    case '/speculate': {
      const rules = {
        ...(q('prefetch') ? { prefetch: [{ source: 'list', urls: [q('prefetch')] }] } : {}),
        ...(q('prerender') ? { prerender: [{ source: 'list', urls: [q('prerender')] }] } : {}),
      };
      return html(`<script type="speculationrules">${JSON.stringify(rules)}</script>`);
    }
    default:
      return url.pathname.startsWith('/page/') || url.pathname.startsWith('/sw/')
        ? html(url.pathname)
        : undefined;
  }
}

export interface Extension {
  /** Sends a message the way the side panel does, from one of the extension's own pages. */
  send(message: Message): Promise<{ success: boolean; data?: unknown }>;
  /** Adds each rule, one ADD_RULE message at a time, from one panel page. Returns the last reply. */
  add(...rules: RuleInput[]): Promise<{ success: boolean; data?: unknown; error?: string }>;
  /** The Authorization header a fetch to `path` carries, from a page on `origin`. */
  header(origin: string, path?: string): Promise<string | null>;
  /** Every header a fetch to each path carries, from one page on `origin`, lowercased by name. */
  headers(origin: string, paths: string[]): Promise<Record<string, string>[]>;
  /**
   * Opens a tab on `origin`, fetches `path` there, then asks the worker with GET_MATCHED which rules
   * Chrome applied on that tab, while it is still open.
   */
  matched(origin: string, path?: string): Promise<{ success: boolean; data?: unknown }>;
  /** Opens `url` in a new tab, in front. */
  page(url: string): Promise<Page>;
  /** Opens the side panel's page in a tab `width` pixels wide. Close it when done. */
  openPanel(width?: number): Promise<Page>;
  /** Quits the browser and starts it again on the same profile: the extension's startup code runs again. */
  restart(): Promise<void>;
  /** Waits for the extension to apply a change, before checking that something did not happen. */
  settle(): Promise<void>;
  /** Reads the extension's own storage, from its service worker. */
  read(area: Area, keys: string[]): Promise<Record<string, unknown>>;
  /** Writes the extension's own storage, from its service worker. */
  write(area: Area, items: Record<string, unknown>): Promise<void>;
  /**
   * Quits the browser, replaces the loaded extension's files with this build's, and starts it again on
   * the same profile: an update that keeps the extension's id and its storage. Needs `startFrom`.
   */
  update(): Promise<void>;
  /**
   * After `update()`: quits the browser, puts `startFrom`'s files back under a higher version, and starts
   * it again on the same profile, as the store's rollback republishes the previous version.
   */
  rollBack(): Promise<void>;
}

interface Options {
  /** A released version to install first, such as '0.1.3', instead of this build. */
  startFrom: string | undefined;
}

/** A Bearer rule as the panel sends it, from a pattern: its site and path, or a raw filter. */
export const rule = (id: string, pattern: string, token: string): RuleInput => ({
  id,
  ...whereOf(pattern),
  token,
  scheme: 'Bearer',
  enabled: true,
});

/** A rule as 0.1.x stored it in sync. */
export const v1Rule = (id: string, pattern: string, token: string): AuthRule => ({
  id,
  pattern,
  token,
  scheme: 'Bearer',
  enabled: true,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

export const test = base.extend<{ extension: Extension } & Options, { echoPort: number }>({
  startFrom: [undefined, { option: true }],

  echoPort: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern
    async ({}, use) => {
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://echo');
        received.push({
          path: url.pathname,
          method: req.method ?? 'GET',
          host: req.headers.host ?? '',
          authorization: req.headers.authorization ?? null,
          apiKey: (req.headers['x-api-key'] as string | undefined) ?? null,
          purpose: req.headers['sec-purpose'] ?? req.headers.purpose ?? null,
        });
        const page = pageFor(url);
        if (page) {
          if (page.status) res.statusCode = page.status;
          for (const [name, value] of Object.entries(page.headers ?? {}))
            res.setHeader(name, value);
          res.end(page.body ?? '');
          return;
        }
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            authorization: req.headers.authorization ?? null,
            headers: req.headers,
          }),
        );
      });
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      await use((server.address() as AddressInfo).port);
      server.close();
    },
    { scope: 'worker' },
  ],

  extension: async ({ startFrom }, use, testInfo) => {
    const profile = mkdtempSync(join(tmpdir(), 'auth-hi-e2e-'));
    // The folder Chrome loads. Starting from a release, it is a copy, so that an update can swap its files
    // in place: an unpacked extension's id comes from its folder.
    const loaded = startFrom ? mkdtempSync(join(tmpdir(), 'auth-hi-extension-')) : EXTENSION;
    if (startFrom) cpSync(await releasedBuild(startFrom), loaded, { recursive: true });
    let sessions = 0;
    let context: BrowserContext;
    let worker: Worker;
    let id = '';

    const launch = async () => {
      context = await chromium.launchPersistentContext(profile, {
        channel: CHANNEL,
        headless: true,
        args: [`--disable-extensions-except=${loaded}`, `--load-extension=${loaded}`],
      });
      await context.tracing.start({ screenshots: true, snapshots: true });
      worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      id = new URL(worker.url()).host;
    };
    // Each browser session leaves a trace; the config keeps them only for failed tests.
    const close = async () => {
      sessions += 1;
      await context.tracing.stop({ path: testInfo.outputPath(`trace-${sessions}.zip`) });
      await context.close();
    };

    /** Runs `fn` with one of the extension's own pages open, as the side panel would be. */
    const inPanel = async <R>(fn: (panel: Page) => Promise<R>): Promise<R> => {
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${id}/src/panel/index.html`);
      const result = await fn(panel);
      await panel.close();
      return result;
    };

    await launch();
    await use({
      send: (message) =>
        inPanel((panel) => panel.evaluate((m) => chrome.runtime.sendMessage(m), message)),
      add: (...rules) =>
        inPanel((panel) =>
          panel.evaluate(async (all) => {
            let reply = { success: true };
            for (const data of all) {
              reply = await chrome.runtime.sendMessage({ type: 'ADD_RULE', data });
              if (!reply.success) break;
            }
            return reply;
          }, rules),
        ),
      async page(url) {
        const page = await context.newPage();
        await page.goto(url);
        return page;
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
      async headers(origin, paths) {
        const page = await context.newPage();
        await page.goto(`${origin}/`);
        const all = await page.evaluate(
          (ps) => Promise.all(ps.map(async (p) => (await (await fetch(p)).json()).headers)),
          paths,
        );
        await page.close();
        return all;
      },
      async matched(origin, path = '/echo') {
        const page = await context.newPage();
        await page.goto(`${origin}/`);
        await page.evaluate(async (p) => (await fetch(p)).text(), path);
        const reply = await inPanel((panel) =>
          panel.evaluate(async (url) => {
            const [tab] = await chrome.tabs.query({ url: `${url}/*` });
            return chrome.runtime.sendMessage({ type: 'GET_MATCHED', data: { tabId: tab?.id } });
          }, origin),
        );
        await page.close();
        return reply;
      },
      async openPanel(width = 360) {
        const panel = await context.newPage();
        await panel.setViewportSize({ width, height: 700 });
        await panel.goto(`chrome-extension://${id}/src/panel/index.html`);
        return panel;
      },
      async restart() {
        await close();
        await launch();
      },
      async settle() {
        await new Promise((done) => setTimeout(done, SETTLE_MS));
      },
      // Through the service worker, not the panel: opening a 0.1.x panel rewrites its rules.
      read: (area, keys) =>
        worker.evaluate(([a, k]) => chrome.storage[a].get(k), [area, keys] as const),
      write: (area, items) =>
        worker.evaluate(([a, i]) => chrome.storage[a].set(i), [area, items] as const),
      async update() {
        if (!startFrom) throw new Error('update() needs a test that sets startFrom');
        await close();
        rmSync(loaded, { recursive: true, force: true });
        cpSync(EXTENSION, loaded, { recursive: true });
        // A store update registers the new service worker. Chrome keeps running the registered one for an
        // unpacked extension whose files changed, so the registrations go; storage and applied rules stay.
        rmSync(join(profile, 'Default', 'Service Worker'), { recursive: true, force: true });
        // A store update always carries a higher version. Until release, this build has the old number.
        const manifest = join(loaded, 'manifest.json');
        const parsed = JSON.parse(readFileSync(manifest, 'utf8'));
        if (parsed.version === startFrom) parsed.version = `${startFrom}.1`;
        writeFileSync(manifest, JSON.stringify(parsed));
        await launch();
      },
      async rollBack() {
        if (!startFrom) throw new Error('rollBack() needs a test that sets startFrom');
        const manifest = join(loaded, 'manifest.json');
        const current: string = JSON.parse(readFileSync(manifest, 'utf8')).version;
        await close();
        rmSync(loaded, { recursive: true, force: true });
        cpSync(await releasedBuild(startFrom), loaded, { recursive: true });
        rmSync(join(profile, 'Default', 'Service Worker'), { recursive: true, force: true });
        // The store republishes the old code under a version above the current one. Chrome reads at most
        // four parts: 2.2.0 goes to 2.2.0.1, and 2.1.0.1 (this build before its release) to 2.1.0.2.
        const parts = current.split('.').map(Number);
        if (parts.length < 4) parts.push(1);
        else parts[3] = (parts[3] ?? 0) + 1;
        const parsed = JSON.parse(readFileSync(manifest, 'utf8'));
        parsed.version = parts.join('.');
        writeFileSync(manifest, JSON.stringify(parsed));
        await launch();
      },
    });
    await close();
    rmSync(profile, { recursive: true, force: true });
    if (startFrom) rmSync(loaded, { recursive: true, force: true });
  },
});

export const expect = test.expect;
