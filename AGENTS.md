# AGENTS.md

Instructions for coding agents (Claude Code, Codex, Cursor and others) and for people working in this repository.
`CLAUDE.md` imports this file, so it is the single source.

Auth HI! is a Chrome extension (Manifest V3) that adds a header you name, `Authorization` unless you say otherwise, to the requests you choose,
by URL pattern. The README is for users; this file is for changing the code.

## Commands

```bash
pnpm install                 # Node 26 (.nvmrc; `nvm use`), pnpm from packageManager
pnpm dev                     # watch build
pnpm build                   # tsc, then Vite into dist/ (load dist/ unpacked in chrome://extensions)
pnpm lint                    # Biome
pnpm type-check              # the extension, then the end-to-end specs
pnpm test                    # Vitest unit tests
pnpm test:e2e                # Playwright Test on the built extension (run pnpm build first)
pnpm exec playwright install chromium   # once per machine, for test:e2e
pnpm package                 # zips dist/ for the Chrome Web Store
pnpm store:images            # builds, then remakes the store listing images in store/ (tests/store)
```

Before calling work done, run `pnpm lint`, `pnpm type-check`, `pnpm test`, `pnpm build` and `pnpm test:e2e`, the
same checks CI runs.

## Structure

- `src/manifest.json`: the manifest. The side panel is the only interface it ships.
- `src/background/`: the service worker. `index.ts` wires it up and answers the panel's messages
  (`GET_RULES`; one change each, typed in `changes.ts`: `ADD_RULE`, `UPDATE_RULE`, `SWITCH_RULE` (a row's switch: only `enabled`), `DELETE_RULE`,
  `RESTORE_RULE` (Undo: the rule exactly as it was, at its place), `REORDER`; `IMPORT_RULES` (a rules file's
  rules, off and without tokens) and `UNDO_IMPORT` (those still without a token); `DISMISS_WHATS_NEW`; `GET_ENABLED`,
  `SET_ENABLED`, `GET_STATUS`; `GET_MATCHED` for "This page"). The modules take the Chrome APIs
  they use as arguments: `storage.ts` (storage and the copy from sync), `changes.ts` (one change applied to the
  stored rules), `rules.ts` (pure: Chrome rules, priorities, ties), `apply.ts` (rebuilds Chrome's rules), `file.ts` (pure: the rules file export writes and import reads,
  never a token or username) and `matched.ts` (the rules Chrome applied on a
  tab, from `getMatchedRules`: one call per message, since only a gesture's first call escapes Chrome's
  quota). `utils/` holds pure functions; `utils/filters.ts` checks a filter and matches it to an address as
  Chrome does, held to Chrome by `tests/e2e/filters.spec.ts`.
- `src/panel/`: the side panel (React). This is the UI users see. `stores/` holds what it follows from Chrome,
  `utils/` its pure functions. `components/RuleSheet.tsx` adds and edits a rule, `components/ThisPage.tsx`
  shows what Chrome applied on the tab, and `components/Transfer.tsx` holds import and export behind More;
  what each shows is worked out in `utils/sheet.ts`, `utils/thisPage.ts` and `utils/transfer.ts`.
- `src/components/ui/`: shadcn components, `<Icon>`, and our own text field, radios, sheet, notice, row status
  line and file button. `src/shared/`: types and styles; `styles/tokens.css` holds
  every colour.
- `tests/setup.ts`: the Chrome API mocks for unit tests. `tests/e2e/`: the end-to-end tests.
- `docs/`: redirects only. The docs site that GitHub Pages served from here moved to
  https://auth-hi.prosdevlab.com; each old page goes to the closest new one (`docs/redirects.js`), checked by
  `tests/links.test.ts` with the panel's and the README's links. The panel's links are in `src/panel/links.ts`.
- `store/`: the Chrome Web Store images, made from the built extension by `tests/store/shots.spec.ts`, with
  made-up rules and sites. A unit test checks each image's size.

## How the extension works

- **Rules** live in `chrome.storage.local` as one `rules_v2` item; the on/off switch is `enabled_v2`
  (`src/background/storage.ts`). At startup the worker copies 0.1.x's `auth_rules` and `extension_enabled`
  from `chrome.storage.sync` once, sets `migrated_v2`, and never writes sync. The panel sends one change per
  message, a rule in v2's shape (`src/background/changes.ts`); the worker gives a new rule its `chromeId` and
  dates, and refuses a rule Chrome would refuse before saving it; a rule that's off isn't checked, so one
  Chrome refuses can always be turned off. A delete takes effect at once; Undo restores the rule. A
  migration that copies rules stores their ids in `whats_new_v2`, for the panel's "What changed". Nothing
  watches or counts requests: the worker deletes 0.1.x's `request_stats` at startup.
- **The panel follows storage** through stores (`src/panel/stores/`): each loads on its first subscriber,
  listens to Chrome's events, and is read with `useSyncExternalStore`, so two windows stay in step.
- **Basic** is built by the extension: `Basic ` and the base64 of `username:password`, from UTF-8
  (`headerValue` in `rules.ts`). A Basic rule's `token` is its password.
- **Headers** are added by `declarativeNetRequest` dynamic rules, one per enabled rule, on `xmlhttprequest` and
  `other` requests, each with its rule's `chromeId`. The header is `Authorization` unless a Custom (`Raw`) rule names
  another (`header`, checked by `src/background/headers.ts`). A rule with `pageLoads` adds two more at the same
  priority, with its `pageChromeIds`: GET page opens (`main_frame`) and frames from the same site (`sub_frame`,
  `domainType: firstParty`). A rule that uses either needs reader 2 (`needs`, `READER` in `src/shared/types.ts`):
  an older release leaves it alone. `rebuild()` in `apply.ts` reads the switch first: when it's
  off, it applies nothing, whatever called it. Rebuilds run one at a time, after the change that caused them,
  and replace every rule in one call. If Chrome refuses the set, every rule is removed and the error is
  stored in `apply_error_v2`. A save that would leave more than 300 enabled rules is refused before it's
  written.
- **Patterns** are stored as typed (`site` and `path`, or a raw `filter`), and anchored when the Chrome rule
  is built (`urlFilterOf` in `src/background/rules.ts`): a site becomes `||host^`, so it never matches an
  address that only mentions that host, and a path ends at a path boundary, `||host/admin^`, so it matches
  `/admin/users` but not `/administrator`. A path ending in `/` or `*` stays open. A raw filter is anchored
  as 0.1.3 did, and otherwise kept as typed.
- **An exact site** (`exact: true`) covers that host only. Chrome's `||` always covers subdomains too, so an
  exact site goes to Chrome as a `regexFilter` anchored to its host (`conditionOf` in `rules.ts`). A rule
  without the flag, every migrated rule included, covers subdomains as 0.1.x did.
- **Priorities** are unique: rules are sorted by `specificityOf` (host parts and path segments, plus one for
  an exact site), then by `order` (a person's answer to a tie, stored as one above the loser's), then by
  pattern length, then by age, and each gets its own priority.

## Rules

- **Permissions:** a change must not add a permission or host permission. A new one needs Chrome Web Store review,
  and a new install warning disables the extension for current users until they accept it. Check
  `src/manifest.json`, and discuss before adding one.
- **A token goes only to the sites its rule names,** as a header, and nothing collects usage data. Don't add
  analytics, remote logging or any request the user didn't configure.
- **UI:** shadcn components, Tailwind classes, Material Symbols through `<Icon name>` (no emoji). Extract
  stateless components.
  - **Colour** comes only from the Material 3 roles in `src/shared/styles/tokens.css` (`bg-surface-container`,
    `text-on-surface-variant`, or shadcn's names mapped onto them). No hex values or Tailwind palette colours
    elsewhere: a unit test fails on them. Light and dark follow Chrome.
  - **Controls** take the `state-layer` class for hover and press; the focus ring is global. Corners are 4,
    8, 12 px or full. A round end beside a smaller corner is half the height (`rounded-l-[20px]` on 40px):
    CSS shrinks every corner of an element when an infinite radius (`rounded-*-full`) meets another.
  - **A native element first, Radix where there is none, our own code last.** Radios are
    `<input type="radio">`, hidden visually and drawn with `peer-*` (`components/ui/radio.tsx`); Radix
    gives the sheet's dialog and the switch. Add a component when the panel uses it, not before.
    `src/components/ui` knows nothing of rules, so it can move to a shared library one day.
  - **A new icon** is added to `src/components/ui/icon-paths.ts` from Material Symbols (Rounded, weight 400).
- **State:** React hooks; no state library. State that changes by rules, such as the rule sheet's, is a
  pure reducer beside its other logic (`sheetReducer` in `panel/utils/sheet.ts`). **No effects:** `useEffect`, `useLayoutEffect` and
  `useInsertionEffect` are refused by Biome and by a unit test. Follow Chrome through a store and
  `useSyncExternalStore`, act in event handlers, reset a form with `key`, compute what can be computed while
  rendering, and reach the page with ref callbacks.
- **Code:** TypeScript strict, written functionally: pure functions in `utils/` that take data and return
  data, without mutating it, so they can be unit tested; Chrome APIs are passed in as arguments, and kept at
  the edges.
- **Ask before git actions:** commits, pushes, branches and pull requests.

## Testing

- **Unit tests (Vitest):** colocated as `*.test.ts`, with Chrome mocked in `tests/setup.ts`. They test our logic:
  which filter and priority a rule gets, what a message handler does.
- **End-to-end tests (Playwright Test):** `tests/e2e/*.spec.ts`, using the fixture in `tests/e2e/fixtures.ts`,
  which loads the built extension into Chromium. Use them only for what needs a real Chrome: how Chrome matches a
  rule, a service worker restart, the built package. A check that expects no header waits with `settle()` first;
  one that expects a header polls with `expect.poll`.
- `AUTH_HI_EXTENSION=<folder> pnpm test:e2e` runs the end-to-end tests on another build, such as an unpacked
  release zip. `AUTH_HI_CHANNEL=msedge` runs them in Microsoft Edge instead of Playwright's Chromium; CI runs both.
- A bug fix comes with a test that fails without the fix.

## Releasing

`RELEASING.md` has the steps. The version is set by hand in both `package.json` and `src/manifest.json`, in its own
`chore: release X.Y.Z` commit. Check that `main` has the new version before pushing the tag.

## Toolchain

Node 26, pnpm 10.14, TypeScript 7, Vite 8 with `vite-plugin-web-extension`, React 19, Tailwind 4 (configured in
`src/shared/styles/globals.css`, through `@tailwindcss/vite`), Biome 2 (it skips Markdown and YAML), Vitest 5,
Playwright Test. Commit messages follow Conventional Commits, checked by commitlint:
body lines at most 100 characters.

## Review checklist

- No new permissions (`src/manifest.json`).
- Tests added: unit tests for logic, an end-to-end test only for what needs a real Chrome.
- Pure functions extracted where logic can be tested without Chrome; no React effects.
- shadcn components, `<Icon>` and the colour roles in the UI.
- Lint, type-check, unit and end-to-end tests pass.
