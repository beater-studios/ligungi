// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { REPORT_DETAILS_MAX, type FirstMateReview, type ModHolidays, type ModLogEntry, type ModPuzzles, type ReportView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { ModLog } from '../mod/ModLog.tsx';
import { Field, SettingRow, SubmitButton, Toggle } from '../components/ui.tsx';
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

/** The moderators' page: reports to handle (open or closed), what puzzles may need a look at and the log of every moderation action. */
export const ModPage = () => {
  const t = useT();
  const { loaded, moderator } = useStore(session);
  const [tab, setTab] = useState<'open' | 'closed' | 'puzzles' | 'holidays' | 'log'>('open');
  const [holidays, setHolidays] = useState<ModHolidays | null>(null);
  const [reports, setReports] = useState<ReportView[] | null>(null);
  const [log, setLog] = useState<ModLogEntry[] | null>(null);
  const [puzzles, setPuzzles] = useState<ModPuzzles | null>(null);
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
    ['holidays', t.mod.holidays.tab],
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
