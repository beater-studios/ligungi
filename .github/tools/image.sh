#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

# Prints the image of a tool (`image.sh trivy`), by tag and digest, from the Dockerfile beside this script.
set -euo pipefail

file="$(dirname "$0")/Dockerfile"
image="$(sed -n "s/^FROM \(.*@sha256:[0-9a-f]\{64\}\) AS $1\$/\1/p" "$file")"
[ -n "$image" ] || { echo "no image named $1 in $file" >&2; exit 1; }
printf '%s\n' "$image"
