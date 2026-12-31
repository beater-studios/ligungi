// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { opposite } from '@ligungi/engine';
import {
  CORRESPONDENCE_WAIT_DAYS,
  DAY_MS,
  sameTimeControl,
  type ErrorCode,
  type ChallengeView,
  type GameSettings,
  type Opponent,
  type SeekView,
  type UserRef,
} from '@ligungi/protocol';
import type { ChallengeStore } from './challenges.ts';
import { pickColor } from './colors.ts';
import type { Games, Player } from './games.ts';
import { PROVISIONAL_DEVIATION } from './glicko.ts';
import { randomId } from './ids.ts';
import type { GameRoom } from './room.ts';
import type { SeekStore } from './seeks.ts';
import type { Users } from './users.ts';

export interface Seek {
  readonly id: string;
  readonly settings: GameSettings;
  owner: Player;
  readonly createdAt: number;
  /** When the owner of a live seek lost their last connection; it stays open `AWAY_GRACE_MS` for them to come back. */
  leftAt?: number;
}

/**
 * How long a live seek, or a live challenge sent from a profile, stays open after its owner's last connection closed: a
 * reload, a phone that locks or puts the tab in the background (to post the game on Discord, say) or a moment without
 * internet does not close it.
 */
export const AWAY_GRACE_MS = 2 * 60_000;

export interface Challenge {
  readonly id: string;
  readonly settings: GameSettings;
  owner: Player;
  /** Set for a challenge sent from a profile: only this user may accept or decline it. */
  readonly destination: UserRef | null;
  readonly createdAt: number;
  status: 'open' | 'accepted' | 'canceled' | 'declined';
  gameId: string | null;
  /** When the owner of a live challenge sent from a profile lost their last connection, as for a seek. */
  leftAt?: number;
}

export interface LobbyOptions {
  readonly now: () => number;
  readonly random: () => number;
  readonly onSeeksChange: () => void;
  readonly onChallengeChange: (challenge: Challenge) => void;
  /** Sends both players to the new game. */
  readonly onGameStart: (room: GameRoom) => void;
  /** Keep correspondence challenges and seeks across restarts; without them everything lives in memory only. */
  readonly challengeStore?: ChallengeStore;
  readonly seekStore?: SeekStore;
  /** A player kept out of rated games for a while (a no-show in a rated scheduled game). */
  readonly ratedBlocked?: (userId: string) => boolean;
  /** An account kept out of new games until it confirms its email: its seeks are not paired and its challenges not accepted. */
  readonly sidelined?: (userId: string) => boolean;
  /** A seek became a game: someone accepted it, or a matching seek paired with it. */
  readonly onSeekStarted?: (seekId: string, gameId: string) => void;
}

const MAX_SEEKS_PER_PLAYER = 3;
/** Challenges sent from profiles that may wait at once, per sender (one per receiver) and per receiver: keeps spam bounded. */
const MAX_DIRECTED_SENT = 3;
const MAX_DIRECTED_RECEIVED = 10;
/** Links to challenges one player may have waiting, live and correspondence apart. */
const MAX_LINKS = 20;
/** Answered, withdrawn or expired challenges kept per player, the newest, so an old link still says what became of it. */
const MAX_CLOSED = 50;
/** How long a challenge stays open. Expired ones are canceled, then forgotten after another period. */
export const CHALLENGE_TTL = 2 * 60 * 60 * 1000;

/** How long a correspondence challenge or seek waits for an answer. */
const CORRESPONDENCE_WAIT = CORRESPONDENCE_WAIT_DAYS * DAY_MS;

/** Correspondence challenges wait days for an answer; the others, two hours. */
export const challengeTtl = (settings: GameSettings): number => (settings.daysPerMove ? CORRESPONDENCE_WAIT : CHALLENGE_TTL);

const samePerson = (a: Player, b: Player) => a.sessionId === b.sessionId || (a.userId !== null && a.userId === b.userId);

export class Lobby {
  readonly #seeks = new Map<string, Seek>();
  readonly #challenges = new Map<string, Challenge>();
  readonly #games: Games;
  readonly #users: Users;
  readonly #options: LobbyOptions;

  constructor(games: Games, users: Users, options: LobbyOptions) {
    this.#games = games;
    this.#users = users;
    this.#options = options;
    for (const challenge of options.challengeStore?.all() ?? []) this.#challenges.set(challenge.id, challenge);
    for (const seek of options.seekStore?.all() ?? []) this.#seeks.set(seek.id, seek);
  }

  /** Saves a correspondence challenge's new state, then tells whoever follows it. */
  #changed(challenge: Challenge): void {
    if (challenge.settings.daysPerMove) this.#options.challengeStore?.save(challenge);
    this.#options.onChallengeChange(challenge);
  }

  #sidelined(player: Player): boolean {
    return player.userId !== null && (this.#options.sidelined?.(player.userId) ?? false);
  }

  #ratedBlocked(player: Player, settings: GameSettings): boolean {
    return settings.rated && player.userId !== null && (this.#options.ratedBlocked?.(player.userId) ?? false);
  }

  /** What a player opened that cannot start a game now, so nobody is paired with it: they are kept out of new games, or of rated ones. */
  #held(owner: Player, settings: GameSettings): boolean {
    return this.#sidelined(owner) || this.#ratedBlocked(owner, settings);
  }

  /** Two signed-in players where one blocked the other are never put in a game together. */
  #apart(a: Player, b: Player): boolean {
    return a.userId !== null && b.userId !== null && this.#users.social.isBlocked(a.userId, b.userId);
  }

  #dropSeek(seek: Seek): void {
    this.#seeks.delete(seek.id);
    if (seek.settings.daysPerMove) this.#options.seekStore?.delete(seek.id);
  }

  /** A seek still waiting for an opponent. */
  seek(id: string): Seek | undefined {
    return this.#seeks.get(id);
  }

  /**
   * Pairs with a compatible open seek, or opens a new one. `canWait` says whether the owner has a live connection:
   * a waiting live seek is removed when its owner disconnects, so one created without a connection would never expire.
   * A correspondence seek waits up to `CORRESPONDENCE_WAIT_DAYS`, online or not, as on lichess.
   */
  createSeek(owner: Player, settings: GameSettings, canWait: boolean): { seekId: string } | { gameId: string } | ErrorCode {
    const correspondence = Boolean(settings.daysPerMove);
    if (correspondence && !owner.userId) return 'correspondenceNeedsAccount';
    if (settings.rated && !owner.userId) return 'loginForRated';
    if (this.#ratedBlocked(owner, settings)) return 'ratedBlocked';
    this.sweep();
    const match = [...this.#seeks.values()].find(
      (seek) =>
        !samePerson(seek.owner, owner) && compatible(seek.settings, settings) && !this.#apart(seek.owner, owner) && !this.#held(seek.owner, seek.settings),
    );
    if (match) {
      this.#dropSeek(match);
      const merged: GameSettings = {
        ...match.settings,
        color: match.settings.color === 'random' && settings.color !== 'random' ? opposite(settings.color) : match.settings.color,
      };
      const room = this.#start(merged, match.owner, owner);
      this.#options.onSeekStarted?.(match.id, room.id);
      this.#options.onSeeksChange();
      return { gameId: room.id };
    }
    if (!canWait && !correspondence) return 'connectionRequired';
    // Counted apart, so seeks waiting days for an answer never keep a player from a quick game.
    const mine = [...this.#seeks.values()].filter((seek) => samePerson(seek.owner, owner) && Boolean(seek.settings.daysPerMove) === correspondence);
    if (mine.length >= MAX_SEEKS_PER_PLAYER) return 'tooManySeeks';
    const seek: Seek = { id: randomId(8), settings, owner, createdAt: this.#options.now() };
    this.#seeks.set(seek.id, seek);
    if (correspondence) this.#options.seekStore?.save(seek);
    this.#options.onSeeksChange();
    return { seekId: seek.id };
  }

  acceptSeek(id: string, player: Player): { gameId: string } | ErrorCode {
    const seek = this.#seeks.get(id);
    if (!seek || this.#held(seek.owner, seek.settings)) return 'seekUnavailable';
    if (samePerson(seek.owner, player)) return 'ownSeek';
    if (this.#apart(seek.owner, player)) return 'blockedPlayer';
    if (seek.settings.daysPerMove && !player.userId) return 'correspondenceNeedsAccount';
    if (seek.settings.rated && !player.userId) return 'loginForRated';
    if (this.#ratedBlocked(player, seek.settings)) return 'ratedBlocked';
    this.#dropSeek(seek);
    const room = this.#start(seek.settings, seek.owner, player);
    this.#options.onSeekStarted?.(seek.id, room.id);
    this.#options.onSeeksChange();
    return { gameId: room.id };
  }

  cancelSeek(id: string, player: Player): boolean {
    const seek = this.#seeks.get(id);
    if (!seek || !samePerson(seek.owner, player)) return false;
    this.#dropSeek(seek);
    this.#options.onSeeksChange();
    return true;
  }

  /** Moves anonymous seeks and challenges to a new session id after login, signup or logout. */
  rebindSession(from: string, to: string): void {
    for (const item of [...this.#seeks.values(), ...this.#challenges.values()]) {
      if (item.owner.sessionId === from && item.owner.userId === null) item.owner = { ...item.owner, sessionId: to };
    }
  }

  /** Drops everything a deleted account had open in the lobby. */
  removeUser(userId: string): void {
    for (const [id, seek] of this.#seeks) if (seek.owner.userId === userId) this.#seeks.delete(id);
    this.#options.seekStore?.deleteForUser(userId);
    for (const [id, challenge] of this.#challenges) {
      const involved = challenge.owner.userId === userId || challenge.destination?.id === userId;
      if (involved && challenge.status === 'open') {
        challenge.status = 'canceled';
        this.#changed(challenge);
      }
      // Nothing of a deleted account stays on disk: its correspondence challenges go, answered or not.
      if (involved && challenge.settings.daysPerMove) this.#challenges.delete(id);
    }
    this.#options.challengeStore?.deleteForUser(userId);
    this.#options.onSeeksChange();
  }

  /** A suspended account: its seeks go and its open challenges, sent or received, are canceled. */
  cancelUser(userId: string): void {
    for (const seek of [...this.#seeks.values()]) if (seek.owner.userId === userId) this.#dropSeek(seek);
    for (const challenge of this.#challenges.values()) {
      if ((challenge.owner.userId === userId || challenge.destination?.id === userId) && challenge.status === 'open') {
        challenge.status = 'canceled';
        this.#changed(challenge);
      }
    }
    this.#options.onSeeksChange();
  }

  /** A new block: the open challenges sent between the two, either way, are canceled. */
  cancelBetween(a: string, b: string): void {
    for (const challenge of this.#challenges.values()) {
      const owner = challenge.owner.userId;
      const target = challenge.destination?.id;
      if (challenge.status === 'open' && ((owner === a && target === b) || (owner === b && target === a))) {
        challenge.status = 'canceled';
        this.#changed(challenge);
      }
    }
  }

  /** A renamed account, in the seeks and challenges kept in memory (the stored ones are renamed with the account). */
  renameUser(userId: string, name: string): void {
    for (const item of [...this.#seeks.values(), ...this.#challenges.values()]) {
      if (item.owner.userId === userId) item.owner = { ...item.owner, name };
    }
    for (const [id, challenge] of this.#challenges) {
      if (challenge.destination?.id === userId) this.#challenges.set(id, { ...challenge, destination: { ...challenge.destination, name } });
    }
    this.#options.onSeeksChange();
  }

  /**
   * A player lost their last connection: what they opened that needs them there to start the game goes, as on lichess,
   * unless they come back within `AWAY_GRACE_MS` (see `sweep`): their live seeks and the live challenges they sent from
   * a profile. Links stay, as they are meant to be shared and opened later, and correspondence ones wait for an answer.
   */
  ownerLeft(sessionId: string): void {
    const now = this.#options.now();
    for (const item of this.#needingOwner(sessionId)) item.leftAt ??= now;
  }

  /** The player is connected again: what they opened stays. */
  ownerBack(sessionId: string): void {
    for (const item of this.#needingOwner(sessionId)) delete item.leftAt;
  }

  #needingOwner(sessionId: string): Array<Seek | Challenge> {
    const sent = [...this.#challenges.values()].filter((challenge) => challenge.status === 'open' && challenge.destination);
    return [...this.#seeks.values(), ...sent].filter((item) => item.owner.sessionId === sessionId && !item.settings.daysPerMove);
  }

  seekViews(viewer: Player): SeekView[] {
    return this.seekLister()(viewer);
  }

  /** The open seeks for many viewers: each seek is read once, whoever sees it. */
  seekLister(): (viewer: Player) => SeekView[] {
    const seeks = [...this.#seeks.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((seek) => ({
        owner: seek.owner,
        held: this.#held(seek.owner, seek.settings),
        view: { id: seek.id, settings: seek.settings, player: this.#opponent(seek.owner, seek.settings), createdAt: seek.createdAt },
      }));
    return (viewer) => {
      const apart = viewer.userId && seeks.length ? this.#users.social.apartFrom(viewer.userId) : null;
      return seeks.flatMap(({ owner, held, view }): SeekView[] => {
        const mine = samePerson(owner, viewer);
        return (!mine && held) || (owner.userId && apart?.has(owner.userId)) ? [] : [{ ...view, mine }];
      });
    };
  }

  createChallenge(owner: Player, settings: GameSettings, destination: UserRef | null = null): Challenge | ErrorCode {
    if (settings.daysPerMove && !owner.userId) return 'correspondenceNeedsAccount';
    if (settings.rated && !owner.userId) return 'loginForRated';
    if (this.#ratedBlocked(owner, settings)) return 'ratedBlocked';
    this.sweep();
    // A new challenge to the same player takes the place of the one before, so sending it again fills no limit.
    const replaced = destination ? this.#sentTo(owner, destination.id) : [];
    if (destination) {
      const open = [...this.#challenges.values()].filter((c) => c.status === 'open' && c.destination && !replaced.includes(c));
      if (open.filter((c) => samePerson(c.owner, owner)).length >= MAX_DIRECTED_SENT) return 'tooManyChallenges';
      if (open.filter((c) => c.destination!.id === destination.id).length >= MAX_DIRECTED_RECEIVED) return 'tooManyChallenges';
    }
    const mine = [...this.#challenges.values()].filter((c) => samePerson(c.owner, owner));
    const links = mine.filter((c) => c.status === 'open' && !c.destination && Boolean(c.settings.daysPerMove) === Boolean(settings.daysPerMove));
    if (!destination && links.length >= MAX_LINKS) return 'tooManyChallenges';
    for (const closed of mine.filter((c) => c.status !== 'open').slice(0, -MAX_CLOSED)) this.#forget(closed);
    const challenge: Challenge = {
      id: randomId(8),
      settings,
      owner,
      destination,
      createdAt: this.#options.now(),
      status: 'open',
      gameId: null,
    };
    this.#challenges.set(challenge.id, challenge);
    if (settings.daysPerMove) this.#options.challengeStore?.save(challenge);
    for (const earlier of replaced) {
      earlier.status = 'canceled';
      this.#changed(earlier);
    }
    return challenge;
  }

  #sentTo(owner: Player, userId: string): Challenge[] {
    return [...this.#challenges.values()].filter((c) => c.status === 'open' && c.destination?.id === userId && samePerson(c.owner, owner));
  }

  /**
   * The sender's own open challenges that fill the limit a new one would be refused for: those sent to other players, or
   * the links of the same pace. Empty when the limit is the receiver's, which the sender can do nothing about.
   */
  blocking(owner: Player, settings: GameSettings, destination: UserRef | null): Challenge[] {
    this.sweep();
    const open = [...this.#challenges.values()].filter((c) => c.status === 'open' && samePerson(c.owner, owner));
    if (destination) {
      const sent = open.filter((c) => c.destination && c.destination.id !== destination.id);
      return sent.length >= MAX_DIRECTED_SENT ? sent : [];
    }
    const links = open.filter((c) => !c.destination && Boolean(c.settings.daysPerMove) === Boolean(settings.daysPerMove));
    return links.length >= MAX_LINKS ? links : [];
  }

  #forget(challenge: Challenge): void {
    this.#challenges.delete(challenge.id);
    if (challenge.settings.daysPerMove) this.#options.challengeStore?.delete(challenge.id);
  }

  challenge(id: string): Challenge | undefined {
    this.sweep();
    return this.#challenges.get(id);
  }

  acceptChallenge(id: string, player: Player): { gameId: string } | ErrorCode {
    this.sweep();
    const challenge = this.#challenges.get(id);
    if (!challenge || challenge.status !== 'open' || this.#held(challenge.owner, challenge.settings)) return 'challengeUnavailable';
    if (samePerson(challenge.owner, player)) return 'ownChallenge';
    if (challenge.destination && challenge.destination.id !== player.userId) return 'notYourChallenge';
    if (this.#apart(challenge.owner, player)) return 'blockedPlayer';
    if (challenge.settings.daysPerMove && !player.userId) return 'correspondenceNeedsAccount';
    if (challenge.settings.rated && !player.userId) return 'loginForRated';
    if (this.#ratedBlocked(player, challenge.settings)) return 'ratedBlocked';
    // No longer open before the game starts, which cancels the other challenges its players sent.
    challenge.status = 'accepted';
    const room = this.#start(challenge.settings, challenge.owner, player);
    challenge.gameId = room.id;
    this.#changed(challenge);
    this.#options.onSeeksChange();
    return { gameId: room.id };
  }

  cancelChallenge(id: string, player: Player): boolean {
    const challenge = this.#challenges.get(id);
    if (!challenge || challenge.status !== 'open' || !samePerson(challenge.owner, player)) return false;
    challenge.status = 'canceled';
    this.#changed(challenge);
    return true;
  }

  /** The receiver turns down a challenge sent from a profile. */
  declineChallenge(id: string, player: Player): boolean {
    this.sweep();
    const challenge = this.#challenges.get(id);
    if (!challenge || challenge.status !== 'open' || !challenge.destination || challenge.destination.id !== player.userId) return false;
    challenge.status = 'declined';
    this.#changed(challenge);
    return true;
  }

  /** Open challenges sent to a user, oldest first. */
  incomingFor(userId: string): Challenge[] {
    this.sweep();
    return [...this.#challenges.values()].filter((challenge) => challenge.status === 'open' && challenge.destination?.id === userId);
  }

  challengeView(challenge: Challenge, viewer: Player): ChallengeView {
    const destination = challenge.destination;
    return {
      id: challenge.id,
      settings: challenge.settings,
      challenger: this.#opponent(challenge.owner, challenge.settings),
      destination: destination ? this.#opponent({ userId: destination.id, name: destination.name }, challenge.settings) : null,
      mine: samePerson(challenge.owner, viewer),
      status: challenge.status,
      gameId: challenge.gameId,
    };
  }

  get seekCount(): number {
    return this.#seeks.size;
  }

  #opponent(player: Pick<Player, 'userId' | 'name'>, settings: GameSettings): Opponent {
    const stored = player.userId ? this.#users.rating(player.userId, settings.mode) : null;
    return {
      name: player.name,
      user: player.userId ? { id: player.userId, name: player.name } : null,
      rating: stored ? Math.round(stored.rating) : null,
      provisional: stored ? stored.deviation > PROVISIONAL_DEVIATION : false,
      look: player.userId ? this.#users.looks.look(player.userId) : null,
    };
  }

  #start(settings: GameSettings, owner: Player, acceptor: Player): GameRoom {
    const ownerColor = pickColor(settings.color, this.#options.random);
    const room = this.#games.create({
      mode: settings.mode,
      rated: settings.rated,
      timeControl: settings.timeControl,
      daysPerMove: settings.daysPerMove,
      // A blind draft plays as a free draft once revealed.
      freeDraft: settings.freeDraft || settings.blindDraft,
      blindDraft: settings.blindDraft,
      doneWithLast: settings.doneWithLast,
      fullDraft: settings.fullDraft,
      afterDraft: settings.afterDraft,
      partialBetrayal: settings.partialBetrayal,
      firstPlayer: settings.randomFirst ? pickColor('random', this.#options.random) : 'white',
      players: ownerColor === 'white' ? { white: owner, black: acceptor } : { white: acceptor, black: owner },
    });
    if (!settings.daysPerMove) this.#stopSeeking([owner, acceptor]);
    this.#options.onGameStart(room);
    return room;
  }

  /**
   * A live game of these players started outside the lobby (a tournament, a scheduled game, a rematch): what they had
   * open for another live one goes.
   */
  playing(players: readonly Player[]): void {
    if (this.#stopSeeking(players)) this.#options.onSeeksChange();
  }

  /**
   * Players stop looking for live games once one starts, so they are never put into two at once: their live seeks go,
   * and the live challenges they sent from a profile are canceled (links stay: they are meant to be opened later). A
   * correspondence game keeps no one busy, so correspondence seeks and challenges always wait for an answer. Returns
   * whether a seek went.
   */
  #stopSeeking(players: readonly Player[]): boolean {
    const theirs = (owner: Player) => players.some((player) => samePerson(owner, player));
    const seeks = [...this.#seeks.values()].filter((seek) => !seek.settings.daysPerMove && theirs(seek.owner));
    for (const seek of seeks) this.#dropSeek(seek);
    const sent = [...this.#challenges.values()].filter((c) => c.status === 'open' && c.destination && !c.settings.daysPerMove && theirs(c.owner));
    for (const challenge of sent) {
      challenge.status = 'canceled';
      this.#changed(challenge);
    }
    return seeks.length > 0;
  }

  /**
   * Cancels open challenges past their TTL, or whose sender did not come back (telling whoever watches them, like a
   * cancel by the owner), and forgets challenges a TTL after that, so an old link still says it was canceled for a while.
   * Also removes correspondence seeks nobody accepted in time, and live seeks whose owner did not come back. Runs before
   * every read and on a timer, so whether a challenge or seek is still open never depends on unrelated activity.
   */
  sweep(): void {
    const now = this.#options.now();
    const gone = ({ leftAt }: { readonly leftAt?: number }) => leftAt !== undefined && now - leftAt >= AWAY_GRACE_MS;
    const expired: Challenge[] = [];
    for (const challenge of this.#challenges.values()) {
      const age = now - challenge.createdAt;
      const ttl = challengeTtl(challenge.settings);
      if (age >= 2 * ttl) this.#forget(challenge);
      else if (challenge.status === 'open' && (age >= ttl || gone(challenge))) {
        challenge.status = 'canceled';
        expired.push(challenge);
      }
    }
    // Notified after the loop: listeners read the lobby again (the receiver's list), which sweeps once more.
    for (const challenge of expired) this.#changed(challenge);
    const stale = [...this.#seeks.values()].filter((seek) => (seek.settings.daysPerMove ? now - seek.createdAt >= CORRESPONDENCE_WAIT : gone(seek)));
    for (const seek of stale) this.#dropSeek(seek);
    if (stale.length > 0) this.#options.onSeeksChange();
  }
}

const compatible = (a: GameSettings, b: GameSettings): boolean =>
  a.mode === b.mode &&
  a.rated === b.rated &&
  a.freeDraft === b.freeDraft &&
  a.doneWithLast === b.doneWithLast &&
  a.fullDraft === b.fullDraft &&
  a.afterDraft === b.afterDraft &&
  a.blindDraft === b.blindDraft &&
  a.partialBetrayal === b.partialBetrayal &&
  a.randomFirst === b.randomFirst &&
  sameTimeControl(a.timeControl, b.timeControl) &&
  a.daysPerMove === b.daysPerMove &&
  (a.color === 'random' || b.color === 'random' || a.color !== b.color);
