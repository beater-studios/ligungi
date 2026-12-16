// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PlayerLook } from '@ligungi/protocol';
import { PlayerEmblem } from '../emblems/Emblem.tsx';
import { useT } from '../i18n/index.ts';

const SIZES = { normal: 40, large: 96 } as const;

interface AvatarProps {
  readonly name: string;
  /** `null` for a player without an account, who shows the initial of their name. */
  readonly look: PlayerLook | null;
  readonly size?: keyof typeof SIZES;
  readonly online?: boolean;
}

/** A player's emblem, or their initial without an account, with a green dot when online. Decoration beside their name. */
export const Avatar = ({ name, look, size = 'normal', online = false }: AvatarProps) => (
  <span
    class={`${look ? 'ligungi-emblem-box' : 'ligungi-avatar'}${size === 'large' && !look ? ' ligungi-avatar--large' : ''}${online ? ' ligungi-avatar--online' : ''}`}
    aria-hidden="true"
  >
    {look ? <PlayerEmblem name={name} look={look} size={SIZES[size]} /> : name.charAt(0).toUpperCase()}
  </span>
);

/** The title a player chose among those of their achievements; nothing without one. */
export const PlayerTitle = ({ look }: { readonly look: PlayerLook | null | undefined }) => {
  const t = useT();
  return look?.title ? <span class="ligungi-title">{t.achievements.list[look.title].title}</span> : null;
};
