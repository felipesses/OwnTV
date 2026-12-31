#!/usr/bin/env bash
# Fetch the exact reviewed OwnTV_Core source for a reproducible composite build.
set -euo pipefail
if [[ $# != 1 ]]; then
  echo "Usage: bash tools/checkout-core.sh <new-checkout-directory>" >&2
  exit 2
fi
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
revision="$(cat "$repo_root/gradle/owntv-core-revision.txt")"
if [[ ! "$revision" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Invalid OwnTV_Core revision." >&2
  exit 2
fi
destination="$1"
if [[ -e "$destination" || -L "$destination" ]]; then
  echo "Refusing to overwrite existing path: $destination" >&2
  exit 2
fi
git init --quiet "$destination"
git -C "$destination" fetch --no-tags --depth=1 https://github.com/ahXN00/OwnTV_Core.git "$revision"
git -C "$destination" checkout --quiet --detach FETCH_HEAD
actual="$(git -C "$destination" rev-parse HEAD)"
[[ "$actual" == "$revision" ]] || { echo "Unexpected OwnTV_Core commit: $actual" >&2; exit 1; }
echo "OwnTV_Core pinned checkout: $actual"
