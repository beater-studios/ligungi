// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ERROR_MESSAGES, parseClientMessage, type ErrorCode, type ClientMessage, type Topic } from '@ligungi/protocol';
import type { WebSocket } from 'ws';
import { attempt } from './attempt.ts';
import type { Player } from './games.ts';
import type { Client } from './hub.ts';
import type { AppDeps } from './app.ts';
import { SOCKET_MESSAGES } from './limits.ts';

/** Topics one socket may follow at once. */
const MAX_TOPICS_PER_CLIENT = 32;

/**
 * What happens on a WebSocket once its upgrade was accepted: topic subscriptions, game commands and race moves, and the
 * presence and lobby updates when it closes. `closing` is true while the server shuts down, when a closed socket changes
 * nothing.
 */
export const createSocketHandler = (deps: AppDeps, closing: () => boolean) => {
  const {
    arenas,
    chats,
    emails,
    engineRest,
    games,
    holidays,
    hub,
    lag,
    lobby,
    lobbyView,
    publishArena,
    publishOnline,
    queueLimiter,
    racers,
    rematchStarted,
    scheduled,
    swiss,
    seatsBlocked,
    sendIncoming,
    sendNotices,
    sendTurns,
    spectatorCount,
    tvGames,
    updatePresence,
  } = deps;

  const validTopic = (topic: unknown): topic is Topic =>
    typeof topic === 'string' &&
    (topic === 'lobby' || topic === 'tv' || topic === 'scheduled' || /^(game|challenge|race|arena|swiss|scheduled):[A-Za-z0-9]{1,16}$/.test(topic));

  // Past the limit a message is dropped, with one error per window so the page can tell; past twice the limit, no page
  // could be behind it, and the connection is closed.
  const withinLimit = (client: Client): boolean => {
    const now = deps.config.now();
    if (now >= client.messages.reset) client.messages = { count: 0, reset: now + SOCKET_MESSAGES.windowMs };
    const count = ++client.messages.count;
    if (count <= SOCKET_MESSAGES.limit) return true;
    if (count === SOCKET_MESSAGES.limit + 1) hub.send(client, { t: 'error', code: 'tooManyAttempts', message: ERROR_MESSAGES.tooManyAttempts });
    if (count > SOCKET_MESSAGES.limit * 2) client.socket.close(1008, 'Too many messages');
    return false;
  };

  /** The game a message is about: the one it names, or the one whose changes it asks for. */
  const gameOf = (message: ClientMessage | undefined): string | undefined => {
    if (!message) return undefined;
    if ('game' in message) return typeof message.game === 'string' ? message.game : undefined;
    return message.t === 'sub' && typeof message.topic === 'string' && message.topic.startsWith('game:') ? message.topic.slice(5) : undefined;
  };

  const sendError = (client: Client, code: ErrorCode, message?: ClientMessage): void => {
    const game = gameOf(message);
    hub.send(client, { t: 'error', code, message: ERROR_MESSAGES[code], ...(game === undefined ? {} : { game }) });
  };

  const onConnection = (socket: WebSocket, player: Player, network: string, watching = false) => {
    const client: Client = { socket, player, network, topics: new Set(), watching, alive: true, messages: { count: 0, reset: 0 } };
    hub.add(client);
    if (!watching) lobby.ownerBack(player.sessionId);
    socket.on('pong', () => (client.alive = true));
    // ws emits `error` once it has refused a frame (too big, invalid text, a protocol violation) and begun closing the
    // connection with the matching status code; with no listener Node would end the process. `close` does the cleanup.
    socket.on('error', () => {});
    socket.on('message', (data) => {
      if (!withinLimit(client)) return;
      let message: ClientMessage | undefined;
      const handled = attempt('websocket message', () => {
        message = parseClientMessage(data.toString());
        if (message) handleMessage(client, message);
      });
      if (!handled) sendError(client, 'internal', message);
    });
    socket.on('close', () => {
      if (closing()) return;
      const topics = hub.remove(client);
      for (const topic of topics) {
        attempt(`leaving ${topic}`, () => {
          if (topic.startsWith('game:')) {
            const room = games.get(topic.slice(5));
            if (room) updatePresence(room);
            if (room?.arena) publishArena(room.arena);
          } else if (topic.startsWith('arena:')) publishArena(topic.slice(6));
        });
      }
      attempt('leaving the lobby', () => {
        if (!hub.hasSession(player.sessionId)) lobby.ownerLeft(player.sessionId);
        publishOnline();
      });
    });
    hub.send(client, { t: 'engineRest', rest: engineRest() });
    hub.send(client, { t: 'holidays', on: holidays.on });
    if (player.userId) {
      sendIncoming(player.userId);
      sendTurns(player.userId);
      sendNotices(player.userId);
    }
    publishOnline();
  };

  const handleMessage = (client: Client, message: ClientMessage) => {
    const error = (code: ErrorCode) => sendError(client, code, message);
    // Following pages stays open; anything else waits until an account that must confirm its email does, the moves of
    // games already under way included (see `Emails.canAct`).
    const { userId } = client.player;
    if (message.t !== 'ping' && message.t !== 'sub' && message.t !== 'unsub' && userId && !emails.canAct(userId)) {
      if (message.t === 'blur' || message.t === 'signals') return;
      error('emailUnverified');
      const room = 'game' in message && typeof message.game === 'string' ? games.get(message.game) : undefined;
      if (room) hub.send(client, { t: 'game', game: room.view(client.player.sessionId, userId) });
      return;
    }
    switch (message.t) {
      case 'ping':
        hub.send(client, { t: 'pong', server: lag.ms, now: deps.config.now() });
        return;
      case 'sub': {
        const topic = message.topic;
        if (!validTopic(topic)) return error('invalidTopic');
        if (!client.topics.has(topic) && client.topics.size >= MAX_TOPICS_PER_CLIENT) return error('tooManySubscriptions');
        const [kind, id] = topic.split(':') as [string, string | undefined];
        if (kind === 'lobby') {
          hub.subscribe(client, topic);
          hub.send(client, { t: 'lobby', lobby: lobbyView(client.player) });
        } else if (kind === 'tv') {
          hub.subscribe(client, topic);
          hub.send(client, { t: 'tv', games: tvGames() });
        } else if (kind === 'game' && id) {
          const room = games.get(id);
          if (!room) return error('gameNotFound');
          hub.subscribe(client, topic);
          updatePresence(room);
          hub.send(client, { t: 'game', game: room.view(client.player.sessionId, client.player.userId) });
          hub.send(client, { t: 'spectators', game: room.id, count: spectatorCount(room) });
          const color = chats.colorOf(room, client.player.userId);
          if (color) hub.send(client, { t: 'chat', chat: chats.view(room, color) });
        } else if (kind === 'race' && id) {
          const race = racers.view(id, client.player);
          if (!race) return error('raceNotFound');
          hub.subscribe(client, topic);
          hub.send(client, { t: 'race', race });
        } else if (kind === 'arena' && id) {
          const arena = arenas.view(id, client.player.userId);
          if (!arena) return error('arenaNotFound');
          hub.subscribe(client, topic);
          hub.send(client, { t: 'arena', arena });
          // Being on the page is what makes a player available for pairing.
          publishArena(id);
        } else if (kind === 'swiss' && id) {
          const view = swiss.view(id, client.player.userId);
          if (!view) return error('swissNotFound');
          hub.subscribe(client, topic);
          hub.send(client, { t: 'swiss', swiss: view });
        } else if (kind === 'scheduled' && !id) {
          hub.subscribe(client, topic);
          hub.send(client, { t: 'scheduled', list: scheduled.list(client.player.userId) });
        } else if (kind === 'scheduled' && id) {
          const game = scheduled.view(id, client.player.userId);
          if (!game) return error('scheduledNotFound');
          hub.subscribe(client, topic);
          hub.send(client, { t: 'scheduledGame', game });
        } else if (kind === 'challenge' && id) {
          const challenge = lobby.challenge(id);
          if (!challenge) return error('challengeNotFound');
          hub.subscribe(client, topic);
          hub.send(client, { t: 'challenge', challenge: lobby.challengeView(challenge, client.player) });
        }
        return;
      }
      case 'unsub': {
        if (!validTopic(message.topic)) return;
        hub.unsubscribe(client, message.topic);
        if (message.topic.startsWith('game:')) {
          const room = games.get(message.topic.slice(5));
          if (room) updatePresence(room);
        } else if (message.topic.startsWith('arena:')) publishArena(message.topic.slice(6));
        return;
      }
      case 'raceMove':
      case 'raceSkip': {
        if (typeof message.race !== 'string' || !Number.isInteger(message.puzzle)) return;
        // Late or stale moves (the race is over, or the player already moved on) are dropped: the next race view corrects the page.
        if (message.t === 'raceSkip') racers.skip(message.race, client.player, message.puzzle);
        else if (typeof message.move === 'string') racers.move(message.race, client.player, message.puzzle, message.move);
        return;
      }
      default: {
        if (typeof message.game !== 'string') return error('invalidGame');
        const room = games.get(message.game);
        if (!room) return error('gameNotFound');
        const color = room.colorOf(client.player.sessionId, client.player.userId);
        if (!color) return message.t === 'signals' || message.t === 'blur' ? undefined : error('notAPlayer');
        let result: ErrorCode | null;
        if (message.t === 'move') {
          const start = performance.now();
          result = typeof message.move === 'string' && Number.isInteger(message.ply) ? room.move(color, message.move, message.ply) : 'invalidMove';
          if (!result) lag.worked(performance.now() - start);
        } else if (message.t === 'resign') result = room.resign(color);
        else if (message.t === 'abort') result = room.abort(color);
        else if (message.t === 'claim') result = room.claim(color);
        else if (message.t === 'moretime') result = room.giveTime(color);
        else if (message.t === 'berserk') result = room.goBerserk(color);
        else if (message.t === 'blur' || message.t === 'signals') {
          // Kept quietly in the room: no reply, no game update and no database write until the game is saved.
          if (message.t === 'blur') room.blur(color);
          else room.pageReport(color, message);
          return;
        } else if (message.t === 'queue') {
          const { moves, ply } = message;
          const valid = Array.isArray(moves) && moves.every((move) => typeof move === 'string') && (ply === undefined || Number.isInteger(ply));
          if (!valid) result = 'invalidMove';
          else if (!queueLimiter.allow(userId ?? client.player.sessionId)) result = 'tooManyAttempts';
          else result = room.queue(color, moves, ply);
        } else if (message.t === 'draw' || message.t === 'rematch' || message.t === 'takeback') {
          const action = message.action;
          if (action !== 'offer' && action !== 'accept' && action !== 'decline') result = 'invalidAction';
          else if (message.t === 'draw') result = room.draw(color, action);
          else if (message.t === 'takeback') result = room.takeback(color, action);
          else if (action !== 'decline' && seatsBlocked(room)) result = 'blockedPlayer';
          else if (action !== 'decline' && room.rated && client.player.userId && scheduled.ratedBlocked(client.player.userId)) result = 'ratedBlocked';
          else result = room.rematch(color, action);
        } else result = 'unknownMessage';
        if (result) {
          error(result);
          hub.send(client, { t: 'game', game: room.view(client.player.sessionId, client.player.userId) });
        } else if (message.t === 'rematch' && room.rematchId) {
          const next = games.get(room.rematchId);
          if (next) rematchStarted(room, next);
        }
      }
    }
  };

  return onConnection;
};
