// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  REPORT_DETAILS_MAX,
  type FirstMateReview,
  type ModEmails,
  type ModHolidays,
  type ModLogEntry,
  type ModMailbox,
  type ModPuzzles,
  type ModRatings,
  type ReportView,
} from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { ModLog } from '../mod/ModLog.tsx';
import { Disclosure, Field, SettingRow, SubmitButton, Toggle } from '../components/ui.tsx';
import { formatDate, useT } from '../i18n/index.ts';
import { session } from '../core/session.ts';
import { useStore } from '../core/store.ts';

const ReportCard = ({ report, onClosed }: { report: ReportView; onClosed: () => void }) => {
  const t = useT();
  const [resolution, setResolution] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/mod/reports/${report.id}/close`, { resolution });
      onClosed();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <li class="ligungi-card ligungi-report">
      <div class="ligungi-report__head">
        <a class="ligungi-report__target" href={`/@/${report.target.name}`}>
          {report.target.name}
        </a>
        <span class="ligungi-report__reason">{t.report.reasons[report.reason]}</span>
      </div>
      {report.details && <p class="ligungi-report__details">{report.details}</p>}
      <p class="ligungi-report__meta">
        {t.mod.reportedBy(report.reporter.name, formatDate(t, report.createdAt))}
        {report.gameId && (
          <>
            {' · '}
            <a href={`/${report.gameId}`}>{t.mod.game}</a>
          </>
        )}
        {report.studyId && (
          <>
            {' · '}
            {report.chapterId ? (
              <a href={`/study/${report.studyId}?chapter=${report.chapterId}${report.chapterPath ? `&move=${report.chapterPath}` : ''}`}>{t.mod.chapter}</a>
            ) : (
              <a href={`/study/${report.studyId}`}>{t.mod.study}</a>
            )}
          </>
        )}
      </p>
      {report.chat && (
        <div class="ligungi-report__chat" role="group" aria-label={t.mod.chat} tabIndex={0}>
          {report.chat.length === 0 && <p>{t.mod.chatEmpty}</p>}
          {report.chat.map((line, index) => (
            <p key={index}>
              <strong>{line.author}</strong> <span dir="auto">{line.phrase ? t.chat.phrases[line.phrase] : line.text}</span>
            </p>
          ))}
        </div>
      )}
      {report.blurs && <p class="ligungi-report__meta">{t.mod.blurs(report.target.name, report.blurs.target, report.blurs.opponent)}</p>}
      {report.status === 'closed' ? (
        <p class="ligungi-report__resolution">
          <strong>{t.mod.closedBy(report.closedBy ?? '', formatDate(t, report.closedAt ?? report.createdAt))}:</strong> {report.resolution}
        </p>
      ) : (
        <form class="form3" onSubmit={close}>
          <Field label={t.mod.resolution} htmlFor={`resolution-${report.id}`}>
            <input
              id={`resolution-${report.id}`}
              class="form-control"
              required
              maxLength={REPORT_DETAILS_MAX}
              value={resolution}
              onInput={(e) => setResolution((e.target as HTMLInputElement).value)}
            />
          </Field>
          {error && <p class="error">{error}</p>}
          <SubmitButton disabled={busy}>{t.mod.close}</SubmitButton>
        </form>
      )}
    </li>
  );
};

/** Players who solved many puzzles in a very short time, and puzzles players did not like: to look at, nothing happens on its own. */
const PuzzlesReview = ({ view }: { view: ModPuzzles }) => {
  const t = useT();
  return (
    <>
      <section class="ligungi-card ligungi-mod__log">
        <p class="ligungi-notice">{view.fast.length === 0 ? t.mod.noFastSolvers : t.mod.fastSolvers}</p>
        <ol class="ligungi-mod-log">
          {view.fast.map(({ user, solved, seconds, at }) => (
            <li key={user.id}>
              <span class="ligungi-mod-log__head">
                <a href={`/@/${user.name}`}>{user.name}</a>
              </span>
              <span class="ligungi-mod-log__details">{t.mod.fastRun(solved, seconds)}</span>
              <small>{formatDate(t, at)}</small>
            </li>
          ))}
        </ol>
      </section>
      <section class="ligungi-card ligungi-mod__log">
        <p class="ligungi-notice">{view.disliked.length === 0 ? t.mod.noDislikedPuzzles : t.mod.dislikedPuzzles}</p>
        <ol class="ligungi-mod-log">
          {view.disliked.map(({ id, up, down }) => (
            <li key={id}>
              <span class="ligungi-mod-log__head">
                <a href={`/puzzles/${id}`}>#{id}</a>
              </span>
              <span class="ligungi-mod-log__details">{t.mod.puzzleOpinion(down, up)}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
};

/** Players who gained many points from accounts that play mostly against them: to look at, nothing happens on its own. */
const RatingsReview = ({ view }: { view: ModRatings }) => {
  const t = useT();
  const r = t.mod.ratings;
  return (
    <section class="ligungi-card ligungi-mod__log">
      <p class="ligungi-notice">{view.concentrated.length === 0 ? r.none : r.intro}</p>
      <ol class="ligungi-mod-log">
        {view.concentrated.map(({ user, points, games, total, sources }) => (
          <li key={user.id}>
            <span class="ligungi-mod-log__head">
              <a href={`/@/${user.name}`}>{user.name}</a>
            </span>
            <span class="ligungi-mod-log__details">{r.gained(points, games, total)}</span>
            {sources.map((source) => (
              <small key={source.user.id}>
                <a href={`/@/${source.user.name}`}>{source.user.name}</a>: {r.source(source.points, source.games, source.total)}
              </small>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
};

/** Turns what the site shows for the holidays off and on for everyone, at once and without a deploy. */
const HolidaySwitch = ({ on, onChanged }: { on: boolean; onChanged: (view: ModHolidays) => void }) => {
  const h = useT().mod.holidays;
  const [error, setError] = useState<string | null>(null);
  const turn = (next: boolean) => {
    setError(null);
    api
      .post<ModHolidays>('/api/mod/holidays', { on: next })
      .then(onChanged)
      .catch((err: Error) => setError(err.message));
  };
  return (
    <section class="ligungi-card ligungi-mod__log">
      <SettingRow title={h.switch} htmlFor="mod-holidays" help={h.switchHelp}>
        <Toggle id="mod-holidays" checked={on} label={h.switch} onChange={turn} />
      </SettingRow>
      {error && <p class="error">{error}</p>}
    </section>
  );
};

/** The earliest mate of the year that qualifies for the prize, which a moderator gives after looking at the game. */
const FirstMateCard = ({ review, onConfirmed }: { review: FirstMateReview | null; onConfirmed: (review: FirstMateReview) => void }) => {
  const t = useT();
  const h = t.mod.holidays;
  const [error, setError] = useState<string | null>(null);
  if (!review) return <p class="ligungi-card ligungi-mod__empty">{h.none}</p>;
  const confirm = () => {
    setError(null);
    api
      .post<FirstMateReview>('/api/mod/holidays/first-mate', { game: review.game })
      .then(onConfirmed)
      .catch((err: Error) => setError(err.message));
  };
  return (
    <section class="ligungi-card ligungi-mod__log">
      <p class="ligungi-notice">{review.confirmed ? h.confirmed(review.winner.name) : h.review}</p>
      <p>
        <a href={`/${review.game}`}>{h.line(review.winner.name, review.loser.name, review.moves)}</a> <small>{formatDate(t, review.at)}</small>
      </p>
      {error && <p class="error">{error}</p>}
      {!review.confirmed && (
        <button type="button" class="button" onClick={confirm}>
          {h.confirm}
        </button>
      )}
    </section>
  );
};

/** From this share of its cap on, a mailbox is shown as close to it. */
const NEAR_CAP = 0.8;

/** One mailbox the site sends from: the last 24 hours against its cap, and one number per day of the last 30. */
const MailboxCard = ({ mailbox }: { mailbox: ModMailbox }) => {
  const t = useT();
  const e = t.mod.emails;
  const { address, flows, cap, reserve, sent, days } = mailbox;
  const state = sent >= cap ? 'full' : sent >= cap * NEAR_CAP ? 'near' : null;
  const total = days.reduce((sum, day) => sum + day.sent, 0);
  const peak = Math.max(0, ...days.map((day) => day.sent));
  const flowList = new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(flows.map((flow) => e.flowNames[flow]));
  const dayLabel = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(t.locale, { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });
  return (
    <section class={`ligungi-card ligungi-mod__log ligungi-mod-mail${state ? ` ligungi-mod-mail--${state}` : ''}`}>
      <h2 class="ligungi-mod-mail__address">{address}</h2>
      <p class="ligungi-mod-mail__flows">{e.flows(flowList)}</p>
      <div class="ligungi-mod-mail__today">
        <p>
          <strong>{e.sent(sent, cap)}</strong>
          {state && <span class="ligungi-mod-mail__state">{e[state]}</span>}
        </p>
        <span class="ligungi-mod-mail__gauge" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (sent / cap) * 100)}%` }} />
        </span>
      </div>
      {reserve > 0 && <p class="ligungi-mod-mail__note">{e.reserve(reserve)}</p>}
      <Disclosure title={e.days} summary={total === 0 ? e.daysNone : e.daysSummary(total, peak)}>
        <table class="slist ligungi-mod-mail__days">
          <caption>{e.daysCaption}</caption>
          <thead>
            <tr>
              <th scope="col">{e.day}</th>
              <th scope="col">{e.count}</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map(({ day, sent: count }) => (
              <tr key={day}>
                <td>{dayLabel(day)}</td>
                <td>
                  <span class="ligungi-mod-mail__count">
                    <span class="ligungi-mod-mail__bar" aria-hidden="true" style={{ '--share': Math.min(1, count / cap) }} />
                    {count}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Disclosure>
    </section>
  );
};

/** The mailboxes the site sends from, so the moderators see when the email plan needs to grow. */
const EmailsReview = ({ view }: { view: ModEmails }) => {
  const e = useT().mod.emails;
  return (
    <>
      <p class="ligungi-card ligungi-mod__log ligungi-notice">{e.intro(e.plans[view.plan])}</p>
      {view.mailboxes.map((mailbox) => (
        <MailboxCard key={mailbox.address} mailbox={mailbox} />
      ))}
    </>
  );
};

/**
 * The moderators' page: reports to handle (open or closed), what puzzles and ratings may need a look at, the holidays,
 * the site's email sends and the log of every moderation action.
 */
export const ModPage = () => {
  const t = useT();
  const { loaded, moderator } = useStore(session);
  const [tab, setTab] = useState<'open' | 'closed' | 'puzzles' | 'ratings' | 'holidays' | 'emails' | 'log'>('open');
  const [holidays, setHolidays] = useState<ModHolidays | null>(null);
  const [reports, setReports] = useState<ReportView[] | null>(null);
  const [log, setLog] = useState<ModLogEntry[] | null>(null);
  const [puzzles, setPuzzles] = useState<ModPuzzles | null>(null);
  const [ratings, setRatings] = useState<ModRatings | null>(null);
  const [emails, setEmails] = useState<ModEmails | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    if (tab === 'log') {
      api
        .get<ModLogEntry[]>('/api/mod/log')
        .then(setLog)
        .catch((err: Error) => setError(err.message));
    } else if (tab === 'puzzles') {
      api
        .get<ModPuzzles>('/api/mod/puzzles')
        .then(setPuzzles)
        .catch((err: Error) => setError(err.message));
    } else if (tab === 'ratings') {
      api
        .get<ModRatings>('/api/mod/ratings')
        .then(setRatings)
        .catch((err: Error) => setError(err.message));
    } else if (tab === 'emails') {
      api
        .get<ModEmails>('/api/mod/emails')
        .then(setEmails)
        .catch((err: Error) => setError(err.message));
    } else if (tab === 'holidays') {
      api
        .get<ModHolidays>('/api/mod/holidays')
        .then(setHolidays)
        .catch((err: Error) => setError(err.message));
    } else {
      setReports(null);
      api
        .get<ReportView[]>(`/api/mod/reports?status=${tab}`)
        .then(setReports)
        .catch((err: Error) => setError(err.message));
    }
  };
  useEffect(() => {
    if (moderator) load();
  }, [tab, moderator]);

  if (loaded && !moderator) {
    return (
      <main class="ligungi-page ligungi-mod">
        <p class="ligungi-card ligungi-mod__denied">{t.errors.notModerator}</p>
      </main>
    );
  }

  const tabs = [
    ['open', `${t.mod.reports}: ${t.mod.open}`],
    ['closed', `${t.mod.reports}: ${t.mod.closed}`],
    ['puzzles', t.puzzles.title],
    ['ratings', t.mod.ratings.tab],
    ['holidays', t.mod.holidays.tab],
    ['emails', t.mod.emails.tab],
    ['log', t.mod.log],
  ] as const;

  return (
    <main class="ligungi-page ligungi-mod">
      <header class="ligungi-mod__head">
        <h1>{t.mod.title}</h1>
        <div class="ligungi-segmented" role="group" aria-label={t.mod.title}>
          {tabs.map(([value, label]) => (
            <button key={value} type="button" class={tab === value ? 'active' : ''} aria-pressed={tab === value} onClick={() => setTab(value)}>
              {label}
            </button>
          ))}
        </div>
      </header>
      {error && <p class="error">{error}</p>}
      {tab === 'log' ? (
        log && (
          <section class="ligungi-card ligungi-mod__log">
            <ModLog entries={log} />
          </section>
        )
      ) : tab === 'puzzles' ? (
        puzzles && <PuzzlesReview view={puzzles} />
      ) : tab === 'ratings' ? (
        ratings && <RatingsReview view={ratings} />
      ) : tab === 'emails' ? (
        emails && <EmailsReview view={emails} />
      ) : tab === 'holidays' ? (
        holidays && (
          <>
            <HolidaySwitch on={holidays.on} onChanged={setHolidays} />
            <FirstMateCard review={holidays.firstMate} onConfirmed={(firstMate) => setHolidays({ ...holidays, firstMate })} />
          </>
        )
      ) : reports === null ? null : reports.length === 0 ? (
        <p class="ligungi-card ligungi-mod__empty">{t.mod.noReports}</p>
      ) : (
        <ul class="ligungi-mod__reports">
          {reports.map((report) => (
            <ReportCard key={report.id} report={report} onClosed={load} />
          ))}
        </ul>
      )}
    </main>
  );
};
