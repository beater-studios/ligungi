// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentChildren } from 'preact';

/**
 * The card beside the board, one pattern for every screen (the game's card set it): blocks split by a line, starting
 * with a heading block. Every child must be a `SideBlock` (or one of the blocks below), since the card itself has no
 * padding: the blocks give it.
 */
export const SideCard = ({ class: extra, children }: { readonly class?: string; readonly children: ComponentChildren }) => (
  <section class={`ligungi-card ligungi-game-info${extra ? ` ${extra}` : ''}`}>{children}</section>
);

export const SideBlock = ({ class: extra, children }: { readonly class?: string; readonly children: ComponentChildren }) => (
  <div class={`ligungi-game-info__block${extra ? ` ${extra}` : ''}`}>{children}</div>
);

/** The heading block: an icon, the title (the page's h1 when the card is what the page is about) and a line of context. */
export const SideHead = ({
  icon,
  title,
  setup,
  level = 1,
  before,
  after,
}: {
  readonly icon: string;
  readonly title: ComponentChildren;
  readonly setup?: ComponentChildren;
  readonly level?: 1 | 2;
  /** Above the heading, such as a link back to the list. */
  readonly before?: ComponentChildren;
  /** Under the heading, such as an introduction. */
  readonly after?: ComponentChildren;
}) => {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <SideBlock>
      {before}
      <div class="ligungi-game-info__head">
        <span class="ligungi-game-info__icon" data-icon={icon} aria-hidden="true" />
        <div>
          <Heading class="ligungi-game-info__mode">{title}</Heading>
          {setup && <p class="ligungi-game-info__setup">{setup}</p>}
        </div>
      </div>
      {after}
    </SideBlock>
  );
};

/** What the player has to do, or what the board shows: the color to play as a disc, as the game's result block has it. */
export const SideTask = ({
  color,
  title,
  detail,
  children,
}: {
  readonly color: 'white' | 'black' | null;
  readonly title: ComponentChildren;
  readonly detail?: ComponentChildren;
  readonly children?: ComponentChildren;
}) => (
  <SideBlock class="ligungi-game-info__result">
    {color && <span class={`ligungi-game-info__disc is-${color}`} aria-hidden="true" />}
    <div class="ligungi-side__task">
      <p class="ligungi-game-info__status">{title}</p>
      {detail && <p class="ligungi-game-info__reason">{detail}</p>}
      {children}
    </div>
  </SideBlock>
);

/** A count toward a total, as a line of text and a bar under it (the bar only repeats the text, so it is hidden from screen readers). */
export const SideProgress = ({ text, value, total }: { readonly text: string; readonly value: number; readonly total: number }) => (
  <div class="ligungi-side__progress">
    <p>{text}</p>
    <span class="ligungi-side__bar" aria-hidden="true">
      <span style={{ width: `${total > 0 ? Math.min(100, (value / total) * 100) : 0}%` }} />
    </span>
  </div>
);

/** The last block: links to the screens next to this one, as small buttons, and an optional note such as the invitation to sign in. */
export const SideLinks = ({
  links,
  note,
}: {
  readonly links: readonly { readonly href: string; readonly label: string }[];
  readonly note?: ComponentChildren;
}) => (
  <SideBlock class="ligungi-side__footer">
    <p class="ligungi-side__links">
      {links.map((link) => (
        <a key={link.href} class="button button-empty" href={link.href}>
          {link.label}
        </a>
      ))}
    </p>
    {note}
  </SideBlock>
);
