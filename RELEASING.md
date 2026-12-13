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

The tag runs `.github/workflows/release.yml`: lint, type-check, unit tests, build, the end-to-end tests, then a
GitHub release with `auth-hi-X.Y.Z.zip` attached and notes generated from the commits.

## 5. Check the zip

Download `auth-hi-X.Y.Z.zip` from the release and check that its `manifest.json` says X.Y.Z. To test the exact file
you'll upload:

```bash
unzip auth-hi-X.Y.Z.zip -d /tmp/auth-hi-X.Y.Z
pnpm exec playwright install chromium               # once per machine
AUTH_HI_EXTENSION=/tmp/auth-hi-X.Y.Z pnpm test:e2e
```

## 6. Sign the release

The store accepts only updates signed with the listing's key (see [The signing key](#the-signing-key)). Sign the
release's zip, the one CI tested, on your own computer:

```bash
scripts/sign-release.sh X.Y.Z
```

It downloads `auth-hi-X.Y.Z.zip` from the release and checks its version, then asks for the key. Copy the key from
the 1Password app, paste it, and press Ctrl-D: nothing shows while you paste. It packs the zip with Chrome, checks
that the `.crx` holds exactly the zip's files, and prints the `.crx`'s path and SHA-256. The key lives only in a
temporary folder that is deleted when the script ends, and the script clears the clipboard. A clipboard manager
(Raycast, Alfred and the like) keeps its own history: delete the key from it too. The script refuses to run in CI.

**Never paste the key anywhere but this prompt:** not in a terminal command, a chat, an issue, or a Claude session.

## 7. Upload to the Chrome Web Store

In the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole), signed in with the
account that owns the listing:

1. **Auth HI!** → **Package** → **Upload new package**, and pick the `.crx` from step 6. Only one package can be in review: if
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
updates everyone. **Roll back to previous version**, on the Package tab, rolls back the live version; it does
not cancel a pending review.

## The signing key

Updates are signed with the owner's key, so a stolen dashboard login can't publish one (the store's "Verified CRX
uploads"; see [Protect your package updates](https://developer.chrome.com/docs/webstore/update)). The private key
lives in 1Password only: never in this repository, CI or the Google account.

**Once, before the first signed upload:**

1. Generate the key pair in a temporary folder that isn't synced:
   `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out privatekey.pem`, then
   `openssl rsa -in privatekey.pem -pubout -out publickey.pem`.
2. Save `privatekey.pem` in 1Password, then delete both files.
3. In the dashboard: **Package** → **Verified CRX uploads**, opt in, and paste the contents of `publickey.pem`.
4. **On the first signed upload,** check that the extension's ID is unchanged, and whether **Roll back to previous
   version** still works. The store doesn't document either.

**If the key is lost,** only Chrome Web Store support can replace it, which takes up to a week, and no update
can be published meanwhile.

## Rolling back from 2.x to 0.1.3

**Roll back to previous version** puts 0.1.3 back on every computer. What that means for people's rules:

- **It brings back** the rules 0.1.3 kept in Chrome sync, tokens included, as they were when 2.x copied them.
  2.x never writes sync, so that copy is untouched.
- **It loses** every change made in 2.x: rules added, edited or deleted there live only in 2.x's local storage,
  which 0.1.3 doesn't read.
- **Going forward again,** 2.x doesn't copy again: the copy from sync ran once and set `migrated_v2`. Rules
  added or edited on 0.1.3 in the meantime aren't brought across, and the 2.x rules come back as they were.

Say so in the store listing's "What's new" when rolling back, so people know to re-enter what they changed.
