// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// The Komugi worker: importing the package's worker entry installs the engine's message handler. The mate solver
// lets the engine's search prove short forced mates made of checks; without it the engine plays without that check.
import { registerMateSolver } from '@komugi-ai/engine/mate';
import '@komugi-ai/engine/worker';

registerMateSolver();
