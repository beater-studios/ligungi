// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MODES, type Mode } from '@ligungi/engine';
import {
  SUGGESTED_TIME,
  TIME_PRESETS,
  sameTimeControl,
  speedOf,
  type DiscordLinkView,
  type GameSettings,
  type LobbyView,
  type SeekView,
  type TimeControl,
} from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError } from '../../core/api.ts';
import { LINKS } from '../../i18n/content/shared.tsx';
import { errorText, modeText, playerName, settingsText, speedText, timeControlText, useT } from '../../i18n/index.ts';
import { DISCORD_ICON } from '../../layout/SocialLinks.tsx';
import { useLessonProgress } from '../../learn/lessonProgress.ts';
import { session } from '../../core/session.ts';
import { useStore } from '../../core/store.ts';
import { RankTag } from '../../players/Rank.tsx';

export const QUICK_MODE_KEY = 'ligungi.quickMode';

/** The mode last picked for quick pairing; storage may be missing (prerender) or blocked. */
export const storedQuickMode = (): Mode => {
  try {
    const stored = localStorage.getItem(QUICK_MODE_KEY);
    return MODES.find((mode) => mode === stored) ?? 'advanced';
  } catch {
    return 'advanced';
  }
};

/** Open seeks that a quick pairing seek with these settings would be paired with, as the server pairs them. */
const waitingFor = (seeks: readonly SeekView[], settings: Pick<GameSettings, 'mode' | 'rated' | 'timeControl'>): number =>
  seeks.filter(
    (seek) =>
      !seek.mine &&
      seek.settings.mode === settings.mode &&
      seek.settings.rated === settings.rated &&
      !seek.settings.freeDraft &&
      sameTimeControl(seek.settings.timeControl, settings.timeControl),
  ).length;

const DiscordLogo = () => (
  <svg class="ligungi-waiting__logo" viewBox="0 0 24 24" aria-hidden="true">
    <path d={DISCORD_ICON} />
  </svg>
);

/**
 * "Post on Discord" for a game already waiting in the quick game's queue, so only a game nobody took at once is posted.
 * Without a linked Discord it offers to link one, coming back here while the game waits.
 */
const DiscordPost = ({ seek, discord }: { seek: SeekView; discord: DiscordLinkView }) => {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (seek.posted || done)
    return (
      <div class="ligungi-waiting__discord">
        <p class="ligungi-waiting__posted">
          <DiscordLogo />
          {t.home.discordPosted}
        </p>
        <small>{t.home.discordPostedHelp}</small>
      </div>
    );
  if (!discord.link)
    return (
      <div class="ligungi-waiting__discord">
        <a class="button button-empty ligungi-waiting__discord-link" href="/api/discord/link?back=home">
          <DiscordLogo />
          {t.home.discordLink}
        </a>
        <small>{t.home.discordLinkHelp}</small>
      </div>
    );
  if (discord.link.paused)
    return (
      <div class="ligungi-waiting__discord">
        <small>{t.create.discordPaused}</small>
        <a class="button button-empty ligungi-waiting__discord-link" href={LINKS.discord} target="_blank" rel="noopener noreferrer">
          {t.create.discordJoin}
        </a>
      </div>
    );
  const post = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/seeks/${seek.id}/discord`);
      setDone(true);
    } catch (err) {
      setError(errorText(t, err instanceof ApiError ? err.code : null));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="ligungi-waiting__discord">
      <button type="button" class="button ligungi-waiting__discord-post" disabled={busy} onClick={() => void post()}>
        <DiscordLogo />
        {t.home.discordPost}
      </button>
      <small>{t.home.discordPostHelp(discord.link.discordName)}</small>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

/** Whether the server posts games on Discord, and the player's link; `null` for a visitor or while it loads. */
const useDiscordLink = (): DiscordLinkView | null => {
  const { user } = useStore(session);
  const [discord, setDiscord] = useState<DiscordLinkView | null>(null);
  useEffect(() => {
    setDiscord(null);
    if (!user) return;
    let live = true;
    api
      .get<DiscordLinkView>('/api/account/discord')
      .then((view) => live && setDiscord(view))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [user?.id]);
  return discord;
};

/** Shown in place of the quick pairing grid while the player's own games wait in the lobby. */
const Waiting = ({ seeks, onCancel }: { seeks: readonly SeekView[]; onCancel: (seek: SeekView) => void }) => {
  const t = useT();
  const discord = useDiscordLink();
  const posting = discord !== null && discord.enabled && discord.matchmaking;
  return (
    <div class="ligungi-waiting" role="status">
      <div class="ligungi-waiting__spinner" aria-hidden="true" />
      <h2>{t.home.waitingTitle}</h2>
      {seeks.map((seek) => (
        <div key={seek.id} class="ligungi-waiting__seek">
          <span>{settingsText(t, seek.settings)}</span>
          <button type="button" class="button button-empty button-red" onClick={() => onCancel(seek)}>
            {t.home.cancelSeek}
          </button>
          {posting && <DiscordPost seek={seek} discord={discord} />}
        </div>
      ))}
      <p class="ligungi-waiting__hint">{t.home.waitingHint}</p>
    </div>
  );
};

/**
 * Points a visitor who has not started the lessons to them and to the computer, before the human queue. Shown to a
 * signed-out visitor until their progress is read (the prerendered page shows it too, for the visitors it is for), so
 * the queue below moves only for the fewer who already started.
 */
const NewcomerHint = () => {
  const t = useT();
  const { user } = useStore(session);
  const { progress } = useLessonProgress();
  if (progress === null ? user !== null : Object.keys(progress).length > 0) return null;
  return <p class="ligungi-home__newcomer">{t.home.newcomer}</p>;
};

export const QuickGame = ({
  mode,
  rated,
  lobby,
  mine,
  busy,
  onMode,
  onPool,
  onCancel,
}: {
  mode: Mode;
  rated: boolean;
  lobby: LobbyView | null;
  mine: readonly SeekView[];
  /** A quick game is being asked for, or the server has not said yet who is playing. */
  busy: boolean;
  onMode: (mode: Mode) => void;
  onPool: (timeControl: TimeControl) => void;
  onCancel: (seek: SeekView) => void;
}) => {
  const t = useT();
  return (
    <section class="ligungi-card ligungi-home__quick" data-tour="quick">
      <div class="ligungi-home__quick-head">
        <h1>{t.home.quickGame}</h1>
        <div class="ligungi-segmented ligungi-home__modes" role="group" aria-label={t.common.mode}>
          {MODES.map((m) => (
            <button key={m} type="button" class={m === mode ? 'active' : ''} aria-pressed={m === mode} onClick={() => onMode(m)}>
              {t.modes[m]}
            </button>
          ))}
        </div>
      </div>
      {mine.length > 0 ? (
        <Waiting seeks={mine} onCancel={onCancel} />
      ) : (
        <>
          {!rated && <NewcomerHint />}
          <div class="ligungi-pools">
            {TIME_PRESETS.map((timeControl) => {
              const waiting = waitingFor(lobby?.seeks ?? [], { mode, rated, timeControl });
              const speed = speedOf(timeControl);
              const suggested = sameTimeControl(timeControl, SUGGESTED_TIME[mode]);
              return (
                <button
                  key={timeControlText(t, timeControl)}
                  type="button"
                  class={`ligungi-pool${suggested ? ' ligungi-pool--suggested' : ''}`}
                  disabled={busy}
                  onClick={() => onPool(timeControl)}
                >
                  {suggested && <span class="ligungi-pool__suggested">{t.home.suggested}</span>}
                  <span class="ligungi-pool__clock">{timeControlText(t, timeControl)}</span>
                  <span class="ligungi-pool__kind">
                    {speed ? `${t.speeds[speed]} · ` : ''}
                    {rated ? t.rated : t.casual}
                  </span>
                  <span class={`ligungi-pool__waiting${waiting > 0 ? ' is-waiting' : ''}`}>{t.home.waiting(waiting)}</span>
                </button>
              );
            })}
          </div>
          <p class="ligungi-home__hint">{t.home.quickHint}</p>
        </>
      )}
    </section>
  );
};

export const SeekRow = ({ seek, onAccept, onCancel }: { seek: SeekView; onAccept: (s: SeekView) => void; onCancel: (s: SeekView) => void }) => {
  const t = useT();
  const { settings } = seek;
  const mode = modeText(t, settings);
  const kind = settings.rated ? t.rated : t.casual;
  return (
    <li class={`ligungi-seek${seek.mine ? ' ligungi-seek--mine' : ''}`}>
      <span class="ligungi-seek__player">
        <span class={`is is2 color-icon ${settings.color}`} title={t.colorChoices[settings.color]} />
        <span class="ligungi-seek__name">{playerName(t, seek.player)}</span>
        <RankTag rating={seek.player.rating} provisional={seek.player.provisional} />
        {seek.player.rating !== null && <span class="ligungi-seek__rating">{seek.player.rating}</span>}
      </span>
      <span class="ligungi-seek__time">{settings.daysPerMove ? t.days(settings.daysPerMove) : speedText(t, settings)}</span>
      <span class="ligungi-seek__mode">{mode}</span>
      <span class="ligungi-seek__kind">{kind}</span>
      {/* Phones: the settings on one line under the name. */}
      <span class="ligungi-seek__meta">{[mode, speedText(t, settings), kind].join(' · ')}</span>
      {seek.mine ? (
        <button type="button" class="button button-empty button-red ligungi-seek__action" onClick={() => onCancel(seek)}>
          {t.home.cancel}
        </button>
      ) : (
        <button type="button" class="button ligungi-button-good ligungi-seek__action" onClick={() => onAccept(seek)}>
          {t.home.join}
        </button>
      )}
    </li>
  );
};
