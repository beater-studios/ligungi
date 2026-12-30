// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentChildren } from 'preact';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { useT } from '../i18n/index.ts';
import { LoadError } from './LoadError.tsx';

/** What `path` answers, drawn by `children` once it is here: `reload` asks again and `set` changes it in place. */
export const Loaded = <T,>({
  path,
  children,
}: {
  readonly path: string;
  readonly children: (data: T, actions: { readonly reload: () => void; readonly set: (next: T) => void }) => ComponentChildren;
}) => {
  const t = useT();
  const { data, error, reload, set } = useLoad(path, () => api.get<T>(path));
  if (data !== null) return <>{children(data, { reload, set: (next) => set(() => next) })}</>;
  return error ? <LoadError error={error} onRetry={reload} /> : <p class="ligungi-notice">{t.common.loading}</p>;
};
