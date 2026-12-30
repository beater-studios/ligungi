// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite, type Color } from '@ligungi/engine';
import { ALL_ACHIEVEMENTS, NOTICE_KINDS, type ChallengeView, type GameSummary, type NoticeView } from '@ligungi/protocol';
import { seasonLabel } from '../arena/arena.ts';
import { formatClock, getT, playerName, settingsText, type Messages } from '../i18n/index.ts';
import { notify } from '../notify.ts';
import { session } from '../core/session.ts';
import { socket } from '../core/socket.ts';
import { playSound } from '../sound.ts';
import { createStore } from '../core/store.ts';
import { withDeadline, type TimedGame } from './deadlines.ts';

/** Open challenges sent to the signed-in user from their profile, kept up to date by the server. */
export const incoming = createStore<readonly ChallengeView[]>([]);

/** The signed-in user's correspondence games waiting for their move, kept up to date by the server. */
export const turns = createStore<readonly TimedGame[]>([]);

/** What the server recorded for the signed-in user while they were away or looking elsewhere: followers and moderation. */
export const notices = createStore<readonly NoticeView[]>([]);

/** A notice's achievement is its id, with `/<level>` past the first level. */
const achievementTitle = (t: Messages, subject: string): string => {
  const id = ALL_ACHIEVEMENTS.find((value) => value === subject.split('/')[0]);
  return id ? t.achievements.list[id].title : '';
};
const achievementLevel = (subject: string): number => Number(subject.split('/')[1] ?? 1);

export const noticeText = (t: Messages, notice: NoticeView): string => {
  const n = t.notices;
  const subject = notice.subject ?? '';
  switch (notice.kind) {
    case 'follow':
      return n.follow(notice.actor ?? '');
    case 'reportClosed':
      return n.reportClosed(subject);
    case 'renamed':
      return n.renamed(subject);
    case 'studyHidden':
      return n.studyHidden(subject);
    case 'studyRestored':
      return n.studyRestored(subject);
    case 'studyDeleted':
      return n.studyDeleted(subject);
    case 'studyDrawingsCleared':
      return n.studyDrawingsCleared(subject);
    case 'profileCleared':
    case 'gameVoided':
    case 'suspensionLifted':
    case 'chatRestored':
    case 'arenaSoon':
    case 'arenaStarted':
    case 'swissSoon':
      return n[notice.kind];
    case 'swissRound':
      return n.swissRound(Number(subject));
    case 'swissResult': {
      const [place, players] = subject.split('/');
      return n.swissResult(Number(place), Number(players));
    }
    case 'chatSuspended':
      return subject ? n.chatSuspended(Number(subject)) : n.chatSuspendedForever;
    case 'seasonChampion':
      return n.seasonChampion(seasonLabel(getT(), subject));
    case 'achievement':
      return achievementLevel(subject) > 1
        ? n.achievementLevel(achievementTitle(t, subject), achievementLevel(subject))
        : n.achievement(achievementTitle(t, subject));
    case 'discordLinked':
      return n.discordLinked(subject);
    case 'wrapped':
      return n.wrapped(Number(subject));
    case 'scheduledJoined':
    case 'scheduledLeft':
    case 'scheduledCanceled':
    case 'scheduledMissed':
      if (subject === 'outage') return n.scheduledOff;
      // Without a name, the account was deleted.
      return n[notice.kind](notice.actor ?? t.common.deletedAccount);
    case 'scheduledSoon':
      return (subject === 'hour' ? n.scheduledHour : n.scheduledSoon)(notice.actor ?? t.common.anonymous);
    case 'scheduledNoShow':
      return subject === 'week' ? n.scheduledNoShowWeek : subject === 'day' ? n.scheduledNoShowDay : n.scheduledNoShowWarning;
    case 'arenaResult': {
      // `place/players`, with `/trophy` when the place earned one.
      const [place, players, trophy] = subject.split('/');
      return (trophy ? n.arenaTrophy : n.arenaResult)(Number(place), Number(players));
    }
  }
};

/** The player, study or achievement a notice names, shown in bold. */
export const noticeName = (t: Messages, notice: NoticeView): string | null =>
  notice.kind === 'follow' || (notice.kind.startsWith('scheduled') && notice.kind !== 'scheduledNoShow')
    ? notice.actor
    : notice.kind === 'chatSuspended' || notice.kind.startsWith('swiss')
      ? null
      : notice.kind === 'achievement'
        ? achievementTitle(t, notice.subject ?? '')
        : notice.subject;

/** The page a notice is about, when there is one to open. */
export const noticePath = (notice: NoticeView): string | null => {
  if (notice.kind === 'follow') return notice.actor ? `/@/${notice.actor}` : null;
  if (notice.kind === 'renamed') return notice.subject ? `/@/${notice.subject}` : null;
  if (notice.kind === 'profileCleared' || notice.kind === 'achievement' || notice.kind === 'discordLinked') return '/account';
  if (notice.kind === 'wrapped') return '/wrapped';
  if (notice.kind === 'gameVoided') return notice.ref ? `/${notice.ref}` : null;
  if (notice.kind === 'studyHidden' || notice.kind === 'studyRestored' || notice.kind === 'studyDrawingsCleared')
    return notice.ref ? `/study/${notice.ref}` : null;
  if (notice.kind === 'arenaSoon' || notice.kind === 'arenaStarted' || notice.kind === 'arenaResult') return notice.ref ? `/arena/${notice.ref}` : '/arena';
  if (notice.kind === 'swissRound') return notice.ref ? `/${notice.ref}` : '/swiss';
  if (notice.kind === 'swissSoon' || notice.kind === 'swissResult') return notice.ref ? `/swiss/${notice.ref}` : '/swiss';
  if (notice.kind.startsWith('scheduled')) return notice.ref ? `/scheduled/${notice.ref}` : '/';
  if (notice.kind === 'seasonChampion') return notice.subject ? `/arena/season/${notice.subject}` : '/arena/season';
  return null;
};

/** The viewer's color in a game that waits on them, `null` if it does not (a blind draft being built waits on both). */
export const waitingColor = (game: Pick<GameSummary, 'players' | 'waitingOn'>, userId: string | null): Color | null =>
  userId === null ? null : (game.waitingOn.find((color) => game.players[color].user?.id === userId) ?? null);

/** The notification for a game waiting for the move of `you`; the game page uses the same tag for a live game. */
export const turnNotice = (game: Pick<GameSummary, 'id' | 'mode' | 'players' | 'deadlineIn'>, you: Color, body?: string) => {
  const t = getT();
  const opponent = game.players[opposite(you)];
  const left = game.deadlineIn !== null ? ` · ${t.nav.timeLeft(formatClock(game.deadlineIn))}` : '';
  return {
    title: t.nav.turnAgainst(playerName(t, opponent)),
    body: body ?? `${t.modes[game.mode]}${left}`,
    tag: `turn:${game.id}`,
    path: `/${game.id}`,
  };
};

let started = false;

export const watchIncoming = (): void => {
  if (started) return;
  started = true;
  const known = new Set<string>();
  let seeded = false;
  // Same idea for games: a move that arrives while the page is open is news, the list on connecting is not.
  let turnsSeeded = false;
  let waiting = new Set<string>();
  let noticesSeeded = false;
  let lastNotice = 0;
  socket.on((message) => {
    if (message.t === 'turns') {
      const arrived = turnsSeeded ? message.games.filter((game) => !waiting.has(game.id)) : [];
      if (arrived.length) playSound('notify');
      const me = session.get().user?.id ?? null;
      for (const game of arrived) notify(turnNotice(game, waitingColor(game, me) ?? game.turn ?? 'white'));
      turnsSeeded = true;
      waiting = new Set(message.games.map((game) => game.id));
      turns.set(message.games.map(withDeadline));
      return;
    }
    if (message.t === 'notices') {
      // A page loaded before a deploy does not know the kinds of notice added since: it leaves them out until reloaded.
      const understood = message.notices.filter((entry) => (NOTICE_KINDS as readonly string[]).includes(entry.kind));
      const arrived = noticesSeeded ? understood.filter((entry) => !entry.read && entry.id > lastNotice) : [];
      if (arrived.length) playSound('notify');
      for (const entry of arrived) {
        const t = getT();
        const path = noticePath(entry);
        notify({ title: t.notices.title, body: noticeText(t, entry), tag: `notice:${entry.id}`, ...(path ? { path } : {}) });
      }
      noticesSeeded = true;
      lastNotice = Math.max(lastNotice, ...understood.map((entry) => entry.id));
      notices.set(understood);
      return;
    }
    if (message.t !== 'incoming') return;
    // Challenges already pending when the page loads are shown without a sound; only new ones ring.
    const fresh = seeded ? message.challenges.filter((challenge) => !known.has(challenge.id)) : [];
    if (fresh.length) playSound('challenge');
    for (const challenge of fresh) {
      const t = getT();
      notify({
        title: t.notify.challenge(playerName(t, challenge.challenger)),
        body: settingsText(t, challenge.settings),
        tag: `challenge:${challenge.id}`,
        path: `/challenge/${challenge.id}`,
      });
    }
    seeded = true;
    for (const challenge of message.challenges) known.add(challenge.id);
    incoming.set(message.challenges);
  });
  let userId = session.get().user?.id ?? null;
  session.subscribe(() => {
    const next = session.get().user?.id ?? null;
    if (next === userId) return;
    // Another account in this browser: its pending challenges are not news, and the old list no longer applies.
    userId = next;
    known.clear();
    seeded = false;
    incoming.set([]);
    turnsSeeded = false;
    waiting = new Set();
    turns.set([]);
    noticesSeeded = false;
    lastNotice = 0;
    notices.set([]);
  });
};
