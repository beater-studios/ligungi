// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Color } from '@ligungi/engine';
import { CHAT_PHRASES, CHAT_TEXT_MAX, type ChatLine, type ChatView } from '@ligungi/protocol';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { SideBlock, SideCard } from '../../components/SideCard.tsx';
import { Field, SubmitButton } from '../../components/ui.tsx';
import { api, ApiError } from '../../core/api.ts';
import { asSentence, formatDate, useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';

/**
 * Accounts that did not pass the age check of the chat at signup, such as those from before it existed, pass it here. The
 * date is only checked, never stored; too young, the server turns the chat off in the account.
 */
const AgeCheck = ({ onTooYoung }: { readonly onTooYoung: (message: string) => void }) => {
  const t = useT();
  const [birthDate, setBirthDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // The server then sends the chat again, open to write.
      await api.post('/api/account/age', { birthDate });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'tooYoungForChat') onTooYoung(err.message);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="form3" onSubmit={submit}>
      <p class="ligungi-chat__note">{t.chat.ageText}</p>
      <Field label={t.auth.birthDate} htmlFor="chat-birth-date" help={t.auth.birthDateHelp}>
        <input
          id="chat-birth-date"
          type="date"
          class="form-control"
          autoComplete="bday"
          required
          min="1900-01-01"
          max={new Date().toISOString().slice(0, 10)}
          value={birthDate}
          onInput={(event) => setBirthDate((event.target as HTMLInputElement).value)}
        />
      </Field>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <SubmitButton disabled={busy}>{t.chat.ageConfirm}</SubmitButton>
    </form>
  );
};

const LOG_ID = 'game-chat';

/** Brings the chat into view, wherever the page is scrolled to, with the focus on its messages. */
export const openChat = (): void => {
  const log = document.getElementById(LOG_ID);
  log?.scrollIntoView({ block: 'center' });
  log?.focus({ preventScroll: true });
};

/**
 * Whether the player can see `element`: on screen, in a tab they are looking at. A browser without IntersectionObserver
 * counts it as seen, so nothing is announced as new forever.
 */
const useInView = (element: { readonly current: Element | null }, shown: boolean): boolean => {
  const [onScreen, setOnScreen] = useState(false);
  const [looking, setLooking] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setLooking(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  // Before painting, so messages already on screen never flash as new until the observer first answers.
  useLayoutEffect(() => {
    if (!shown || !element.current) return setOnScreen(false);
    if (typeof IntersectionObserver === 'undefined') return setOnScreen(true);
    const { top, bottom } = element.current.getBoundingClientRect();
    setOnScreen(bottom > top && top + bottom > 0 && top + bottom < 2 * window.innerHeight);
    const observer = new IntersectionObserver((entries) => setOnScreen(entries[entries.length - 1]!.isIntersecting), { threshold: 0.5 });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [shown]);
  return onScreen && looking;
};

/**
 * The chat between the two players, a card of its own under the game's. Ready-made phrases show in each reader's
 * language; a young account has only those. Messages are plain text: an address in one is never a link.
 */
export const GameChat = ({
  chat,
  you,
  names,
  onChat,
  onLine,
  onSeen,
}: {
  readonly chat: ChatView;
  readonly you: Color;
  readonly names: Readonly<Record<Color, string>>;
  readonly onChat: (chat: ChatView) => void;
  readonly onLine: (line: ChatLine) => void;
  /** The messages up to this one were on screen. */
  readonly onSeen: (line: number) => void;
}) => {
  const t = useT();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tooYoung, setTooYoung] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const { access, lines, suspension } = chat;
  const last = lines[lines.length - 1]?.id;

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [last, access]);
  useEffect(() => {
    setError(null);
    // The refusal turns the chat off, so it stays in sight until the chat is on again.
    if (access !== 'off') setTooYoung(null);
  }, [access]);

  const hidden = access === 'off' || (access === 'closed' && lines.length === 0);
  const showLog = !hidden && access !== 'muted' && access !== 'age';
  const inView = useInView(log, showLog);
  useLayoutEffect(() => {
    if (inView && last !== undefined) onSeen(last);
  }, [inView, last, onSeen]);

  if (tooYoung !== null) {
    return (
      <SideCard class="ligungi-chat">
        <SideBlock class="ligungi-chat__head">
          <h2 data-icon={icons.BubbleSpeech}>{t.chat.title}</h2>
        </SideBlock>
        <SideBlock>
          <p class="ligungi-chat__note" role="alert">
            {tooYoung}
          </p>
        </SideBlock>
      </SideCard>
    );
  }
  // A finished game nobody talked in needs no card, and neither does a player who turned the chat off.
  if (hidden) return null;

  /** Whether it went through: a refused message stays in the field. */
  const run = async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const send = (message: { readonly text: string } | { readonly phrase: string }) =>
    run(async () => onLine(await api.post<ChatLine>(`/api/games/${chat.game}/chat`, message)));
  const submit = (event: Event) => {
    event.preventDefault();
    if (busy || !text.trim()) return;
    void send({ text }).then((sent) => sent && setText((current) => (current === text ? '' : current)));
  };
  const mute = (muted: boolean) => void run(async () => onChat(await api.post<ChatView>(`/api/games/${chat.game}/chat/mute`, { muted })));

  const note =
    access === 'muted'
      ? t.chat.muted
      : access === 'closed'
        ? t.chat.closed
        : access === 'opponentOff'
          ? t.chat.opponentOff
          : access === 'suspended'
            ? `${suspension?.until ? t.chat.suspendedUntil(formatDate(t, suspension.until)) : t.chat.suspendedForever} ${t.mod.reasonLabel(asSentence(suspension?.reason ?? ''))} ${t.auth.contest}`
            : access === 'phrases' && chat.freeAt !== null
              ? t.chat.phrasesOnly(formatDate(t, chat.freeAt))
              : null;
  const canMute = access !== 'closed' && access !== 'muted';

  return (
    <SideCard class="ligungi-chat">
      <SideBlock class="ligungi-chat__head">
        <h2 data-icon={icons.BubbleSpeech}>{t.chat.title}</h2>
        {canMute && (
          <button type="button" class="button button-empty" title={t.chat.muteHelp} disabled={busy} onClick={() => mute(true)}>
            {t.chat.mute}
          </button>
        )}
      </SideBlock>
      {showLog && (
        <SideBlock class="ligungi-chat__body">
          <div id={LOG_ID} class="ligungi-chat__log" role="log" aria-label={t.chat.title} tabIndex={0} ref={log}>
            {lines.length === 0 ? (
              <p class="ligungi-chat__empty">{t.chat.empty}</p>
            ) : (
              lines.map((line) => (
                <p key={line.id} class={line.by === you ? 'is-mine' : ''}>
                  <strong>{names[line.by]}</strong> <span dir="auto">{line.phrase ? t.chat.phrases[line.phrase] : line.text}</span>
                </p>
              ))
            )}
          </div>
        </SideBlock>
      )}
      {(note !== null || access === 'muted' || access === 'age' || error) && (
        <SideBlock>
          {note !== null && <p class="ligungi-chat__note">{note}</p>}
          {access === 'muted' && (
            <button type="button" class="button button-empty ligungi-chat__unmute" disabled={busy} onClick={() => mute(false)}>
              {t.chat.unmute}
            </button>
          )}
          {access === 'age' && <AgeCheck onTooYoung={setTooYoung} />}
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
        </SideBlock>
      )}
      {(access === 'free' || access === 'phrases') && (
        <SideBlock class="ligungi-chat__write">
          <div class="ligungi-chat__phrases" role="group" aria-label={t.chat.phrasesLabel}>
            {CHAT_PHRASES.map((phrase) => (
              <button key={phrase} type="button" class="button button-empty" disabled={busy} onClick={() => void send({ phrase })}>
                {t.chat.phrases[phrase]}
              </button>
            ))}
          </div>
          {access === 'free' && (
            <form class="ligungi-chat__form" onSubmit={submit}>
              <label class="ligungi-sr-only" for="chat-text">
                {t.chat.placeholder}
              </label>
              <input
                id="chat-text"
                class="form-control"
                autoComplete="off"
                maxLength={CHAT_TEXT_MAX}
                placeholder={t.chat.placeholder}
                value={text}
                onInput={(event) => setText((event.target as HTMLInputElement).value)}
              />
              <button
                type="submit"
                class="button"
                disabled={busy || !text.trim()}
                data-icon={icons.PaperAirplane}
                title={t.chat.send}
                aria-label={t.chat.send}
              />
            </form>
          )}
        </SideBlock>
      )}
    </SideCard>
  );
};
