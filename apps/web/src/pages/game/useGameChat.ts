// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color } from '@ligungi/engine';
import type { ChatLine, ChatView } from '@ligungi/protocol';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { socket } from '../../core/socket.ts';
import { readChatSeen, writeChatSeen } from './chatSeen.ts';

const withLine = (chat: ChatView, line: ChatLine): ChatView =>
  chat.lines.some((known) => known.id === line.id) ? chat : { ...chat, lines: [...chat.lines, line].sort((a, b) => a.id - b.id) };

/**
 * The chat of the game `id`, over the socket the page already follows the game with. `null` for whoever has none: a
 * spectator, or the player of a game against someone without an account. `unread` counts the opponent's messages since
 * the last one shown on screen (`markSeen`).
 */
export const useGameChat = (id: string, you: Color | null) => {
  const [chat, setChat] = useState<ChatView | null>(null);
  const [seen, setSeen] = useState(0);

  useEffect(() => {
    setChat(null);
    setSeen(readChatSeen(id));
    return socket.on((message) => {
      if (message.t === 'chat' && message.chat.game === id) setChat(message.chat);
      else if (message.t === 'chatLine' && message.game === id) setChat((current) => current && withLine(current, message.line));
    });
  }, [id]);

  // The server says once how long the chat stays open after the game: the page closes it then. A muted one stays muted,
  // so its messages can still be brought back.
  const closesIn = chat?.closesIn ?? null;
  useEffect(() => {
    if (closesIn === null) return;
    const timer = setTimeout(
      () => setChat((current) => current && { ...current, access: current.access === 'muted' ? 'muted' : 'closed', closesIn: null }),
      closesIn,
    );
    return () => clearTimeout(timer);
  }, [chat?.game, closesIn]);

  const addLine = useCallback((line: ChatLine) => setChat((current) => current && withLine(current, line)), []);
  const markSeen = useCallback(
    (line: number) => {
      setSeen((current) => Math.max(current, line));
      if (line > readChatSeen(id)) writeChatSeen(id, line);
    },
    [id],
  );
  const unread = you && chat ? chat.lines.filter((line) => line.by !== you && line.id > seen).length : 0;
  return { chat, setChat, addLine, unread, markSeen };
};
