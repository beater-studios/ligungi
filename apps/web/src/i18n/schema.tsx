// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color } from '@ligungi/engine';
import type { ComponentChildren, VNode } from 'preact';
import { LESSON_STAGE_IDS } from '@ligungi/content';
import { STUDIO } from './content/shared.tsx';

/**
 * What the code needs to know about the messages that are not plain text: the arguments of each message, in the order
 * the code passes them (the message names them, so a translation can put them in any order), the tags a rich message
 * turns into markup, and the messages that are lists, one item per line. Every other key in the locale files is plain
 * text. The English file (locales/en.json) is the source of the keys; test/i18n.test.ts checks that both agree.
 */

declare const signature: unique symbol;

type Names<A extends readonly unknown[]> = { readonly [K in keyof A]: string };

/** Turns the text inside `<tag>…</tag>` into markup. */
export type Tag = (children: ComponentChildren) => VNode;

export interface TextSpec<A extends readonly unknown[]> {
  readonly kind: 'text';
  readonly names: readonly string[];
  /** Starts with a capital letter even when the first argument does not (a piece name put first). */
  readonly sentence: boolean;
  readonly [signature]?: A;
}

export interface RichSpec<A extends readonly unknown[]> {
  readonly kind: 'rich';
  readonly names: readonly string[];
  readonly tags: Readonly<Record<string, Tag>>;
  readonly [signature]?: A;
}

/** One item per line: `lines` keeps as many items as the English text has, `words` any number (other words a player may type). */
export type ListSpec = { readonly kind: 'lines' } | { readonly kind: 'words' };

export type Spec = TextSpec<readonly unknown[]> | RichSpec<readonly unknown[]> | ListSpec;

const text = <A extends readonly unknown[]>(...names: Names<A>): TextSpec<A> => ({ kind: 'text', names, sentence: false });
const sentence = <A extends readonly unknown[]>(spec: TextSpec<A>): TextSpec<A> => ({ ...spec, sentence: true });
const rich = <A extends readonly unknown[]>(tags: Readonly<Record<string, Tag>>, ...names: Names<A>): RichSpec<A> => ({ kind: 'rich', names, tags });
const lines: ListSpec = { kind: 'lines' };
const words: ListSpec = { kind: 'words' };

const internal =
  (href: string): Tag =>
  (children) => <a href={href}>{children}</a>;
const external =
  (href: string): Tag =>
  (children) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
const bold: Tag = (children) => <b>{children}</b>;
const strong: Tag = (children) => <strong>{children}</strong>;
const onlineCount: Tag = (children) => <strong class="ligungi-friends-page__online">{children}</strong>;
const AUTH = { login: internal('/login'), signup: internal('/signup') };

export const SCHEMA = {
  win: text<[winner: Color, reason: string]>('winner', 'reason'),
  draw: text<[reason: string]>('reason'),
  turnStatus: text<[draft: boolean, color: Color, note: 'you' | 'thinking' | null]>('draft', 'color', 'note'),
  daysPerMove: text<[n: number]>('n'),
  days: text<[n: number]>('n'),

  'nav.turnAgainst': text<[name: string]>('name'),
  'nav.timeLeft': text<[time: string]>('time'),
  'nav.newNotices': text<[n: number]>('n'),

  'footer.studio': rich<[]>({ studio: external(STUDIO) }),

  'consent.text': rich<[]>({ privacy: internal('/privacy') }),
  'study.quoteHelp': rich<[]>({ terms: internal('/terms') }),

  'seo.subpages.lesson': text<[stage: string]>('stage'),
  'seo.subpages.practice': text<[position: string]>('position'),
  'seo.subpages.ranking': text<[mode: string]>('mode'),
  'seo.subpages.rankingDescription': text<[mode: string]>('mode'),
  'seo.titles.profile': text<[name: string]>('name'),
  'overlay.title': text<[name: string]>('name'),
  'arenaOverlay.joined': text<[count: number]>('count'),
  'arenaOverlay.more': text<[n: number]>('n'),
  'arenaOverlay.hours': text<[n: number]>('n'),
  'arenaOverlay.atLeast': text<[min: number]>('min'),
  'arenaOverlay.ofPlayers': text<[count: number, min: number]>('count', 'min'),
  'arenaOverlay.missing': text<[n: number]>('n'),
  'arenaOverlay.cancelsIn': text<[time: string]>('time'),
  'arenaOverlay.canceledWhy': text<[min: number, count: number]>('min', 'count'),
  'arenaOverlay.show': text<[white: string, black: string]>('white', 'black'),
  'arenaOverlay.placePoints': text<[place: number, points: number]>('place', 'points'),
  'arenaOverlay.keepOpen': text<[address: string]>('address'),
  'arenaOverlay.points': text<[n: number]>('n'),
  'holiday.intro': text<[date: string]>('date'),
  'seo.titles.insights': text<[name: string]>('name'),

  'account.bioHelp': text<[used: number, max: number]>('used', 'max'),
  'account.linkRemove': text<[site: string]>('site'),
  'account.discord.linked': text<[name: string]>('name'),
  'account.discord.rank': text<[rank: string]>('rank'),
  'account.discord.verified': text<[role: string]>('role'),
  'account.discord.ranksHelp': text<[role: string]>('role'),
  'account.discord.rangeFrom': text<[min: string]>('min'),
  'account.discord.rangeBetween': text<[min: string, max: string]>('min', 'max'),
  'account.discord.rangeBelow': text<[max: string]>('max'),
  'account.sessionDates': text<[since: string, active: string]>('since', 'active'),
  'account.twoFactorOn': text<[left: number]>('left'),
  'account.twoFactorSignedOut': text<[n: number]>('n'),
  'account.recoveryFile': text<[name: string]>('name'),

  'panels.tower': text<[n: number]>('n'),
  'panels.level': text<[n: number]>('n'),
  'panels.draftCount': text<[board: number, hand: number]>('board', 'hand'),

  'home.waiting': text<[n: number]>('n'),
  'home.online': text<[n: number]>('n'),
  'home.lessonsDone': text<[done: number, total: number]>('done', 'total'),
  'home.newcomer': rich<[]>({ lesson: internal(`/lessons/${LESSON_STAGE_IDS[0]}`), computer: internal('/computer') }),

  'create.incrementText': text<[minutes: number, seconds: number]>('minutes', 'seconds'),
  'create.byoyomiText': text<[minutes: number, seconds: number, periods: number]>('minutes', 'seconds', 'periods'),
  'create.challengeTitle': text<[name: string]>('name'),
  'create.scheduleHelp': text<[zone: string]>('zone'),
  'create.discordHelp': text<[name: string]>('name'),
  'create.discordHelpScheduled': text<[name: string]>('name'),
  'home.joinTitle': text<[name: string]>('name'),

  'challenge.yourDirect': text<[name: string]>('name'),
  'challenge.challengesYou': rich<[name: ComponentChildren]>({}, 'name'),
  'challenge.challengesOther': rich<[name: ComponentChildren, other: string]>({}, 'name', 'other'),
  'challenge.rating': text<[rating: number, mode: string]>('rating', 'mode'),
  'challenge.ratedLogin': rich<[]>(AUTH),
  'challenge.waitingFor': text<[name: string]>('name'),
  'challenge.declinedBy': text<[name: string]>('name'),
  'challenge.youPlay': text<[color: string]>('color'),
  'study.byAuthor': text<[name: string]>('name'),
  'study.listedFrom': text<[date: string]>('date'),
  'study.listedFromShort': text<[date: string]>('date'),

  'auth.pitchItems': lines,
  'auth.suspended': text<[until: string, reason: string]>('until', 'reason'),
  'auth.suspendedForever': text<[reason: string]>('reason'),

  'chat.phrasesOnly': text<[date: string]>('date'),
  'chat.unread': text<[n: number]>('n'),
  'chat.suspendedUntil': text<[date: string]>('date'),
  'game.heading': text<[white: string, black: string]>('white', 'black'),
  'game.giveTime': text<[seconds: number]>('seconds'),
  'game.periodsLeft': text<[n: number]>('n'),
  'game.premove': text<[move: string]>('move'),
  'game.spectators': text<[n: number]>('n'),
  'game.winTitle': text<[winner: Color]>('winner'),
  'game.byReason': text<[reason: string]>('reason'),

  'computer.fromPosition': text<[mode: string, turn: Color]>('mode', 'turn'),
  'computer.bot': text<[level: number]>('level'),
  'computer.strengthHints.casual': text<[seconds: number]>('seconds'),
  'computer.strengthHints.focused': text<[seconds: number]>('seconds'),
  'computer.strengthHints.sharp': text<[seconds: number]>('seconds'),
  'computer.strengthHints.awakened': text<[seconds: number]>('seconds'),
  'computer.komugiBot': text<[strength: string]>('strength'),
  'computer.komugiDownloadingPercent': text<[percent: number]>('percent'),
  'discordActivity.youPlay': text<[color: string]>('color'),
  'discordActivity.moves': text<[plies: number]>('plies'),
  'discordActivity.openSite': text<[site: string]>('site'),
  'discordActivity.raceJoin': text<[players: number]>('players'),

  'analysis.importErrors.badMode': text<[line: number, text: string]>('line', 'text'),
  'analysis.importErrors.badFen': text<[line: number, text: string]>('line', 'text'),
  'analysis.importErrors.unreadable': text<[line: number, text: string]>('line', 'text'),
  'analysis.importErrors.illegal': text<[line: number, text: string]>('line', 'text'),
  'analysis.importErrors.ambiguous': text<[line: number, text: string]>('line', 'text'),
  'analysis.importErrors.afterEnd': text<[line: number, text: string]>('line', 'text'),
  'puzzleRanking.detail': text<[solved: number, accuracy: number]>('solved', 'accuracy'),
  'puzzleRanking.yourRating': text<[joined: boolean, place: number, rating: number]>('joined', 'place', 'rating'),
  'puzzleRanking.yourSolved': text<[joined: boolean, place: number, solved: number]>('joined', 'place', 'solved'),
  'puzzleRanking.provisional': text<[rating: number]>('rating'),
  'puzzleRanking.login': rich<[]>({ login: internal('/login') }),
  'puzzleRanking.invite': text<[place: number]>('place'),
  'analysis.evaluation.score': text<[percent: number]>('percent'),
  'analysis.evaluation.chances': text<[white: number, draw: number, black: number]>('white', 'draw', 'black'),
  'analysis.evaluation.mate': text<[side: Color, moves: number]>('side', 'moves'),
  'analysis.evaluation.play': text<[move: string]>('move'),
  'analysis.fromGame': rich<[link: ComponentChildren]>({}, 'link'),

  'crosstable.draws': text<[n: number]>('n'),
  'crosstable.win': text<[name: string]>('name'),
  'crosstable.games': text<[n: number]>('n'),
  'crosstable.winsLabel': text<[n: number]>('n'),
  'crosstable.recentOf': text<[name: string]>('name'),

  'profile.puzzlesSolved': text<[solved: number, total: number]>('solved', 'total'),
  'profile.allPlaying': text<[n: number]>('n'),
  'profile.puzzlesAll': text<[n: number]>('n'),
  'profile.memberSince': text<[date: string]>('date'),
  'profile.followers': text<[n: number]>('n'),
  'profile.lengthUpTo': text<[n: number]>('n'),
  'profile.lengthBetween': text<[from: number, to: number]>('from', 'to'),
  'profile.lengthOver': text<[n: number]>('n'),
  'profile.chartLabel': text<[mode: string, games: number, from: number, to: number, peak: number]>('mode', 'games', 'from', 'to', 'peak'),
  'profile.against': text<[name: string]>('name'),
  'profile.moves': text<[n: number]>('n'),
  'profile.ratedGames': text<[n: number]>('n'),
  'profile.inactiveHint': text<[days: number]>('days'),
  'profile.record': text<[wins: number, draws: number, losses: number]>('wins', 'draws', 'losses'),

  'players.heroTitle': text<[online: number, free: number]>('online', 'free'),
  'players.heroText': text<[playing: number]>('playing'),
  'players.recentWinner': text<[name: string]>('name'),
  'players.positionTitle': text<[mode: string]>('mode'),
  'players.distributionTitle': text<[mode: string]>('mode'),
  'players.noRating': text<[mode: string]>('mode'),
  'players.yourPosition': text<[rating: number, percent: number]>('rating', 'percent'),
  'players.viewRanking': text<[mode: string]>('mode'),
  'players.band': text<[from: number, to: number, n: number]>('from', 'to', 'n'),
  'players.chartLabel': text<[mode: string, total: number]>('mode', 'total'),

  'ranking.trendLabel': text<[change: number]>('change'),
  'ranking.inRanking': text<[n: number]>('n'),
  'ranking.playerCount': text<[n: number]>('n'),
  'ranking.detail': text<[games: number, wins: number, draws: number, losses: number]>('games', 'wins', 'draws', 'losses'),
  'ranking.range': text<[from: number, to: number, total: number]>('from', 'to', 'total'),
  'ranks.kyu': text<[level: number]>('level'),
  'ranks.dan': text<[level: number]>('level'),
  'ranks.kyuShort': text<[level: number]>('level'),
  'ranks.danShort': text<[level: number]>('level'),

  'friends.login': rich<[]>(AUTH),
  'friends.summary': rich<[n: number, online: number]>({ strong, online: onlineCount }, 'n', 'online'),

  'create.rules.active': text<[n: number]>('n'),
  'info.updated': text<[date: string]>('date'),
  'press.downloadLabel': text<[name: string, size: string]>('name', 'size'),
  'press.themed': text<[name: string, theme: string]>('name', 'theme'),

  'lessons.stage': text<[n: number]>('n'),
  'lessons.exerciseOf': text<[n: number, total: number]>('n', 'total'),
  'lessons.stars': text<[n: number, max: number]>('n', 'max'),
  'lessons.moves': text<[n: number]>('n'),
  'lessons.par': text<[n: number]>('n'),

  'explorer.games': text<[n: number]>('n'),
  'explorer.resultsLabel': text<[white: number, draws: number, black: number]>('white', 'draws', 'black'),
  'explorer.updated': text<[date: string]>('date'),

  'coordinates.best': text<[n: number]>('n'),
  'coordinates.score': text<[n: number]>('n'),
  'coordinates.result': text<[n: number]>('n'),

  'puzzleRuns.bonus': text<[seconds: number]>('seconds'),
  'puzzleRuns.penalty': text<[seconds: number]>('seconds'),
  'racer.waitingCount': text<[n: number]>('n'),
  'racer.startsIn': text<[seconds: number]>('seconds'),
  'racer.guest': text<[n: number]>('n'),
  'racer.winner': text<[name: string]>('name'),

  'practice.goalMate': text<[n: number]>('n'),
  'practice.goalWin': text<[n: number]>('n'),
  'practice.goalSurvive': text<[n: number]>('n'),
  'practice.movesUsed': text<[used: number, limit: number]>('used', 'limit'),
  'practice.doneIn': text<[n: number]>('n'),
  'practice.won': text<[n: number]>('n'),

  'puzzles.taskMate': text<[color: Color, n: number]>('color', 'n'),
  'puzzles.taskMaterial': text<[color: Color]>('color'),
  'puzzles.taskInMode': text<[mode: string, task: string]>('mode', 'task'),
  'puzzles.progress': text<[solved: number, total: number]>('solved', 'total'),
  'puzzles.ratingChange': text<[change: string, rating: number]>('change', 'rating'),
  'puzzles.details': text<[id: string, rating: number, plays: number]>('id', 'rating', 'plays'),
  'puzzles.fromGame': rich<[game: ComponentChildren]>({}, 'game'),
  'puzzles.ratingSummary': text<[games: number, rate: number]>('games', 'rate'),

  'tv.liveCount': text<[n: number]>('n'),
  'profile.toMove': text<[name: string]>('name'),
  'tv.move': text<[n: number]>('n'),

  'report.title': text<[name: string]>('name'),
  'report.chapter': text<[name: string]>('name'),

  'study.chapterCount': text<[n: number]>('n'),
  'study.likeCount': text<[n: number]>('n'),
  'study.likeAria': text<[n: number]>('n'),
  'study.by': rich<[name: ComponentChildren]>({}, 'name'),
  'study.chapterNumber': text<[n: number]>('n'),
  'study.counts': text<[arrows: number, arrowsMax: number, squares: number, squaresMax: number]>('arrows', 'arrowsMax', 'squares', 'squaresMax'),
  'study.limit': text<[arrows: number, squares: number]>('arrows', 'squares'),
  'study.updated': text<[time: string]>('time'),

  'mod.reportedBy': text<[reporter: string, date: string]>('reporter', 'date'),
  'mod.blurs': text<[name: string, target: number, opponent: number]>('name', 'target', 'opponent'),
  'mod.puzzleOpinion': text<[down: number, up: number]>('down', 'up'),
  'mod.fastRun': text<[solved: number, seconds: number]>('solved', 'seconds'),
  'mod.closedBy': text<[moderator: string, date: string]>('moderator', 'date'),
  'mod.suspendedUntil': text<[date: string]>('date'),
  'mod.reasonLabel': text<[reason: string]>('reason'),
  'mod.chatSuspendedUntil': text<[date: string]>('date'),
  'mod.openReports': text<[n: number]>('n'),
  'mod.days': text<[n: number]>('n'),

  'editor.addToHand': text<[name: string]>('name'),
  'editor.removeFromHand': text<[name: string]>('name'),
  'editor.square': text<[square: string, contents: string]>('square', 'contents'),
  'editor.problems.marshalCount': text<[color: string, count: number]>('color', 'count'),
  'editor.problems.marshalInHand': text<[color: string]>('color'),
  'editor.problems.tooMany': text<[color: string, piece: string, count: number, max: number]>('color', 'piece', 'count', 'max'),
  'editor.problems.tooHigh': text<[square: string, height: number, max: number]>('square', 'height', 'max'),
  'editor.problems.marshalCovered': text<[square: string]>('square'),
  'editor.problems.marshalStacked': text<[square: string]>('square'),
  'editor.problems.waitingInCheck': text<[color: string]>('color'),
  'editor.problems.doneWithMarshalInHand': text<[color: string]>('color'),
  'editor.problems.doneToMove': text<[color: string]>('color'),
  'editor.problems.outsideDraftZone': text<[square: string]>('square'),

  'trainer.level': text<[n: number]>('n'),

  'learn.objective': rich<[]>({ b: bold }),
  'learn.towers': lines,
  'learn.setup': rich<[]>({ b: bold }),
  'learn.tier': text<[n: number]>('n'),

  'notices.follow': text<[name: string]>('name'),
  'notices.reportClosed': text<[name: string]>('name'),
  'notices.chatSuspended': text<[days: number]>('days'),
  'notices.renamed': text<[name: string]>('name'),
  'notices.studyHidden': text<[title: string]>('title'),
  'notices.studyRestored': text<[title: string]>('title'),
  'notices.studyDeleted': text<[title: string]>('title'),
  'notices.studyDrawingsCleared': text<[title: string]>('title'),
  'notices.arenaResult': text<[place: number, players: number]>('place', 'players'),
  'notices.arenaTrophy': text<[place: number, players: number]>('place', 'players'),

  'arena.waitingStart': text<[min: number]>('min'),
  'arena.loginToJoin': rich<[]>({ login: AUTH.login }),
  'arena.minPlayers': text<[min: number, count: number]>('min', 'count'),
  'arena.prizes': text<[prize: string]>('prize'),
  'arena.minutes': text<[n: number]>('n'),
  'arena.how': lines,
  'arena.timezone': text<[zone: string]>('zone'),
  'arena.playersTitle': text<[count: number]>('count'),
  'arena.ongoing': text<[count: number]>('count'),
  'arena.tieLine': text<[ahead: string, behind: string, by: string]>('ahead', 'behind', 'by'),
  'arena.gamesLeft': text<[count: number]>('count'),
  'arena.waitSeconds': text<[n: number]>('n'),
  'arena.vs': text<[white: string, black: string]>('white', 'black'),
  'arena.heading': text<[date: string]>('date'),
  'arena.canceled': text<[min: number]>('min'),
  'arena.next': text<[date: string]>('date'),
  'arena.playersCount': text<[n: number]>('n'),
  'arena.winner': text<[name: string]>('name'),
  'arena.gamesCount': text<[n: number]>('n'),
  'arena.winsCount': text<[n: number]>('n'),
  'arena.perf': text<[n: number]>('n'),
  'arena.trophyNote': text<[prize: string, players: number]>('prize', 'players'),
  'arena.place': text<[place: number, players: number]>('place', 'players'),
  'arena.trophyContext': text<[date: string]>('date'),
  'arena.homeStarts': text<[time: string]>('time'),
  'arena.homeEnds': text<[time: string]>('time'),
  'arena.homePlaying': text<[n: number]>('n'),
  'arena.homeJoined': text<[n: number]>('n'),
  'arena.champions': text<[n: number]>('n'),
  'arena.podiums': text<[n: number]>('n'),
  'arena.tops': text<[n: number]>('n'),
  'arena.played': text<[n: number]>('n'),
  'arena.profileEmptyYou': text<[date: string]>('date'),
  'notices.achievement': text<[title: string]>('title'),
  'emblem.locked': text<[name: string, how: string]>('name', 'how'),
  'computer.rest.soon': text<[time: string]>('time'),
  'computer.kept.game': text<[opponent: string, mode: string, moves: number]>('opponent', 'mode', 'moves'),
  'analysis.evaluation.restsSoon': text<[time: string]>('time'),
  'achievements.players': text<[n: number]>('n'),
  'achievements.yours': text<[date: string]>('date'),
  'achievements.signIn': rich<[]>({ login: internal('/login') }),
  'achievements.count': text<[earned: number, total: number]>('earned', 'total'),
  'achievements.reward': text<[reward: string]>('reward'),
  'notices.seasonChampion': text<[season: string]>('season'),
  'notices.scheduledJoined': text<[name: string]>('name'),
  'notices.scheduledLeft': text<[name: string]>('name'),
  'notices.scheduledCanceled': text<[name: string]>('name'),
  'notices.scheduledHour': text<[name: string]>('name'),
  'notices.scheduledSoon': text<[name: string]>('name'),
  'notices.scheduledMissed': text<[name: string]>('name'),
  'arena.seasonQuarter': text<[year: number, quarter: number]>('year', 'quarter'),
  'arena.seasonPlayed': text<[done: number, total: number]>('done', 'total'),
  'arena.seasonRule': text<[counted: number, total: number]>('counted', 'total'),
  'arena.seasonChampion': text<[name: string, points: number]>('name', 'points'),
  'arena.seasonLeft': text<[n: number, date: string]>('n', 'date'),
  'arena.seasonChampions': text<[n: number]>('n'),
  'arena.seasonPlace': text<[rank: number, players: number, points: number, arenas: number]>('rank', 'players', 'points', 'arenas'),
  'arena.trophyCount': text<[n: number]>('n'),

  'notify.challenge': text<[name: string]>('name'),
  'notify.lastMove': text<[move: string]>('move'),
  'notify.scheduledHour': text<[name: string]>('name'),
  'notify.scheduledSoon': text<[name: string]>('name'),
  'scheduled.startsIn': text<[time: string]>('time'),
  'scheduled.attendance': text<[attended: number, total: number]>('attended', 'total'),
  'scheduled.loginToJoin': rich<[]>(AUTH),
  'scheduled.waitingOther': text<[name: string]>('name'),
  'scheduled.against': text<[name: string]>('name'),
  'scheduled.calendarTitle': text<[mode: string, clock: string]>('mode', 'clock'),
  'scheduled.calendarText': text<[url: string]>('url'),
  'scheduled.how': lines,
  'sheet.turn': lines,
  'sheet.towers': lines,
  'sheet.end': lines,
  'tour.offer.title': text<[name: string]>('name'),
  'tour.offer.note': rich<[]>({ tours: internal('/tour') }),
  'tour.progress': text<[n: number, total: number]>('n', 'total'),
  'tour.page.meta': text<[n: number, page: string]>('n', 'page'),
  'scheduled.blockedUntil': text<[date: string]>('date'),
  'scheduled.ratedBlockedUntil': text<[date: string]>('date'),

  'speech.move': text<[piece: string, to: string]>('piece', 'to'),
  'speech.stack': text<[piece: string, to: string, level: number]>('piece', 'to', 'level'),
  'speech.capture': text<[piece: string, to: string]>('piece', 'to'),
  'speech.drop': text<[piece: string, to: string, level: number]>('piece', 'to', 'level'),
  'speech.notation': text<[column: number, row: number, level: number, piece: string]>('column', 'row', 'level', 'piece'),

  'blind.help': lines,
  'blind.arrow': text<[color: string, from: string, to: string]>('color', 'from', 'to'),
  'blind.painted': text<[color: string, square: string]>('color', 'square'),
  'blind.drawings': text<[text: string]>('text'),
  'blind.comment': text<[text: string]>('text'),
  'blind.drawn': text<[text: string]>('text'),
  'blind.erased': text<[text: string]>('text'),
  'blind.atMove': text<[index: number, text: string]>('index', 'text'),
  'blind.selected': sentence(text<[piece: string, square: string]>('piece', 'square')),
  'blind.selectedHand': text<[name: string]>('name'),
  'blind.handOf': text<[color: Color]>('color'),
  'blind.placed': text<[text: string]>('text'),
  'blind.removed': text<[text: string]>('text'),
  'blind.diagram': text<[piece: string, square: string, parts: string]>('piece', 'square', 'parts'),
  'blind.diagramTier': text<[tier: number, squares: string]>('tier', 'squares'),
  'blind.coordsCell': text<[column: number, row: number]>('column', 'row'),
  'blind.coordsMarked': text<[cell: string]>('cell'),
  'blind.variations': text<[list: string]>('list'),
  'blind.movesLoaded': text<[count: number]>('count'),
  'blind.targets': text<[squares: string]>('squares'),
  'blind.piece': text<[name: string, color: Color]>('name', 'color'),
  'blind.move': text<[color: Color, piece: string, from: string, to: string]>('color', 'piece', 'from', 'to'),
  'blind.stack': text<[color: Color, piece: string, from: string, to: string, below: string, level: number]>('color', 'piece', 'from', 'to', 'below', 'level'),
  'blind.capture': text<[color: Color, piece: string, from: string, to: string, captured: string, count: number]>(
    'color',
    'piece',
    'from',
    'to',
    'captured',
    'count',
  ),
  'blind.drop': text<[color: Color, piece: string, to: string, level: number]>('color', 'piece', 'to', 'level'),
  'blind.betray': text<[pieces: string, count: number, color: Color]>('pieces', 'count', 'color'),
  'blind.atLevel': text<[piece: string, level: number]>('piece', 'level'),
  'blind.done': text<[color: Color]>('color'),
  'blind.check': text<[color: Color]>('color'),
  'blind.mate': text<[color: Color]>('color'),
  'blind.stuck': text<[color: Color]>('color'),
  'blind.side': text<[color: Color, entries: string]>('color', 'entries'),
  'blind.noPieces': text<[color: Color]>('color'),
  'blind.onSquare': text<[piece: string, square: string]>('piece', 'square'),
  'blind.over': text<[pieces: string]>('pieces'),
  'blind.emptySquare': text<[square: string]>('square'),
  'blind.square': text<[square: string, piece: string]>('square', 'piece'),
  'blind.tower': text<[square: string, count: number, levels: string]>('square', 'count', 'levels'),
  'blind.level': text<[level: number, piece: string]>('level', 'piece'),
  'blind.hand': text<[color: Color, pieces: string]>('color', 'pieces'),
  'blind.emptyHand': text<[color: Color]>('color'),
  'blind.handPiece': text<[name: string, count: number]>('name', 'count'),
  'blind.turn': text<[color: Color, draft: boolean]>('color', 'draft'),
  'blind.draftDone': text<[color: Color]>('color'),
  'blind.reach': sentence(text<[piece: string, square: string, parts: string]>('piece', 'square', 'parts')),
  'blind.moveTo': text<[squares: string]>('squares'),
  'blind.stackOn': text<[squares: string]>('squares'),
  'blind.captureOn': text<[squares: string]>('squares'),
  'blind.noMoves': sentence(text<[piece: string, square: string]>('piece', 'square')),
  'blind.clock': text<[name: string, time: string]>('name', 'time'),
  'blind.options': text<[count: number]>('count'),
  'blind.option': text<[index: number, text: string]>('index', 'text'),
  'blind.words.position': words,
  'blind.words.square': words,
  'blind.words.hands': words,
  'blind.words.reach': words,
  'blind.words.last': words,
  'blind.words.clocks': words,
  'blind.words.help': words,
  'blind.words.done': words,
  'blind.words.draw': words,
  'blind.words.resign': words,
  'blind.words.capture': words,
  'blind.words.stack': words,
  'blind.words.betray': words,
  'blind.words.drop': words,
  'blind.words.goal': words,
  'blind.words.prev': words,
  'blind.words.next': words,
  'blind.words.first': words,
  'blind.words.end': words,
  'blind.words.arrow': words,
  'blind.words.paint': words,
  'blind.words.clear': words,
  'blind.words.drawings': words,
  'blind.words.remove': words,
  'blind.words.turn': words,
  'blind.words.variation': words,

  'gameSearch.page': text<[n: number]>('n'),
  'gameSearch.versus': text<[white: string, black: string]>('white', 'black'),

  'activity.games': text<[count: number, mode: string]>('count', 'mode'),
  'activity.wins': text<[n: number]>('n'),
  'activity.draws': text<[n: number]>('n'),
  'activity.losses': text<[n: number]>('n'),
  'activity.puzzles': text<[won: number, total: number]>('won', 'total'),
  'activity.lessons': text<[count: number]>('count'),
  'activity.practice': text<[count: number]>('count'),
  'activity.run': text<[name: string, score: number]>('name', 'score'),
  'activity.feedWon': text<[opponent: string, mode: string]>('opponent', 'mode'),
  'activity.feedLost': text<[opponent: string, mode: string]>('opponent', 'mode'),
  'activity.feedDrew': text<[opponent: string, mode: string]>('opponent', 'mode'),

  'insights.title': text<[name: string]>('name'),
  'insights.games': text<[count: number]>('count'),
  'insights.bands': lines,
  'insights.lengthValue': text<[moves: number]>('moves'),
  'insights.held': lines,
} as const;
