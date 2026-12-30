#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

# Fails when a tool pinned by hand has a newer release (`outdated.sh safedep/vet v1.20.0`), for the ones Dependabot cannot
# see. A release counts once it is 7 days old, the window of .npmrc.
set -euo pipefail

repo="$1"
pinned="$2"
[ -n "$pinned" ] || { echo "::error::no pinned version of $repo found" >&2; exit 1; }
newer="$(
  gh api "repos/$repo/releases?per_page=100" | jq -r --arg pinned "$pinned" '
    map(select((.draft or .prerelease) | not))
    | (map(select(.tag_name == $pinned))[0].published_at // error("\($pinned) is not among the releases")) as $since
    | map(select(.published_at > $since and (.published_at | fromdateiso8601) < now - 7 * 86400))[0].tag_name // empty'
)"
if [ -n "$newer" ]; then
  echo "::error::$repo is pinned at $pinned and $newer is out: https://github.com/$repo/releases"
  exit 1
fi
echo "$repo $pinned is current"
