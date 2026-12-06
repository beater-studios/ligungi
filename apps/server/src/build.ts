// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildCommit, buildVersion } from '../../../scripts/build-info.ts';

export const BUILD = { version: buildVersion(), commit: buildCommit() } as const;
