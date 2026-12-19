#!/usr/bin/env bash
# Read the release summary from the checkout being published.
#   notes.sh changes <tag>           the list alone; latest.json carries it, and the app prefers the GitHub description
#   notes.sh full <tag> <signing> [<package signing>]   what the GitHub Release says; each is unsigned, signed or notarized
set -euo pipefail
mode="${1:?usage: notes.sh changes|full <tag> [signing] [package signing]}"
tag="${2:?usage: notes.sh changes|full <tag> [signing] [package signing]}"
signing="${3:-unsigned}"
pkg_signing="${4:-unsigned}"
repo="${GITHUB_REPOSITORY:-xlsft/harness}"
version="${tag#v}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
"$root/scripts/release/parse-version.sh" "$tag" >/dev/null
file="$root/releases/$tag.md"
if [[ ! -f "$file" || -L "$file" ]] || ! grep -Eq '^- .*[[:alnum:]]' "$file"; then
  echo "Add releases/$tag.md with at least one user-facing change starting with '- '." >&2
  exit 1
fi

cat "$file"
if [[ "$mode" == changes ]]; then
  exit 0
fi

cat <<EOF

## Desktop app (macOS)

\`harness_${version}_darwin_arm64.dmg\` for Apple Silicon, \`harness_${version}_darwin_amd64.dmg\` for Intel. An installed
app offers this update by itself under Settings → About.
EOF

case "$signing" in
  notarized)
    echo
    echo "Signed with a Developer ID and notarized by Apple: it opens normally."
    ;;
  signed)
    cat <<EOF

Signed with a Developer ID but not notarized, so macOS blocks the first open. Move it to Applications (from the disk image
or Downloads it can't update itself) and open it once. Then go to **System Settings → Privacy & Security → Open Anyway**, or
run \`xattr -dr com.apple.quarantine "/Applications/xlsft\`s harness.app"\`.
EOF
    ;;
  *)
    cat <<EOF

This build has no Apple Developer ID signature (it is signed ad-hoc) and isn't notarized, so macOS blocks the first open.
Move it to Applications (from the disk image or Downloads it can't update itself) and open it once. Then go to **System
Settings → Privacy & Security → Open Anyway**, or run \`xattr -dr com.apple.quarantine "/Applications/xlsft\`s harness.app"\`.
Updates from inside the app don't ask this again.

Computer use only: macOS ties Screen Recording and Accessibility to the exact build of an ad-hoc app, so they stop applying
after every update, even if the switches still look on. Remove the app from those two lists in System Settings → Privacy &
Security, add it again, and restart it.
EOF
    ;;
esac

case "$pkg_signing" in
  notarized) pkg_note="It is signed with a Developer ID Installer certificate and notarized." ;;
  signed) pkg_note="It is signed with a Developer ID Installer certificate, not notarized." ;;
  *) pkg_note="It is unsigned: device management that accepts unsigned packages installs it, and opening it by hand needs **Open Anyway** in System Settings → Privacy & Security, as for the app." ;;
esac

cat <<EOF

## Installer package (macOS, for device management)

\`harness_${version}_darwin_arm64.pkg\` and \`harness_${version}_darwin_amd64.pkg\` install the app into /Applications. ${pkg_note}
Profiles, a package with your server's URL in it, and an offline mirror:
[docs/enterprise.md](https://github.com/${repo}/blob/${tag}/docs/enterprise.md).

## Command-line client (macOS)

\`\`\`sh
curl -fsSL https://github.com/${repo}/releases/download/${tag}/harness-client_${version}_darwin_arm64.tar.gz | tar xz harness-client
\`\`\`

Use \`darwin_amd64\` on Intel. Already installed: \`harness-client update\`. The app's own sidecar is updated with the app.

## Server

\`\`\`sh
docker pull ghcr.io/${repo}:${version}
\`\`\`

How to upgrade: [deploy/README.md](https://github.com/${repo}/blob/${tag}/deploy/README.md#upgrading).

## Verify

\`checksums.txt\` covers every file here and is signed with [Sigstore](https://www.sigstore.dev) by this repository's release
workflow; the image is signed the same way and carries an SBOM and build provenance.

\`\`\`sh
cosign verify-blob checksums.txt --bundle checksums.txt.sigstore.json \\
  --certificate-identity-regexp '^https://github.com/${repo}/\\.github/workflows/' \\
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
shasum -a 256 --ignore-missing -c checksums.txt
gh attestation verify harness-client_${version}_darwin_arm64.tar.gz --repo ${repo}
cosign verify ghcr.io/${repo}:${version} \\
  --certificate-identity-regexp '^https://github.com/${repo}/\\.github/workflows/' \\
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
\`\`\`
EOF
