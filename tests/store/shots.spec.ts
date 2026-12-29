// The Chrome Web Store images, made from the built extension: `pnpm store:images` writes them to store/.
//
// Each screenshot is a real page on the left, listing the Authorization header its server received for
// each request (or, for export, what the saved file holds), and the real side panel on the right. The pages are served here, under example.com names
// that Chromium resolves to this computer, so the data is made up but every header is one Auth HI! really
// added.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type Browser,
  type BrowserContext,
  test as base,
  chromium,
  type Page,
} from '@playwright/test';
import sharp from 'sharp';
import type { RuleInput } from '../../src/background/changes';
import { conditionOf } from '../../src/background/rules';
import { covers } from '../../src/background/utils/filters';
import { ICON_PATHS } from '../../src/components/ui/icon-paths';
import { SCREENSHOT } from './sizes';

const ROOT = resolve(import.meta.dirname, '../..');
const EXTENSION = join(ROOT, 'dist');
const OUT = join(ROOT, 'store');
const TOKENS = readFileSync(join(ROOT, 'src/shared/styles/tokens.css'), 'utf8');

/** The side panel's width: Chrome's default. */
const PANEL_WIDTH = 360;
/** The panel is drawn at 1.5×, so it can be read in the store's carousel, which shows shots at half size. */
const PANEL_SCALE = 1.5;
const PANEL_PIXELS = PANEL_WIDTH * PANEL_SCALE;
/** The caption's side of a shot, left of a 1px divider. */
const CAPTION_WIDTH = SCREENSHOT.width - PANEL_PIXELS - 1;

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

/** What the app page requests, in order: its script, then three calls to its API. */
const REQUESTS = ['/static/app.js', '/api/me', '/api/projects', '/admin/users'] as const;

/**
 * A small app page, drawn like DevTools' Network panel: each request the page made, and the Authorization
 * header the server received for it, masked to its last four characters. Every value is real: the API
 * echoes the header it got, and the script carries the header its own request got.
 */
const APP_PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Example app</title>
<style>
${TOKENS}
body { margin: 0; background: var(--md-surface); color: var(--md-on-surface);
  font: 13px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
.bar { display: flex; align-items: baseline; gap: 12px; padding: 10px 16px;
  border-bottom: 1px solid var(--md-outline-variant); background: var(--md-surface-container); }
.bar strong { font-weight: 600; }
.bar span { color: var(--md-on-surface-variant); }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 7px 16px; text-align: left; border-bottom: 1px solid var(--md-outline-variant);
  white-space: nowrap; }
th { font-weight: 500; color: var(--md-on-surface-variant); background: var(--md-surface-container-low); }
td:first-child, td.auth { font-family: ui-monospace, 'SF Mono', Menlo, monospace; }
td.none { color: var(--md-on-surface-variant); }
</style>
<div class="bar"><strong>Network</strong><span id="host"></span></div>
<table>
  <thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Authorization the server received</th></tr></thead>
  <tbody></tbody>
</table>
<script src="/static/app.js"></script>
<script type="module">
document.getElementById('host').textContent = location.host;
/** The scheme and the last four characters, as the panel shows a token. */
const masked = (header) => {
  if (!header) return null;
  const [scheme, ...rest] = header.split(' ');
  return scheme + ' ••••' + rest.join(' ').slice(-4);
};
const status = (path) =>
  performance.getEntriesByName(new URL(path, location.href).href)[0]?.responseStatus ?? '';
const rows = [{ path: '/static/app.js', type: 'script', header: window.scriptAuthorization }];
for (const path of ${JSON.stringify(REQUESTS.slice(1))}) {
  const { authorization } = await (await fetch(path)).json();
  rows.push({ path, type: 'fetch', header: authorization });
}
const body = document.querySelector('tbody');
for (const { path, type, header } of rows) {
  const row = body.insertRow();
  row.dataset.path = path;
  for (const text of [path, type, String(status(path))]) row.insertCell().textContent = text;
  const auth = row.insertCell();
  auth.className = header ? 'auth' : 'none';
  auth.textContent = masked(header) ?? 'None';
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
  /** Opens `url` in a tab. */
  page(url: string): Promise<Page>;
  /** Opens the side panel's page, as tall as a shot once scaled. */
  panel(): Promise<Page>;
  /** Adds the rules, one message at a time, as the panel does. */
  add(rules: RuleInput[]): Promise<void>;
  /** Makes "This page" show 9:41 AM for each rule Chrome applied, whenever the shot is taken. */
  fixMatchedTimes(): Promise<void>;
}

const test = base.extend<{ session: (scheme: Scheme) => Promise<Session> }, { port: number }>({
  port: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern
    async ({}, use) => {
      const server = createServer((req, res) => {
        const authorization = req.headers.authorization ?? null;
        if (req.url === '/static/app.js') {
          res.setHeader('content-type', 'text/javascript');
          res.end(`window.scriptAuthorization = ${JSON.stringify(authorization)};`);
          return;
        }
        if (req.url?.startsWith('/api/') || req.url?.startsWith('/admin/')) {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ authorization }));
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
        deviceScaleFactor: PANEL_SCALE,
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
      const open = async (url: string) => {
        const page = await context.newPage();
        await page.setViewportSize({
          width: PANEL_WIDTH,
          height: Math.ceil(SCREENSHOT.height / PANEL_SCALE),
        });
        await page.goto(url);
        return page;
      };
      return {
        page: (url) => open(url),
        panel: () => open(panelUrl),
        // Chrome stamps each applied rule with the real time, which "This page" shows. The shot reads it as
        // 9:41 AM today, in the browser's time zone, so every run draws the same panel.
        async fixMatchedTimes() {
          await worker.evaluate(() => {
            const dnr = chrome.declarativeNetRequest;
            const real = dnr.getMatchedRules.bind(dnr);
            const at = new Date().setHours(9, 41, 0, 0);
            dnr.getMatchedRules = (async (
              filter: chrome.declarativeNetRequest.MatchedRulesFilter,
            ) => {
              const answer = await real(filter);
              return {
                ...answer,
                rulesMatchedInfo: answer.rulesMatchedInfo.map((info) => ({
                  ...info,
                  timeStamp: at,
                })),
              };
            }) as typeof dnr.getMatchedRules;
          });
        },
        async add(rules) {
          const panel = await open(panelUrl);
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

/** What the server received for each request, as the page shows it. */
type Received = Record<(typeof REQUESTS)[number], string>;

const NONE: Received = {
  '/static/app.js': 'None',
  '/api/me': 'None',
  '/api/projects': 'None',
  '/admin/users': 'None',
};

/** The masked headers the app page reads from its server. */
async function received(page: Page): Promise<Received> {
  await expect(page.locator('body[data-loaded]')).toBeAttached();
  const entries = await page
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) => [(row as HTMLElement).dataset.path, row.lastElementChild?.textContent]),
    );
  return Object.fromEntries(entries) as Received;
}

/** Loads the app page and checks it shows what its server received. */
async function appPage(session: Session, host: string, expected: Received): Promise<Page> {
  const page = await session.page(`http://${host}/`);
  expect(await received(page)).toEqual(expected);
  return page;
}

/** What a shot says on its left: a headline, a line under it, and what backs it up, if anything. */
interface Caption {
  headline: string;
  line: string;
  /** A small box under the line: a title and rows of a label and a value. */
  proof?: { title: string; rows: [string, string][] };
}

/** Text as HTML shows it. */
const html = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
  );

/** The caption side of a shot, in the colour roles. */
const captionPage = ({ headline, line, proof }: Caption) => `<!doctype html>
<meta charset="utf-8">
<style>
${TOKENS}
body { margin: 0; height: 100vh; box-sizing: border-box; padding: 0 72px; display: flex;
  flex-direction: column; justify-content: center; gap: 20px; background: var(--md-surface-container);
  color: var(--md-on-surface); font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
h1 { margin: 0; font-size: 46px; line-height: 1.15; font-weight: 600; letter-spacing: -0.01em; }
p { margin: 0; font-size: 22px; line-height: 1.45; color: var(--md-on-surface-variant); max-width: 520px; }
.proof { margin-top: 20px; border-radius: 12px; background: var(--md-surface); padding: 16px 20px;
  max-width: 520px; font-size: 17px; }
.proof h2 { margin: 0 0 8px; font-size: 14px; font-weight: 500; color: var(--md-on-surface-variant); }
.row { display: flex; justify-content: space-between; gap: 24px; padding: 7px 0;
  border-top: 1px solid var(--md-outline-variant); }
.row span { font-family: ui-monospace, 'SF Mono', Menlo, monospace; }
.row .none { color: var(--md-on-surface-variant); font-family: inherit; }
</style>
<h1>${html(headline)}</h1>
<p>${html(line)}</p>
${
  proof
    ? `<div class="proof"><h2>${html(proof.title)}</h2>${proof.rows
        .map(
          ([label, value]) =>
            `<div class="row"><span>${html(label)}</span><span class="${value === 'None' ? 'none' : ''}">${html(value)}</span></div>`,
        )
        .join('')}</div>`
    : ''
}`;

/** Writes one screenshot: the caption on the left, a divider, the panel at 1.5× on the right. */
async function shot(file: string, browser: Browser, caption: Caption, panel: Page, scheme: Scheme) {
  const page = await browser.newPage({
    viewport: { width: CAPTION_WIDTH, height: SCREENSHOT.height },
    colorScheme: scheme,
  });
  await page.setContent(captionPage(caption));
  const left = await page.screenshot();
  await page.close();
  // Transitions finished, such as a switch's or a state layer's, so every run draws the same pixels.
  const right = await sharp(await panel.screenshot({ animations: 'disabled' }))
    .resize(PANEL_PIXELS, SCREENSHOT.height, { fit: 'cover', position: 'top' })
    .toBuffer();
  await sharp({
    create: { ...SCREENSHOT, channels: 3, background: role('outline-variant', scheme) },
  })
    .composite([
      { input: left, left: 0, top: 0 },
      { input: right, left: CAPTION_WIDTH + 1, top: 0 },
    ])
    // The store takes screenshots without an alpha channel; Chromium's have one.
    .removeAlpha()
    .png()
    .toFile(join(OUT, file));
}

/** The app page's requests that a caption lists, in its order: what the server received for each. */
const proofOf = (title: string, all: Received): Caption['proof'] => ({
  title,
  rows: (['/api/me', '/admin/users', '/static/app.js'] as const).map((path) => [path, all[path]]),
});

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

test('icon and promo tile', async ({ browser }) => {
  copyFileSync(join(ROOT, 'src/icons/icon-128.png'), join(OUT, 'icon-128.png'));
  const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
  await page.setContent(PROMO_TILE);
  await page.screenshot({ path: join(OUT, 'promo-tile.png') });
});

test('1: the rule sheet, light', async ({ session, browser }) => {
  const s = await session('light');
  await s.add(RULES);
  const panel = await s.panel();
  await panel.getByRole('button', { name: 'Add rule' }).first().click();
  const sheet = panel.getByRole('dialog', { name: 'Add rule' });
  await sheet.getByLabel('Site that receives the token').fill('api.example.com');
  // A Custom rule naming its header: any header, not only Authorization.
  await sheet.getByRole('group', { name: 'Kind of token' }).getByText('Custom').click();
  await sheet.getByRole('button', { name: 'X-API-Key' }).click();
  await sheet.getByLabel('Token', { exact: true }).fill('example-partner-key-c41e');
  await sheet.getByLabel('Name').fill('Partner API');
  // The shot shows the sheet from what the rule sends down: the page-load choice, the kind and the header.
  await sheet.getByLabel('Name').blur();
  await sheet
    .getByText('Sends', { exact: false })
    .first()
    .evaluate((el) => {
      el.closest('div')?.scrollIntoView({ block: 'start' });
    });
  // No hover left on a control under the pointer.
  await panel.mouse.move(PANEL_WIDTH - 1, 1);
  await expect(sheet).toContainText('api.example.com only');

  // What the rule being typed covers, as Chrome will match it.
  const typed = conditionOf({
    id: 'typed',
    chromeId: 1,
    site: 'api.example.com',
    exact: true,
    scheme: 'Raw',
    header: 'X-API-Key',
    token: 't',
    enabled: true,
    createdAt: 0,
    updatedAt: 0,
  });
  const addresses = [
    'api.example.com/v1/me',
    'api.example.com/users',
    'v2.api.example.com',
    'example.com',
  ];
  await shot(
    '1-rule-sheet-light.png',
    browser,
    {
      headline: 'Name a site, paste a token',
      line: 'Authorization, or a header you name such as X-API-Key, to the site you choose, and when its pages open if you want.',
      proof: {
        title: 'This rule covers',
        rows: addresses.map((address) => [
          address,
          covers(typed, `https://${address}`) ? 'Yes' : 'No',
        ]),
      },
    },
    panel,
    'light',
  );
});

test('2: This page, light', async ({ session, browser }) => {
  const s = await session('light');
  await s.add(RULES);
  // The script gets no header: only requests the page makes with fetch or XMLHttpRequest do. The admin
  // path's Basic rule is more specific than the site's Bearer rule, so it wins there.
  const basic = Buffer.from('admin:example-password').toString('base64').slice(-4);
  const all: Received = {
    '/static/app.js': 'None',
    '/api/me': 'Bearer ••••7f3a',
    '/api/projects': 'Bearer ••••7f3a',
    '/admin/users': `Basic ••••${basic}`,
  };
  const page = await appPage(s, 'staging.example.com', all);
  await s.fixMatchedTimes();
  const panel = await s.panel();
  // The panel follows the tab in front; Refresh asks Chrome what it applied there.
  await page.bringToFront();
  const thisPage = panel.getByRole('region', { name: 'This page' });
  await thisPage.getByRole('button', { name: 'Refresh' }).click();
  // Off the button, so the shot doesn't catch its hover state partway through its fade.
  await panel.mouse.move(0, 0);
  await expect(thisPage).toContainText('Staging API');
  await expect(thisPage).toContainText('Staging admin');
  await shot(
    '2-this-page-light.png',
    browser,
    {
      headline: "See which rule's header this page got",
      line: "Chrome's own record, for the tab you're on.",
      proof: proofOf('What staging.example.com received', all),
    },
    panel,
    'light',
  );
});

test('3: first run, dark', async ({ session, browser }) => {
  const s = await session('dark');
  const panel = await s.panel();
  await expect(
    panel.getByRole('heading', { name: 'Add your token to the requests you choose' }),
  ).toBeVisible();
  await shot(
    '3-first-run-dark.png',
    browser,
    {
      headline: 'No account. No tracking. Open source.',
      line: 'Your tokens never leave this computer, except as the header you set up.',
    },
    panel,
    'dark',
  );
});

test('4: Off, dark', async ({ session, browser }) => {
  const s = await session('dark');
  await s.add(RULES);
  const panel = await s.panel();
  const toggle = panel.getByRole('switch', { name: 'Auth HI!' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(panel.getByText('No headers are being added')).toBeVisible();
  // No focus or hover left on the switch that was clicked.
  await toggle.blur();
  await panel.mouse.move(1, PANEL_WIDTH);
  // The switch is off: the page's requests go without a header.
  await expect
    .poll(async () => {
      const page = await s.page('http://staging.example.com/');
      const all = await received(page);
      await page.close();
      return all;
    })
    .toEqual(NONE);
  await shot(
    '4-off-dark.png',
    browser,
    {
      headline: 'One switch turns it all off',
      line: 'Your rules stay, ready for next time.',
      proof: proofOf('What staging.example.com received', NONE),
    },
    panel,
    'dark',
  );
});

test('5: export and import, light', async ({ session, browser }) => {
  const s = await session('light');
  // The staging token is a JWT, so its row says when it expires. The panel's clock is fixed before then,
  // so every run shows "Expires", never "Expired".
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Date.UTC(2027, 2, 15, 17, 41) / 1000;
  const jwt = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: 'staging', exp })}.example-signature-7f3a`;
  await s.add(RULES.map((rule) => (rule.id === 'staging' ? { ...rule, token: jwt } : rule)));
  const panel = await s.panel();
  await panel.clock.setFixedTime(Date.UTC(2027, 0, 15, 17, 41));
  await panel.reload();
  await expect(panel.getByText(/^Expires /)).toHaveCount(1);

  // The file Export saves: the left side shows what it holds for the staging rule, from the file itself.
  const more = panel.getByRole('button', { name: 'More', exact: true });
  await more.click();
  await panel.getByRole('button', { name: 'Export rules' }).click();
  const download = panel.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save 3 rules' }).click();
  const saved = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  const text = JSON.stringify(saved);
  for (const secret of [jwt, 'example-password', 'example-local-91c2']) {
    expect(text).not.toContain(secret);
  }
  expect(text).not.toContain('username');
  const staging = saved.rules.find((r: { label?: string }) => r.label === 'Staging API');
  expect(staging).toMatchObject({ site: 'staging.example.com', scheme: 'Bearer' });

  // A fresh panel, with More open on Import and Export, and no hover or focus left on it. In front, a
  // page of a site no rule names, so "This page" says so briefly.
  await panel.reload();
  const page = await appPage(s, 'docs.example.com', NONE);
  await page.bringToFront();
  await expect(panel.getByRole('region', { name: 'This page' })).toContainText('docs.example.com');
  await panel.getByRole('button', { name: 'More', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Import rules' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Export rules' })).toBeVisible();
  await panel.getByRole('button', { name: 'More', exact: true }).blur();
  await panel.mouse.move(1, PANEL_WIDTH);
  await shot(
    '5-export-light.png',
    browser,
    {
      headline: 'Move your rules, never your tokens',
      line: 'Export to a file, import on another computer. Each rule waits for your token.',
      proof: {
        title: 'What the file holds for Staging API',
        rows: [
          ['Site', staging.site],
          ['Kind of token', staging.scheme],
          ['Name', staging.label],
          ['Token', 'Not in the file'],
        ],
      },
    },
    panel,
    'light',
  );
});
