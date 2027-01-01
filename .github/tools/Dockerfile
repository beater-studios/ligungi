# SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
# SPDX-License-Identifier: AGPL-3.0-or-later

# The images the workflows run, one per line, by tag and digest. Never built: `image.sh` reads them from here, since
# Dependabot updates the images of a Dockerfile but not the ones named inside a workflow's `run:`.

# Trivy runs from its image rather than from trivy-action: its owner's IP allow list keeps gh actions-lock --verify from
# checking the action, and the action's tags were briefly compromised in March 2026 (GHSA-69fq-xp46-6x23).
FROM aquasec/trivy:0.76.2@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb AS trivy
FROM fsfe/reuse:6.3.0@sha256:2748d04c2adeb747c9a44831bc99a9cbfd7bf7ff6fc371a4b63204944e3e47b6 AS reuse
# actionlint has no official action.
FROM rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667 AS actionlint
# The SDK the Nintendo DS port is built with (ports/ds), which installs only under /opt.
FROM skylyrac/blocksds:slim-v2.1.0@sha256:243a60f699c532b3b3d0a56a3931c1e7226bb3d34b283c0f789a684956c01832 AS blocksds
