// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { serverNow } from '../core/serverClock.ts';
import { AFTER_DRAFT, MODES, MODE_RULES, offersPartialBetrayal, type AfterDraft, type Mode } from '@ligungi/engine';
import {
  BYOYOMI_PERIODS_MAX,
  BYOYOMI_SECONDS,
  CORRESPONDENCE_DAYS,
  SCHEDULE,
  SUGGESTED_TIME,
  formatTimeControl,
  type ChallengeView,
  type ScheduledGameView,
  type ColorChoice,
  type DiscordLinkView,
  type GameSettings,
  type TimeControl,
} from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { ApiError, api } from '../core/api.ts';
import { colorChoiceOptions, ruleTags, speedText, useT } from '../i18n/index.ts';
import { navigate } from '../core/router.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';
import { Modal } from '../components/Modal.tsx';
import { Checkbox, Disclosure, Field, FieldRow, OptionCards, Select, Slider, SubmitButton } from '../components/ui.tsx';
import { timeZone } from '../arena/arena.ts';
import { LINKS } from '../i18n/content/shared.tsx';

const MINUTES = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180];
const INCREMENTS = [0, 1, 2, 3, 5, 10, 15, 20, 30, 45, 60];
/** Byo-yomi may start right away, with no main time. */
const BYOYOMI_MINUTES = [0, ...MINUTES];
const PERIODS = Array.from({ length: BYOYOMI_PERIODS_MAX }, (_, i) => i + 1);

export type CreateTarget = 'lobby' | 'friend';

/** Live with a clock, correspondence (days per move) or no clock at all. */
type Speed = 'live' | 'correspondence' | 'unlimited';

/** A Fischer clock (time plus increment) or byo-yomi (time, then a fixed period per move). */
type ClockKind = 'increment' | 'byoyomi';

/** A lobby game now, or a scheduled one for a set time. */
type When = 'now' | 'schedule';

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** The first full hour at least an hour away, as a starting point for the time of a scheduled game. */
const defaultStart = (): Date => {
  const start = new Date(serverNow() + 60 * 60_000);
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  return start;
};

/** What the player had chosen when they left to link Discord from "Post on Discord": the dialog opens with it again. */
interface Draft {
  readonly mode: Mode;
  readonly speed: Speed;
  readonly days: number;
  readonly minutes: number;
  readonly increment: number;
  readonly clockTouched: boolean;
  readonly clockKind: ClockKind;
  readonly byoyomi: number;
  readonly periods: number;
  readonly rated: boolean;
  readonly color: ColorChoice;
  readonly freeDraft: boolean;
  readonly fullDraft: boolean;
  readonly blindDraft: boolean;
  readonly afterDraft: AfterDraft;
  readonly doneWithLast: boolean;
  readonly partialBetrayal: boolean;
  readonly randomFirst: boolean;
  readonly when: When;
  readonly date: string;
  readonly time: string;
}

const DRAFT_KEY = 'ligungi.createDraft';

const CLOCK_KINDS: readonly ClockKind[] = ['increment', 'byoyomi'];
const SPEEDS: readonly Speed[] = ['live', 'correspondence', 'unlimited'];
const WHENS: readonly When[] = ['now', 'schedule'];
const COLOR_CHOICES: readonly ColorChoice[] = ['white', 'black', 'random'];

/** The choices kept that the dialog still offers; another version of the site may have written them. */
const readDraft = (kept: unknown): Partial<Draft> => {
  const value = (typeof kept === 'object' && kept !== null ? kept : {}) as Readonly<Record<string, unknown>>;
  const draft: { -readonly [K in keyof Draft]?: Draft[K] } = {};
  const oneOf = <K extends keyof Draft>(key: K, values: readonly Draft[K][]) => {
    const known = values.find((option) => option === value[key]);
    if (known !== undefined) draft[key] = known;
  };
  const matching = (key: 'date' | 'time', pattern: RegExp) => {
    const text = value[key];
    if (typeof text === 'string' && pattern.test(text)) draft[key] = text;
  };
  oneOf('mode', MODES);
  oneOf('speed', SPEEDS);
  oneOf('days', CORRESPONDENCE_DAYS);
  oneOf('minutes', BYOYOMI_MINUTES);
  oneOf('increment', INCREMENTS);
  oneOf('clockKind', CLOCK_KINDS);
  oneOf('byoyomi', BYOYOMI_SECONDS);
  oneOf('periods', PERIODS);
  oneOf('color', COLOR_CHOICES);
  oneOf('afterDraft', AFTER_DRAFT);
  oneOf('when', WHENS);
  for (const key of ['clockTouched', 'rated', 'freeDraft', 'fullDraft', 'blindDraft', 'doneWithLast', 'partialBetrayal', 'randomFirst'] as const)
    oneOf(key, [true, false]);
  matching('date', /^\d{4}-\d{2}-\d{2}$/);
  matching('time', /^\d{2}:\d{2}$/);
  return draft;
};

/** The saved choices, read once and forgotten, so only the visit back from Discord finds them. */
const takeDraft = (): Partial<Draft> | null => {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    sessionStorage.removeItem(DRAFT_KEY);
    return raw ? readDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

/**
 * Creating a game: in the lobby, as a link for a friend, or as a challenge to a player (`to`). One window for all three,
 * in the order the choices are made: the mode and whether it is rated first, since they decide what else is offered,
 * then the clock and the color. What few games need stays out of the way: the unofficial rules of casual games in a
 * closed section that says which are on, and scheduling and the Discord post as boxes to tick at the end.
 */
export const CreateGame = ({
  target,
  to,
  fromDiscord = false,
  onClose,
}: {
  target: CreateTarget;
  to?: string;
  /** Back from linking Discord: the dialog opens with the choices made before. */
  fromDiscord?: boolean;
  onClose: () => void;
}) => {
  const t = useT();
  const { user } = useStore(session);
  // Choices left by a visit to Discord given up on are dropped, not used the next time the dialog opens.
  const [draft] = useState(() => {
    const kept = takeDraft();
    return fromDiscord ? kept : null;
  });
  const [mode, setMode] = useState<Mode>(draft?.mode ?? 'advanced');
  const [speed, setSpeed] = useState<Speed>(draft?.speed ?? 'live');
  const [days, setDays] = useState(draft?.days ?? 3);
  const [minutes, setMinutes] = useState(draft?.minutes ?? SUGGESTED_TIME.advanced.initial / 60);
  const [increment, setIncrement] = useState(draft?.increment ?? SUGGESTED_TIME.advanced.increment);
  const [clockTouched, setClockTouched] = useState(draft?.clockTouched ?? false);
  const [clockKind, setClockKind] = useState<ClockKind>(draft?.clockKind ?? 'increment');
  const [byoyomi, setByoyomi] = useState(draft?.byoyomi ?? 30);
  const [periods, setPeriods] = useState(draft?.periods ?? 1);
  const [rated, setRated] = useState(draft?.rated ?? Boolean(user));
  const [color, setColor] = useState<ColorChoice>(draft?.color ?? 'random');
  const [freeDraft, setFreeDraft] = useState(draft?.freeDraft ?? false);
  const [fullDraft, setFullDraft] = useState(draft?.fullDraft ?? false);
  const [blindDraft, setBlindDraft] = useState(draft?.blindDraft ?? false);
  const [afterDraft, setAfterDraft] = useState<AfterDraft>(draft?.afterDraft ?? 'first');
  const [doneWithLast, setDoneWithLast] = useState(draft?.doneWithLast ?? false);
  const [partialBetrayal, setPartialBetrayal] = useState(draft?.partialBetrayal ?? false);
  const [randomFirst, setRandomFirst] = useState(draft?.randomFirst ?? false);
  const [when, setWhen] = useState<When>(draft?.when ?? 'now');
  const [date, setDate] = useState(() => draft?.date ?? localDate(defaultStart()));
  const [time, setTime] = useState(() => draft?.time ?? localTime(defaultStart()));
  // Coming back from linking Discord means the player wanted the game posted.
  const [post, setPost] = useState(draft !== null);
  const [discord, setDiscord] = useState<DiscordLinkView | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The player's own challenges that keep a new one from being sent, to cancel from here. */
  const [pending, setPending] = useState<readonly ChallengeView[]>([]);
  const [busy, setBusy] = useState(false);
  const canRate = Boolean(user) && speed !== 'unlimited';
  const draftMode = MODE_RULES[mode].draft;
  const ranked = canRate && rated;
  // The unofficial rules apply only to casual games, and the draft ones only to the modes with a draft.
  const casualDraft = draftMode && !ranked;
  const full = casualDraft && fullDraft;
  // Both players build at once, so the blind draft has no turns for a live clock to count.
  const blind = casualDraft && blindDraft && !full && speed !== 'live';
  const free = casualDraft && freeDraft && !full && !blind;
  // Nobody finishes before the other in a blind draft: only who placed first or second can start.
  const after: AfterDraft = !casualDraft || (blind && afterDraft !== 'second') ? 'first' : afterDraft;
  const withLast = casualDraft && doneWithLast && !full && !blind;
  const betrayalChoice = offersPartialBetrayal(mode) && !ranked;
  const partial = betrayalChoice && partialBetrayal;
  const drawn = randomFirst && !ranked;
  const tags = ruleTags(t, {
    blindDraft: blind,
    fullDraft: full,
    freeDraft: free,
    doneWithLast: withLast,
    afterDraft: after,
    partialBetrayal: partial,
    randomFirst: drawn,
  });
  const byo = clockKind === 'byoyomi';
  const canSchedule = target === 'lobby' && !to;
  const scheduling = canSchedule && when === 'schedule' && Boolean(user);
  // "Post on Discord": games in the lobby and scheduled ones, never a challenge, for a player with an account.
  const postable = canSchedule && Boolean(user) && discord !== null && discord.enabled && discord.matchmaking;
  const linked = Boolean(discord?.link && !discord.link.paused);
  const posting = postable && linked && post;

  useEffect(() => {
    if (!canSchedule || !user) return;
    let alive = true;
    api
      .get<DiscordLinkView>('/api/account/discord')
      .then((view) => alive && setDiscord(view))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [canSchedule, user?.id]);

  /** Linking leaves the site: the choices wait in the session for the way back. */
  const keepDraft = () => {
    const kept: Draft = {
      mode,
      speed,
      days,
      minutes,
      increment,
      clockTouched,
      clockKind,
      byoyomi,
      periods,
      rated,
      color,
      freeDraft,
      fullDraft,
      blindDraft,
      afterDraft,
      doneWithLast,
      partialBetrayal,
      randomFirst,
      when,
      date,
      time,
    };
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(kept));
    } catch {
      // Without storage the dialog opens with its usual choices after linking.
    }
  };

  const timeControl: TimeControl | null =
    speed !== 'live' ? null : byo ? { initial: minutes * 60, increment: 0, byoyomi, periods } : { initial: Math.max(1, minutes) * 60, increment };

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const settings: GameSettings = {
      mode,
      rated: ranked,
      timeControl,
      daysPerMove: speed === 'correspondence' ? days : null,
      color,
      freeDraft: free,
      doneWithLast: withLast,
      fullDraft: full,
      blindDraft: blind,
      afterDraft: after,
      partialBetrayal: partial,
      randomFirst: drawn,
    };
    try {
      if (scheduling) {
        const startsAt = new Date(`${date}T${time}`).getTime();
        if (Number.isNaN(startsAt)) throw new Error(t.errors.invalidScheduleTime);
        const game = await api.post<ScheduledGameView>('/api/scheduled', { ...settings, startsAt, ...(posting ? { discord: true } : {}) });
        onClose();
        navigate(`/scheduled/${game.id}`);
      } else if (target === 'friend') {
        const challenge = await api.post<ChallengeView>('/api/challenges', to ? { ...settings, to } : settings);
        onClose();
        navigate(`/challenge/${challenge.id}`);
      } else {
        const result = await api.post<{ seekId?: string; gameId?: string }>('/api/seeks', posting ? { ...settings, discord: true } : settings);
        onClose();
        if (result.gameId) navigate(`/${result.gameId}`);
      }
    } catch (err) {
      setError((err as Error).message);
      setPending(err instanceof ApiError && err.code === 'tooManyChallenges' && Array.isArray(err.data.pending) ? (err.data.pending as ChallengeView[]) : []);
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: string) => {
    try {
      await api.delete(`/api/challenges/${id}`);
    } catch (err) {
      // Answered or expired meanwhile: it is no longer in the way either.
      if (!(err instanceof ApiError && err.code === 'challengeNotFound')) return setError((err as Error).message);
    }
    setPending((list) => list.filter((challenge) => challenge.id !== id));
    setError(null);
  };

  /** The clock follows the suggestion for the mode until the player sets it themselves. */
  const pickMode = (next: Mode) => {
    setMode(next);
    if (clockTouched) return;
    setMinutes(SUGGESTED_TIME[next].initial / 60);
    setIncrement(SUGGESTED_TIME[next].increment);
  };

  const touch =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setClockTouched(true);
      set(value);
    };

  /** A scheduled game is always a live one, and casual at first: rated ones need a record of showing up. */
  const pickWhen = (next: When) => {
    setWhen(next);
    if (next !== 'schedule') return;
    setSpeed('live');
    setRated(false);
  };

  const pickRated = (next: boolean) => {
    setRated(next);
    // The unofficial rules are for casual games only; a rated game goes back to the rulebook.
    if (!next) return;
    resetRules();
  };

  /** Back to the rulebook: every unofficial rule off. */
  const resetRules = () => {
    setFreeDraft(false);
    setFullDraft(false);
    setBlindDraft(false);
    setAfterDraft('first');
    setDoneWithLast(false);
    setPartialBetrayal(false);
    setRandomFirst(false);
  };

  const pickClock = (kind: ClockKind) => {
    setClockTouched(true);
    setClockKind(kind);
    // A Fischer clock needs some main time.
    if (kind === 'increment' && minutes === 0) setMinutes(1);
  };

  return (
    <Modal title={to ? t.create.challengeTitle(to) : target === 'friend' ? t.create.friendTitle : t.create.lobbyTitle} onClose={onClose}>
      <form class="form3 create-game ligungi-create" onSubmit={submit}>
        <OptionCards
          name="cg-mode"
          legend={t.common.mode}
          layout="segmented"
          value={mode}
          options={MODES.map((m) => ({ value: m, label: t.modes[m] }))}
          onChange={pickMode}
          help={t.modeDescriptions[mode]}
        />

        <div class="ligungi-create__type">
          <OptionCards
            name="cg-rated"
            legend={t.create.type}
            layout="segmented"
            value={ranked}
            options={[
              { value: false, label: t.casual },
              { value: true, label: t.rated, disabled: !canRate, title: user ? '' : t.create.loginForRated },
            ]}
            onChange={pickRated}
            help={ranked ? t.create.ratedHelp : t.create.casualHelp}
          />
          {scheduling && ranked && <p class="ligungi-create__note">{t.create.ratedScheduleNote}</p>}
        </div>

        <div class="ligungi-create__speed">
          <OptionCards
            name="cg-speed"
            legend={t.create.speed}
            layout="segmented"
            value={speed}
            options={[
              { value: 'live' as const, label: t.create.speedLive },
              {
                value: 'correspondence' as const,
                label: t.create.speedCorrespondence,
                disabled: !user || scheduling,
                title: user ? '' : t.create.correspondenceLogin,
              },
              { value: 'unlimited' as const, label: t.noClock, disabled: scheduling },
            ]}
            onChange={setSpeed}
          />
          {speed === 'live' && (
            <div class="ligungi-create__box">
              <div class="ligungi-create__clock">
                <OptionCards
                  name="cg-clock"
                  legend={t.create.clock}
                  hideLegend
                  layout="segmented"
                  value={clockKind}
                  options={[
                    { value: 'increment' as const, label: t.create.clockIncrement },
                    { value: 'byoyomi' as const, label: t.create.clockByoyomi },
                  ]}
                  onChange={pickClock}
                />
                <strong class="ligungi-create__summary">{formatTimeControl(timeControl)}</strong>
              </div>
              <Slider id="cg-minutes" label={t.create.minutes} values={byo ? BYOYOMI_MINUTES : MINUTES} value={minutes} onChange={touch(setMinutes)} />
              {byo ? (
                <>
                  <OptionCards
                    name="cg-byoyomi"
                    legend={t.create.byoyomiSeconds}
                    layout="segmented"
                    value={byoyomi}
                    options={BYOYOMI_SECONDS.map((s) => ({ value: s, label: `${s} s` }))}
                    onChange={touch(setByoyomi)}
                  />
                  <OptionCards
                    name="cg-periods"
                    legend={t.create.periods}
                    layout="segmented"
                    value={periods}
                    options={PERIODS.map((n) => ({ value: n, label: String(n) }))}
                    onChange={touch(setPeriods)}
                  />
                </>
              ) : (
                <Slider
                  id="cg-increment"
                  label={t.create.increment}
                  values={INCREMENTS}
                  value={increment}
                  format={(s) => `${s} s`}
                  onChange={touch(setIncrement)}
                />
              )}
              <p class="ligungi-create__note">
                {byo ? t.create.byoyomiText(minutes, byoyomi, periods) : t.create.incrementText(Math.max(1, minutes), increment)}
              </p>
            </div>
          )}
          {speed === 'correspondence' && (
            <div class="ligungi-create__box">
              <OptionCards
                name="cg-days"
                legend={t.create.daysPerMove}
                layout="segmented"
                value={days}
                options={CORRESPONDENCE_DAYS.map((n) => ({ value: n, label: t.days(n) }))}
                onChange={setDays}
              />
              <p class="ligungi-create__note">{t.create.correspondenceHelp}</p>
            </div>
          )}
          {speed === 'unlimited' && <p class="ligungi-create__box ligungi-create__note">{t.create.unlimitedNote}</p>}
        </div>

        <OptionCards
          name="cg-color"
          legend={t.common.yourColor}
          layout="segmented"
          value={color}
          options={colorChoiceOptions(t).map((option) => ({
            ...option,
            icon: <span class={`ligungi-choice__disc ligungi-choice__disc--${option.value}`} aria-hidden="true" />,
          }))}
          onChange={setColor}
          help={drawn ? t.create.rules.drawnStarts : t.common.whiteStarts}
        />

        {!ranked && (
          <Disclosure title={t.create.rules.title} {...(tags.length > 0 ? { badge: t.create.rules.active(tags.length), summary: tags.join(' · ') } : {})}>
            <p class="ligungi-create__note">{t.create.rules.intro}</p>
            <div class="ligungi-create__rules">
              {draftMode && (
                <Field
                  label={t.create.rules.draft}
                  htmlFor="cg-draft"
                  help={
                    full
                      ? t.create.rules.draftFullHelp
                      : blind
                        ? t.create.rules.draftBlindHelp
                        : free
                          ? t.freeDraftHint
                          : speed === 'live'
                            ? `${t.create.rules.draftBookHelp} ${t.create.rules.draftBlindLive}`
                            : t.create.rules.draftBookHelp
                  }
                >
                  <Select
                    id="cg-draft"
                    value={full ? 'full' : blind ? 'blind' : free ? 'free' : 'book'}
                    options={[
                      { value: 'book' as const, label: t.create.rules.draftBook },
                      { value: 'free' as const, label: t.create.rules.draftFree },
                      { value: 'full' as const, label: t.create.rules.draftFull },
                      { value: 'blind' as const, label: t.create.rules.draftBlind, disabled: speed === 'live' },
                    ]}
                    onChange={(kind) => {
                      setFreeDraft(kind === 'free');
                      setFullDraft(kind === 'full');
                      setBlindDraft(kind === 'blind');
                    }}
                  />
                </Field>
              )}
              {draftMode && (
                <Field label={t.create.rules.after} htmlFor="cg-after" help={t.create.rules.afterHelp[after]}>
                  <Select
                    id="cg-after"
                    value={after}
                    options={AFTER_DRAFT.filter((value) => !blind || value === 'first' || value === 'second').map((value) => ({
                      value,
                      label: t.create.rules.afterNames[value],
                    }))}
                    onChange={setAfterDraft}
                  />
                </Field>
              )}
              {draftMode && !full && !blind && (
                <Field label={t.create.rules.done} htmlFor="cg-done" help={withLast ? t.create.rules.doneLastHelp : t.create.rules.doneTurnHelp}>
                  <Select
                    id="cg-done"
                    value={withLast}
                    options={[
                      { value: false, label: t.create.rules.doneTurn },
                      { value: true, label: t.create.rules.doneLast },
                    ]}
                    onChange={setDoneWithLast}
                  />
                </Field>
              )}
              {betrayalChoice && (
                <Field
                  label={t.create.rules.betrayal}
                  htmlFor="cg-betrayal"
                  help={partial ? t.create.rules.betrayalPartialHelp : t.create.rules.betrayalAllHelp}
                >
                  <Select
                    id="cg-betrayal"
                    value={partial}
                    options={[
                      { value: false, label: t.create.rules.betrayalAll },
                      { value: true, label: t.create.rules.betrayalPartial },
                    ]}
                    onChange={setPartialBetrayal}
                  />
                </Field>
              )}
              <Field label={t.create.rules.first} htmlFor="cg-first" help={drawn ? t.create.rules.firstDrawnHelp : t.create.rules.firstWhiteHelp}>
                <Select
                  id="cg-first"
                  value={drawn}
                  options={[
                    { value: false, label: t.create.rules.firstWhite },
                    { value: true, label: t.create.rules.firstDrawn },
                  ]}
                  onChange={setRandomFirst}
                />
              </Field>
            </div>
            {tags.length > 0 && (
              <button type="button" class="button button-empty ligungi-create__reset" onClick={resetRules}>
                {t.create.rules.reset}
              </button>
            )}
          </Disclosure>
        )}

        {canSchedule && (
          <div class="ligungi-create__when">
            <Checkbox
              id="cg-schedule"
              checked={scheduling}
              disabled={!user}
              title={user ? '' : t.create.scheduleLogin}
              label={t.create.scheduleLater}
              {...(scheduling ? {} : { help: t.create.scheduleLaterHelp })}
              onChange={(checked) => pickWhen(checked ? 'schedule' : 'now')}
            />
            {scheduling && (
              <div class="ligungi-create__box">
                <FieldRow>
                  <Field label={t.create.date} htmlFor="cg-date">
                    <input
                      id="cg-date"
                      type="date"
                      class="form-control"
                      required
                      min={localDate(new Date())}
                      max={localDate(new Date(serverNow() + SCHEDULE.maxAheadMs))}
                      value={date}
                      onInput={(e) => setDate((e.target as HTMLInputElement).value)}
                    />
                  </Field>
                  <Field label={t.create.time} htmlFor="cg-time">
                    <input id="cg-time" type="time" class="form-control" required value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} />
                  </Field>
                </FieldRow>
                <p class="ligungi-create__note">
                  {t.create.scheduleHelp(timeZone())} {t.create.scheduleNote}
                </p>
              </div>
            )}
          </div>
        )}

        {postable && (
          <div class="ligungi-create__discord">
            <Checkbox
              id="cg-discord"
              checked={posting}
              disabled={!linked}
              label={t.create.discordPost}
              {...(linked ? { help: (scheduling ? t.create.discordHelpScheduled : t.create.discordHelp)(discord?.link?.discordName ?? '') } : {})}
              onChange={setPost}
            />
            {/* Not dimmed with the disabled box: it says how to turn the option on. */}
            {!linked && (
              <small class="form-help ligungi-create__discord-help">{discord?.link?.paused ? t.create.discordPaused : t.create.discordUnlinked}</small>
            )}
            {!linked &&
              (discord?.link?.paused ? (
                <a class="button button-empty ligungi-create__discord-link" href={LINKS.discord} target="_blank" rel="noopener noreferrer">
                  {t.create.discordJoin}
                </a>
              ) : (
                <a class="button button-empty ligungi-create__discord-link" href="/api/discord/link?back=create" onClick={keepDraft}>
                  {t.create.discordLink}
                </a>
              ))}
          </div>
        )}

        {error && <p class="error">{error}</p>}
        {pending.length > 0 && (
          <div class="ligungi-create__pending">
            <p class="ligungi-create__note">{t.create.pendingTitle}</p>
            <ul>
              {pending.map((challenge) => (
                <li key={challenge.id}>
                  <span id={`cg-pending-${challenge.id}`}>
                    {challenge.destination ? t.challenge.yourDirect(challenge.destination.name) : t.challenge.yourLink}
                    <small>
                      {t.modes[challenge.settings.mode]} · {speedText(t, challenge.settings)}
                    </small>
                  </span>
                  <button
                    type="button"
                    class="button button-empty button-red"
                    aria-describedby={`cg-pending-${challenge.id}`}
                    onClick={() => void withdraw(challenge.id)}
                  >
                    {t.challenge.cancel}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <SubmitButton disabled={busy}>
          {scheduling ? t.create.scheduleCreate : to ? t.create.sendChallenge : target === 'friend' ? t.create.createLink : t.create.create}
        </SubmitButton>
      </form>
    </Modal>
  );
};
