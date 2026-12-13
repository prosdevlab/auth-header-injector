#!/usr/bin/env bash
# Signs a release for the Chrome Web Store: packs the tested zip from the GitHub release into a .crx with the
# owner's key, which is pasted when asked. RELEASING.md has the steps; tests/sign-release.test.ts the checks.
#
#   scripts/sign-release.sh 2.0.1
#
# The key is read from the terminal with echo off into a file only this user can read, in a temporary folder
# that is deleted on exit, success or failure. It is never an argument, an environment variable or a line of
# shell history. CHROME overrides the Chrome it packs with.
set -euo pipefail
umask 077

readonly REPO=prosdevlab/auth-header-injector

die() {
  printf 'sign-release: %s\n' "$*" >&2
  exit 1
}

[[ -z ${CI:-} ]] || die "refusing to run in CI: the signing key is pasted only on the owner's computer."

version=${1:-}
[[ $# -eq 1 && $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "usage: scripts/sign-release.sh <version>, such as 2.0.1"

out="$PWD/auth-hi-$version.crx"
[[ ! -e $out ]] || die "$out already exists; move it away first."

find_chrome() {
  if [[ -n ${CHROME:-} ]]; then
    printf '%s\n' "$CHROME"
    return
  fi
  local candidate
  for candidate in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" google-chrome \
    google-chrome-stable chromium; do
    if command -v "$candidate" >/dev/null 2>&1; then
      printf '%s\n' "$candidate"
      return
    fi
  done
  return 1
}
chrome=$(find_chrome) || die "Chrome not found; set CHROME to its path."

# Only a PEM private key, whole: Chrome makes a new key when it's given none, which the store would refuse.
is_pem_private_key() {
  awk '
    NF == 0 { next }
    !begun { if ($0 ~ /^-----BEGIN (RSA )?PRIVATE KEY-----$/) { begun = 1; next } bad = 1; exit }
    ended { bad = 1; exit }
    /^-----END (RSA )?PRIVATE KEY-----$/ { ended = 1; next }
    /^[A-Za-z0-9+\/=]+$/ { lines++; next }
    { bad = 1; exit }
    END { if (bad || !begun || !ended || lines == 0) exit 1 }
  ' "$1"
}

work=$(mktemp -d "${TMPDIR:-/tmp}/auth-hi-sign.XXXXXX")
saved_tty=
cleanup() {
  if [[ -n $saved_tty ]]; then stty "$saved_tty" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

# The zip CI built and tested, from the release; never a local build.
zip_name="auth-hi-$version.zip"
printf 'Downloading %s from the v%s release…\n' "$zip_name" "$version" >&2
gh release download "v$version" --repo "$REPO" --pattern "$zip_name" --dir "$work" >/dev/null ||
  die "couldn't download $zip_name from the v$version release."
[[ -s $work/$zip_name ]] || die "the v$version release has no $zip_name."
mkdir "$work/extension"
unzip -q "$work/$zip_name" -d "$work/extension" || die "couldn't unzip $zip_name."
zip_version=$(node -e 'process.stdout.write(String(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version))' \
  "$work/extension/manifest.json") || die "$zip_name has no readable manifest.json."
[[ $zip_version == "$version" ]] || die "$zip_name says version $zip_version, not $version."

key="$work/key.pem"
if [[ -t 0 ]]; then
  saved_tty=$(stty -g)
  stty -echo
fi
printf 'Paste the signing key, then press Ctrl-D: ' >&2
tr -d '\r' >"$key"
if [[ -n $saved_tty ]]; then
  stty "$saved_tty"
  saved_tty=
fi
printf '\n' >&2
is_pem_private_key "$key" || die "that isn't a PEM private key; nothing was signed."

# Its own profile, so an open Chrome doesn't take the job over.
printf 'Packing with %s…\n' "$chrome" >&2
if ! "$chrome" --pack-extension="$work/extension" --pack-extension-key="$key" --user-data-dir="$work/profile" \
  --no-message-box >"$work/chrome.log" 2>&1; then
  cat "$work/chrome.log" >&2
  die "Chrome couldn't pack the extension with that key."
fi
rm -f "$key"

crx="$work/extension.crx"
[[ -s $crx ]] || die "Chrome didn't write the .crx."
[[ ! -e $work/extension.pem ]] || die "Chrome made a new key instead of using yours; the .crx was discarded."

# The .crx must hold exactly the release's files. unzip exits 1 on the signature in front of the zip.
mkdir "$work/check"
unzip -q "$crx" -d "$work/check" 2>/dev/null || [[ $? -eq 1 ]] || die "couldn't read the .crx Chrome wrote."
diff -r "$work/extension" "$work/check" >/dev/null ||
  die "the .crx doesn't hold exactly the release's files; it was discarded."

cp "$crx" "$out"
if command -v shasum >/dev/null 2>&1; then
  sha=$(shasum -a 256 "$out")
else
  sha=$(sha256sum "$out")
fi

# The key was pasted from the clipboard.
if command -v pbcopy >/dev/null 2>&1; then pbcopy </dev/null; fi

printf 'Signed: %s\nSHA-256: %s\n' "$out" "${sha%% *}"
printf 'The clipboard was cleared. Upload the .crx: Package → Upload new package.\n'
