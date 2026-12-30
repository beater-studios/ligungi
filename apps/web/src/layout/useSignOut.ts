// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'preact/hooks';
import { navigate } from '../core/router.ts';
import { logout } from '../core/session.ts';

/** Signs out and goes to the home page. A failure is told: on a shared computer, the player would leave still signed in. */
export const useSignOut = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signOut = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await logout();
      navigate('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, signOut };
};
