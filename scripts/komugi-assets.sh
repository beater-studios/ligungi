#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Installs a Komugi model release where the site looks for it, with the assets command of @komugi-ai/engine.
# Nothing it writes is committed.
#
# usage: scripts/komugi-assets.sh [release-dir]
#
# A release directory holds models.json, <id>.card.json and <id>.onnx, and models.json must recommend the
# model for Advanced. The script uses the directory given, else $KOMUGI_RELEASE_DIR; with neither, it
# downloads the published release named below from the Komugi repository's GitHub releases into a temporary
# directory, removed when it exits, and refuses it unless every file has the full sha256 pinned below: release
# assets can be replaced after publishing, so the download is trusted by this repository, not by the release.
# The assets command then checks the model's sha256 against its card and the card against models.json (for a
# release directory given, that is the only check of its content), and the script installs nothing if the release
# would put any file other than the runtime's, JSON files and .onnx models on the site.
#
# Writes apps/web/public/komugi/ (git-ignored): onnxruntime-web's wasm runtime under ort-<version>/, the
# model, its card, models.json and ort-assets.json, which lists the runtime files. Only the wasm build is
# installed: with the WebGPU build as well (the assets command's --webgpu, 29 MB more), the engine would try
# WebGPU first on every browser that has it and download both. The page reads ort-assets.json and models.json
# to offer Komugi. Vite serves public/ in development and copies it into the build. Run `npm install` first:
# the command comes from node_modules.
set -euo pipefail

# The published model release installed by default: the model id and the GitHub release tag that holds it.
MODEL_ID=komugi-c6-s1476600-de04514e
MODEL_TAG=model-komugi-c6-s1476600-de04514e
RELEASE_URL="https://github.com/chessai/komugi/releases/download/$MODEL_TAG"
# The full sha256 of each file of that release; a new release changes them together with MODEL_ID and MODEL_TAG.
MODELS_SHA256=a9bba26cd9ff62beccfeb8082d45771c8d0d1329bacc632e0820a702d8dc6288
CARD_SHA256=2c6960601ea0fd811522b620d5c292103d3b169f57d31f584a5d3bb25efba89e
MODEL_SHA256=de04514e9851ded6241061e3313136e220928b42ef863827f9bb04f55455294e

# Prints a file's sha256 (sha256sum on Linux, shasum on macOS).
sha256_of() {
	if command -v sha256sum >/dev/null; then
		sha256sum -- "$1" | cut -d' ' -f1
	else
		shasum -a 256 -- "$1" | cut -d' ' -f1
	fi
}

if [[ $# -gt 1 || "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
	echo "usage: $0 [release-dir]" >&2
	exit 2
fi

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
CLI="$ROOT/node_modules/@komugi-ai/engine/bin/komugi-assets.mjs"
if [[ ! -f "$CLI" ]]; then
	echo "error: $CLI is missing; run npm install first" >&2
	exit 1
fi

# Temporary directories, removed on exit: the downloaded release, the staged install and the previous install.
DOWNLOAD=
STAGE=
OLD=
cleanup() {
	# Stopped after the previous install was moved aside but before the new one took its place: put it back.
	if [[ -n "$OLD" && -d "$OLD/komugi" && ! -e "$DEST" ]]; then mv -- "$OLD/komugi" "$DEST"; fi
	if [[ -n "$OLD" ]]; then rm -rf -- "$OLD"; fi
	if [[ -n "$STAGE" ]]; then rm -rf -- "$STAGE"; fi
	if [[ -n "$DOWNLOAD" ]]; then rm -rf -- "$DOWNLOAD"; fi
}
trap cleanup EXIT

RELEASE=${1:-${KOMUGI_RELEASE_DIR:-}}
if [[ -z "$RELEASE" ]]; then
	if ! command -v curl >/dev/null; then
		echo "error: curl is needed to download release $MODEL_TAG (or pass a release directory)" >&2
		exit 1
	fi
	DOWNLOAD=$(mktemp -d "${TMPDIR:-/tmp}/komugi-release-XXXXXX")
	for pinned in "models.json $MODELS_SHA256" "$MODEL_ID.card.json $CARD_SHA256" "$MODEL_ID.onnx $MODEL_SHA256"; do
		file=${pinned% *}
		expected=${pinned#* }
		echo "downloading $RELEASE_URL/$file" >&2
		if ! curl -fsSL --proto '=https' -o "$DOWNLOAD/$file" "$RELEASE_URL/$file"; then
			echo "error: could not download $file of release $MODEL_TAG" >&2
			exit 1
		fi
		actual=$(sha256_of "$DOWNLOAD/$file")
		if [[ "$actual" != "$expected" ]]; then
			echo "error: $file of release $MODEL_TAG has sha256 $actual, not the pinned $expected; nothing was installed" >&2
			exit 1
		fi
	done
	RELEASE=$DOWNLOAD
fi
if [[ ! -f "$RELEASE/models.json" ]]; then
	echo "error: $RELEASE has no models.json (pass the release directory, or set KOMUGI_RELEASE_DIR)" >&2
	exit 1
fi

PUBLIC="$ROOT/apps/web/public"
DEST="$PUBLIC/komugi"
# A fresh directory, swapped in only once complete, so no file of an older release stays behind.
STAGE=$(mktemp -d "$PUBLIC/.komugi-XXXXXX")
node "$CLI" assets "$STAGE" --release-dir "$RELEASE" >/dev/null
# The site serves each file with the type its extension names, and the model's name comes from the release's card: a
# release may only install the runtime's modules and wasm, JSON files and .onnx models, never a page or a script.
unexpected=$(cd "$STAGE" && find . ! -type d ! \( -type f \( -path './ort-*/*.mjs' -o -path './ort-*/*.wasm' -o -name '*.json' -o -name '*.onnx' \) \) | sed 's|^\./||' | tr '\n' ' ')
if [[ -n "$unexpected" ]]; then
	echo "error: the release would install ${unexpected% } (only the runtime's .mjs and .wasm, .json and .onnx files may be); nothing was installed" >&2
	exit 1
fi
# Readable by everyone whatever the umask (mktemp makes the stage 0700): the server image copies these modes as they
# are, and its server runs as another user than the one who ran the script.
find "$STAGE" -type d -exec chmod 755 {} +
find "$STAGE" -type f -exec chmod 644 {} +
# The previous install is moved aside, not deleted, until the new one has taken its place: stopped midway, the script
# leaves one complete install or the other (cleanup puts the previous one back), never a partly deleted one.
if [[ -e "$DEST" ]]; then
	OLD=$(mktemp -d "$PUBLIC/.komugi-old-XXXXXX")
	mv -- "$DEST" "$OLD/komugi"
fi
mv -- "$STAGE" "$DEST"
STAGE=
echo "installed $(cd "$DEST" && find . -type f | sort | sed 's|^\./||' | tr '\n' ' ')into ${DEST#"$ROOT"/}"
