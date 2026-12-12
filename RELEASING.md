# Releasing

How a new version of Auth HI! reaches the Chrome Web Store. Chrome updates every installed copy automatically once
the store approves a version, so the checks before the upload are the last chance to catch a problem.

## 1. Bump the version

Set the same version in both files, in its own commit:

- `package.json`: `"version"`
- `src/manifest.json`: `"version"` (the one Chrome and the store read)

Commit it as `chore: release X.Y.Z`, in the pull request with the change it releases or right after it.

## 2. Merge, then check `main`

Merge the pull request on GitHub (**Rebase and merge** keeps each commit). Then:

```bash
git checkout main && git pull
grep '"version"' package.json src/manifest.json   # both must say X.Y.Z
pnpm install && pnpm build && pnpm test:e2e       # the built extension, in a real Chromium
```

Don't tag until both files say the new version on `main`. A tag on the wrong commit releases the old code under the
new number.

## 3. Tag

```bash
git tag -a vX.Y.Z -m "vX.Y.Z: <one line on what changed>"
git push origin vX.Y.Z
```

The tag runs `.github/workflows/release.yml`: lint, type-check, unit tests, build, the end-to-end tests, then a
GitHub release with `auth-hi-X.Y.Z.zip` attached and notes generated from the commits.

## 4. Check the zip

Download `auth-hi-X.Y.Z.zip` from the release and check that its `manifest.json` says X.Y.Z. To test the exact file
you'll upload:

```bash
unzip auth-hi-X.Y.Z.zip -d /tmp/auth-hi-X.Y.Z
pnpm exec playwright install chromium               # once per machine
AUTH_HI_EXTENSION=/tmp/auth-hi-X.Y.Z pnpm test:e2e
```

## 5. Upload to the Chrome Web Store

In the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole), signed in with the
account that owns the listing:

1. **Auth HI!** → **Package** → **Upload new package**, and pick the zip. Only one package can be in review: if
   the button is disabled, a review is pending. Cancel it from the item's page (not the Package tab) to replace
   it, which puts you back at the end of the queue.
2. **Store listing** → **Description**: add a line for the new version under "What's new". The package has no
   release-notes field of its own.
3. **Privacy**: if the update changes what the extension stores, sends or asks permission for, update the
   single-purpose statement, each permission's justification and the data-usage answers so they match the
   [privacy policy](https://prosdevlab.com/auth-hi/privacy). The form certifies that they do.
4. **Submit for review.** Leave "only contains changes to safe static rules for declarativeNetRequest" unticked:
   Auth HI! builds its rules at runtime, so that box never describes an update. Tick "Publish automatically
   after it has passed review".

The store says review can take up to several weeks; broad permissions slow it. Once it's approved, Chrome
updates everyone. **Roll back to previous version**, on the Package tab, rolls back the live version; it does
not cancel a pending review.
