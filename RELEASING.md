# Releasing

How a new version of Auth HI! reaches the Chrome Web Store. Chrome updates every installed copy automatically once
the store approves a version, so the checks before the upload are the last chance to catch a problem.

## 1. Check the privacy policy

Read the [privacy policy](https://auth-hi.prosdevlab.com/privacy) against the code being released: what the
extension stores and where, what it sends and to whom, and each permission in `src/manifest.json`. If the code
changed any of them, update the policy on the site first, and publish it before the upload. The store's Privacy
tab certifies that the two match.

## 2. Bump the version

Set the same version in both files, in its own commit:

- `package.json`: `"version"`
- `src/manifest.json`: `"version"` (the one Chrome and the store read)

Commit it as `chore: release X.Y.Z`, in the pull request with the change it releases or right after it.

## 3. Merge, then check `main`

Merge the pull request on GitHub (**Rebase and merge** keeps each commit). Then:

```bash
git checkout main && git pull
grep '"version"' package.json src/manifest.json   # both must say X.Y.Z
pnpm install && pnpm build && pnpm test:e2e       # the built extension, in a real Chromium
```

Don't tag until both files say the new version on `main`. A tag on the wrong commit releases the old code under the
new number.

## 4. Tag

```bash
git tag -a vX.Y.Z -m "vX.Y.Z: <one line on what changed>"
git push origin vX.Y.Z
```

The tag runs `.github/workflows/release.yml`: lint, type-check, unit tests, build, then the end-to-end tests on the
unpacked zip in Chromium and in Microsoft Edge, then a GitHub release with `auth-hi-X.Y.Z.zip` attached and notes
generated from the commits.

## 5. Check the zip

Download `auth-hi-X.Y.Z.zip` from the release and check that its `manifest.json` says X.Y.Z. To test the exact file
you'll upload:

```bash
unzip auth-hi-X.Y.Z.zip -d /tmp/auth-hi-X.Y.Z
pnpm exec playwright install chromium msedge        # once per machine
AUTH_HI_EXTENSION=/tmp/auth-hi-X.Y.Z pnpm test:e2e
AUTH_HI_EXTENSION=/tmp/auth-hi-X.Y.Z AUTH_HI_CHANNEL=msedge pnpm test:e2e
```

Edge users install Auth HI! from the Chrome Web Store, so the same zip is tested in Edge.

## 6. Upload to the Chrome Web Store

In the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole), signed in with the
account that owns the listing:

1. **Auth HI!** → **Package** → **Upload new package**, and pick the zip. Only one package can be in review: if
   the button is disabled, a review is pending. Cancel it from the item's page (not the Package tab) to replace
   it, which puts you back at the end of the queue.
2. **Store listing** → **Description**: add a line for the new version under "What's new". The package has no
   release-notes field of its own.
3. **Privacy**: if the update changes what the extension stores, sends or asks permission for, update the
   single-purpose statement, each permission's justification and the data-usage answers so they match the
   [privacy policy](https://auth-hi.prosdevlab.com/privacy). The form certifies that they do.
4. **Submit for review.** Leave "only contains changes to safe static rules for declarativeNetRequest" unticked:
   Auth HI! builds its rules at runtime, so that box never describes an update. Tick "Publish automatically
   after it has passed review".

The store says review can take up to several weeks; broad permissions slow it. Once it's approved, Chrome
updates everyone. To undo a release, see [Rolling back](#rolling-back).

## Rolling back

**Roll back to previous version**, on the Package tab, publishes the version before the live one again, under a
new version number you give it, higher than the live one (rolling back 2.1.0 to 2.0.1 might be 2.1.1). From
Chrome's [rollback docs](https://developer.chrome.com/docs/webstore/rollback):

- It goes live within a minute, without review, and installed copies get it through Chrome's normal updates.
- It discards any version waiting for review, and any rollout to a share of users. Upload it again afterwards.
- It goes back one version only: rolling back again returns to the version just rolled back from.
- The next release needs a version above the rollback's.

The docs don't promise to keep an extension's storage. An update keeps it, and the end-to-end test "going back to
2.0.1" (`tests/e2e/update.spec.ts`) checks that a rollback on the same profile leaves the stored rules as they were.

### From 2.1 to 2.0.1

- **Rules that send `Authorization` and don't add it when a page opens** keep working as they did.
- **Rules that name another header, or add it when a page opens,** are set aside: 2.0.1 lists them as made by a
  newer Auth HI!, sends nothing for them, and can delete them but not change them.
- **Going forward again,** the set-aside rules work as before, and rules added or changed on 2.0.1 are kept.

Say so in the store listing when rolling back, so people know why some rules stopped.

### From 2.x to 0.1.3

Rolling back no longer reaches 0.1.3, since a rollback goes back one version. Kept for the record of what it meant
when 2.0.0 was the live version: **Roll back to previous version** put 0.1.3 back on every computer.

- **It brings back** the rules 0.1.3 kept in Chrome sync, tokens included, as they were when 2.x copied them.
  2.x never writes sync, so that copy is untouched.
- **It loses** every change made in 2.x: rules added, edited or deleted there live only in 2.x's local storage,
  which 0.1.3 doesn't read.
- **Going forward again,** 2.x doesn't copy again: the copy from sync ran once and set `migrated_v2`. Rules
  added or edited on 0.1.3 in the meantime aren't brought across, and the 2.x rules come back as they were.

Say so in the store listing's "What's new" when rolling back, so people know to re-enter what they changed.
