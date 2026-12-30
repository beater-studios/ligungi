// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AccountSettings } from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../../core/api.ts';
import { OptionCards, SettingRow, Toggle } from '../../components/ui.tsx';
import { useT } from '../../i18n/index.ts';
import { icons } from '../../icons.ts';

export const PrivacySettings = () => {
  const t = useT();
  const [choices, setChoices] = useState<AccountSettings | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** What the server has, as of its last answer. */
  const stored = useRef<AccountSettings | null>(null);
  // Saved one at a time, in the order they were made; only the last one says how it went and what is stored now.
  const saving = useRef(Promise.resolve());
  const latest = useRef(0);
  const failure = useRef<string | null>(null);
  useEffect(() => {
    api
      .get<AccountSettings>('/api/account/settings')
      .then((loaded) => setChoices((stored.current = loaded)))
      .catch((err: Error) => setMessage({ ok: false, text: err.message }));
  }, []);

  const change = (patch: Partial<AccountSettings>) => {
    const request = ++latest.current;
    setChoices((current) => current && { ...current, ...patch });
    setMessage(null);
    saving.current = saving.current.then(async () => {
      try {
        stored.current = await api.post<AccountSettings>('/api/account/settings', patch);
      } catch (err) {
        failure.current = (err as Error).message;
        // It may have been saved all the same, with only the answer lost.
        stored.current = await api.get<AccountSettings>('/api/account/settings').catch(() => stored.current);
      }
      if (request !== latest.current) return;
      setChoices(stored.current);
      setMessage(failure.current === null ? { ok: true, text: t.account.challengesSaved } : { ok: false, text: failure.current });
      failure.current = null;
    });
  };

  const options = [
    { value: 'everyone' as const, label: t.account.policyEveryone },
    { value: 'following' as const, label: t.account.policyFollowing },
    { value: 'nobody' as const, label: t.account.policyNobody },
  ];
  return (
    <form class="form3" onSubmit={(e) => e.preventDefault()}>
      {choices && (
        <>
          <OptionCards
            name="acc-challenges"
            legend={t.account.challengesTitle}
            layout="segmented"
            value={choices.challengePolicy}
            options={options}
            onChange={(challengePolicy) => change({ challengePolicy })}
            help={t.account.challengesText}
          />
          <OptionCards
            name="acc-followers"
            legend={t.account.followTitle}
            layout="segmented"
            value={choices.followPolicy}
            options={options}
            onChange={(followPolicy) => change({ followPolicy })}
            help={t.account.followText}
          />
          <SettingRow title={t.account.chatTitle} help={t.account.chatText} htmlFor="acc-chat">
            <Toggle id="acc-chat" checked={choices.chat} label={t.account.chatTitle} onChange={(chat) => change({ chat })} />
          </SettingRow>
          <SettingRow title={t.account.puzzleRankingTitle} help={t.account.puzzleRankingText} htmlFor="acc-puzzle-ranking">
            <Toggle
              id="acc-puzzle-ranking"
              checked={choices.puzzleRanking}
              label={t.account.puzzleRankingTitle}
              onChange={(puzzleRanking) => change({ puzzleRanking })}
            />
          </SettingRow>
        </>
      )}
      {message && (
        <p class={message.ok ? 'ligungi-success' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </form>
  );
};

/** The players this account blocked, each with a link to their profile and a button to unblock. */
export const BlockedPlayers = () => {
  const t = useT();
  const [names, setNames] = useState<readonly string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<string[]>('/api/account/blocks')
      .then(setNames)
      .catch((err: Error) => setError(err.message));
  }, []);

  const unblock = async (name: string) => {
    setError(null);
    try {
      await api.delete(`/api/users/${encodeURIComponent(name)}/block`);
      setNames((current) => current && current.filter((other) => other !== name));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <h2>{t.account.blockedTitle}</h2>
      <p>{t.account.blockedText}</p>
      {names && names.length === 0 && <p>{t.account.blockedEmpty}</p>}
      {names && names.length > 0 && (
        <ul class="ligungi-blocked">
          {names.map((name) => (
            <li key={name}>
              <a href={`/@/${encodeURIComponent(name)}`}>{name}</a>
              <button type="button" class="button button-empty text" data-icon={icons.X} onClick={() => void unblock(name)}>
                {t.account.unblock}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p class="error" role="status">
          {error}
        </p>
      )}
    </>
  );
};
