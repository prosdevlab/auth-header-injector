// The Chrome Web Store images, made from the built extension: `pnpm store:images` writes them to store/.
//
// Each screenshot is a real page on the left, showing the Authorization header its server received, and
// the real side panel on the right. The pages are served here, under example.com names that Chromium
// resolves to this computer, so the data is made up but every header is one Auth HI! really added.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type BrowserContext, test as base, chromium, type Page } from '@playwright/test';
import sharp from 'sharp';
import type { RuleInput } from '../../src/background/changes';
import { ICON_PATHS } from '../../src/components/ui/icon-paths';
import { SCREENSHOT } from './sizes';

const ROOT = resolve(import.meta.dirname, '../..');
const EXTENSION = join(ROOT, 'dist');
const OUT = join(ROOT, 'store');
const TOKENS = readFileSync(join(ROOT, 'src/shared/styles/tokens.css'), 'utf8');

/** The side panel's width in the shots: Chrome's default. */
const PANEL_WIDTH = 360;
const PAGE_WIDTH = SCREENSHOT.width - PANEL_WIDTH - 1;

type Scheme = 'light' | 'dark';

/** A colour role from tokens.css, such as `outline-variant`, in light or dark. */
function role(name: string, scheme: Scheme): string {
  const darkAt = TOKENS.indexOf('@media (prefers-color-scheme: dark)');
  const block = scheme === 'light' ? TOKENS.slice(0, darkAt) : TOKENS.slice(darkAt);
  const match = new RegExp(`--md-${name}:\\s*(#[0-9a-f]{6});`).exec(block);
  if (!match?.[1]) throw new Error(`No colour role ${name} in tokens.css`);
  return match[1];
}

/** The toolbar tile's blue, from the script that draws the icons. */
const TILE = /const ON = '(#[0-9A-Fa-f]{6})'/.exec(
  readFileSync(join(ROOT, 'scripts/make-icons.mjs'), 'utf8'),
)?.[1];

/** Made-up rules, as the panel sends them. The tokens are obviously fake. */
const RULES: RuleInput[] = [
  {
    id: 'staging',
    label: 'Staging API',
    site: 'staging.example.com',
    scheme: 'Bearer',
    token: 'example-staging-token-7f3a',
    enabled: true,
  },
  {
    id: 'admin',
    label: 'Staging admin',
    site: 'staging.example.com',
    path: '/admin',
    scheme: 'Basic',
    username: 'admin',
    token: 'example-password',
    enabled: true,
  },
  {
    id: 'local',
    label: 'Local dev',
    site: 'localhost:3000',
    scheme: 'Raw',
    token: 'Token example-local-91c2',
    enabled: true,
  },
];

/** A small app page that calls its own API and shows the Authorization header the server received. */
const APP_PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Example app</title>
<style>
${TOKENS}
body { margin: 0; padding: 48px 56px; background: var(--md-surface); color: var(--md-on-surface);
  font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
h1 { margin: 0 0 4px; font-size: 28px; font-weight: 500; }
.host { margin: 0 0 32px; color: var(--md-on-surface-variant); }
.card { max-width: 560px; padding: 24px; border-radius: 12px; background: var(--md-surface-container); }
.label { margin: 0 0 4px; font-size: 13px; color: var(--md-on-surface-variant); }
code { font: 15px ui-monospace, 'SF Mono', Menlo, monospace; }
.value { margin: 0 0 20px; }
.value:last-child { margin: 0; }
.none { color: var(--md-on-surface-variant); }
</style>
<h1>Example app</h1>
<p class="host"></p>
<div class="card">
  <p class="label">Request</p>
  <p class="value"><code>GET /api/me</code></p>
  <p class="label">Authorization header the server received</p>
  <p class="value" id="header">…</p>
</div>
<script type="module">
document.querySelector('.host').textContent = location.host;
const { authorization } = await (await fetch('/api/me')).json();
const shown = document.getElementById('header');
if (authorization) {
  // The scheme and the last four characters, as the panel shows a token.
  const [scheme, ...rest] = authorization.split(' ');
  const secret = rest.join(' ');
  shown.innerHTML = '<code></code>';
  shown.firstChild.textContent = scheme + ' ••••' + secret.slice(-4);
} else {
  shown.className = 'value none';
  shown.textContent = 'None';
}
document.body.dataset.loaded = 'true';
</script>`;

/** The small promo tile: the key tile, the name and the tagline. */
const PROMO_TILE = `<!doctype html>
<meta charset="utf-8">
<style>
${TOKENS}
body { margin: 0; }
.tile { width: 440px; height: 280px; box-sizing: border-box; padding: 32px; display: flex;
  flex-direction: column; justify-content: space-between; background: var(--md-surface-container);
  color: var(--md-on-surface); font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
.name { display: flex; align-items: center; gap: 14px; font-size: 26px; font-weight: 600; }
p { margin: 0; max-width: 340px; font-size: 22px; line-height: 1.25; font-weight: 600; }
</style>
<div class="tile">
  <div class="name">
    <svg width="56" height="56" viewBox="0 0 128 128" aria-hidden="true">
      <rect width="128" height="128" rx="28" fill="${TILE}"/>
      <svg x="16" y="16" width="96" height="96" viewBox="0 -960 960 960">
        <path fill="#FFFFFF" d="${ICON_PATHS.key}"/>
      </svg>
    </svg>
    Auth HI!
  </div>
  <p>Your auth header, on the requests you choose.</p>
</div>`;

interface Session {
  /** Opens `url` in a tab as wide as the page side of a shot. */
  page(url: string): Promise<Page>;
  /** Opens the side panel's page, as tall as a shot. */
  panel(): Promise<Page>;
  /** Adds the rules, one message at a time, as the panel does. */
  add(rules: RuleInput[]): Promise<void>;
}

const test = base.extend<{ session: (scheme: Scheme) => Promise<Session> }, { port: number }>({
  port: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern
    async ({}, use) => {
      const server = createServer((req, res) => {
        if (req.url === '/api/me') {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ authorization: req.headers.authorization ?? null }));
          return;
        }
        res.setHeader('content-type', 'text/html');
        res.end(APP_PAGE);
      });
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      await use((server.address() as AddressInfo).port);
      server.close();
    },
    { scope: 'worker' },
  ],

  session: async ({ port }, use) => {
    const contexts: BrowserContext[] = [];
    const profiles: string[] = [];
    await use(async (scheme) => {
      const profile = mkdtempSync(join(tmpdir(), 'auth-hi-store-'));
      profiles.push(profile);
      const context = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: true,
        colorScheme: scheme,
        args: [
          `--disable-extensions-except=${EXTENSION}`,
          `--load-extension=${EXTENSION}`,
          // Made-up names, served by this test's own server.
          `--host-resolver-rules=MAP *.example.com 127.0.0.1:${port}`,
        ],
      });
      contexts.push(context);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const panelUrl = `chrome-extension://${new URL(worker.url()).host}/src/panel/index.html`;
      const open = async (url: string, width: number) => {
        const page = await context.newPage();
        await page.setViewportSize({ width, height: SCREENSHOT.height });
        await page.goto(url);
        return page;
      };
      return {
        page: (url) => open(url, PAGE_WIDTH),
        panel: () => open(panelUrl, PANEL_WIDTH),
        async add(rules) {
          const panel = await open(panelUrl, PANEL_WIDTH);
          for (const data of rules) {
            const reply = await panel.evaluate(
              (d) => chrome.runtime.sendMessage({ type: 'ADD_RULE', data: d }),
              data,
            );
            if (!reply.success) throw new Error(`Rule ${data.id}: ${reply.error}`);
          }
          await panel.close();
        },
      };
    });
    for (const context of contexts) await context.close();
    for (const profile of profiles) rmSync(profile, { recursive: true, force: true });
  },
});
const { expect } = test;

/** Loads the app page and waits until it shows what its server received. */
async function appPage(session: Session, host: string, header: RegExp): Promise<Page> {
  const page = await session.page(`http://${host}/`);
  await expect(page.locator('body[data-loaded]')).toBeAttached();
  await expect(page.locator('#header')).toHaveText(header);
  return page;
}

/** Writes one screenshot: the page on the left, a divider, the panel on the right. */
async function shot(file: string, page: Page, panel: Page, scheme: Scheme) {
  const [left, right] = [await page.screenshot(), await panel.screenshot()];
  await sharp({
    create: { ...SCREENSHOT, channels: 3, background: role('outline-variant', scheme) },
  })
    .composite([
      { input: left, left: 0, top: 0 },
      { input: right, left: PAGE_WIDTH + 1, top: 0 },
    ])
    .png()
    .toFile(join(OUT, file));
}

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

test('icon and promo tile', async ({ browser }) => {
  copyFileSync(join(ROOT, 'src/icons/icon-128.png'), join(OUT, 'icon-128.png'));
  const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
  await page.setContent(PROMO_TILE);
  await page.screenshot({ path: join(OUT, 'promo-tile.png') });
});

test('1: This page, light', async ({ session }) => {
  const s = await session('light');
  await s.add(RULES);
  const page = await appPage(s, 'staging.example.com', /^Bearer ••••7f3a$/);
  const panel = await s.panel();
  // The panel follows the tab in front; Refresh asks Chrome what it applied there.
  await page.bringToFront();
  const thisPage = panel.getByRole('region', { name: 'This page' });
  await thisPage.getByRole('button', { name: 'Refresh' }).click();
  await expect(thisPage).toContainText('Staging API');
  await shot('1-this-page-light.png', page, panel, 'light');
});

test('2: the rule sheet, light', async ({ session }) => {
  const s = await session('light');
  await s.add(RULES);
  const page = await appPage(s, 'api.example.com', /^None$/);
  const panel = await s.panel();
  await panel.getByRole('button', { name: 'Add rule' }).first().click();
  const sheet = panel.getByRole('dialog', { name: 'Add rule' });
  await sheet.getByLabel('Site that receives the token').fill('api.example.com');
  await sheet.getByLabel('Token', { exact: true }).fill('example-partner-token-c41e');
  await sheet.getByLabel('Name').fill('Partner API');
  // Filling the name scrolled the sheet; the shot shows it from the site down.
  await sheet.getByLabel('Name').blur();
  await sheet.evaluate((dialog) => {
    for (const el of [dialog, ...dialog.querySelectorAll('*')]) el.scrollTop = 0;
  });
  // No hover left on a control under the pointer.
  await panel.mouse.move(PANEL_WIDTH - 1, 1);
  await shot('2-rule-sheet-light.png', page, panel, 'light');
});

test('3: Off, dark', async ({ session }) => {
  const s = await session('dark');
  await s.add(RULES);
  const panel = await s.panel();
  const toggle = panel.getByRole('switch', { name: 'Auth HI!' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(panel.getByText('No headers are being added')).toBeVisible();
  // The switch is off: the page's request goes without a header.
  await expect
    .poll(async () => {
      const page = await s.page('http://staging.example.com/');
      await expect(page.locator('body[data-loaded]')).toBeAttached();
      const text = await page.locator('#header').textContent();
      await page.close();
      return text;
    })
    .toBe('None');
  const page = await appPage(s, 'staging.example.com', /^None$/);
  await shot('3-off-dark.png', page, panel, 'dark');
});

test('4: first run, dark', async ({ session }) => {
  const s = await session('dark');
  const page = await appPage(s, 'staging.example.com', /^None$/);
  const panel = await s.panel();
  await expect(
    panel.getByRole('heading', { name: 'Add your token to the requests you choose' }),
  ).toBeVisible();
  await shot('4-first-run-dark.png', page, panel, 'dark');
});
