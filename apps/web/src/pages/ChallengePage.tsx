// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ChallengeView } from '@ligungi/protocol';
import { useEffect, useState } from 'preact/hooks';
import { LoadError } from '../components/LoadError.tsx';
import { api } from '../core/api.ts';
import { useLoad } from '../core/load.ts';
import { inActivity } from '../discord/activity.ts';
import { playerName, ruleTags, speedText, useT } from '../i18n/index.ts';
import { navigate } from '../core/router.ts';
import { Avatar, PlayerTitle } from '../players/Avatar.tsx';
import { session } from '../core/session.ts';
import { socket } from '../core/socket.ts';
import { useStore } from '../core/store.ts';
import { useCopy } from '../core/hooks.ts';

export const ChallengePage = ({ id }: { id: string }) => {
  const t = useT();
  const { user } = useStore(session);
  const { data: challenge, error: failed, reload, set } = useLoad(`${id} ${user?.id}`, () => api.get<ChallengeView>(`/api/challenges/${id}`));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { copied, copy } = useCopy();

  useEffect(() => {
    const unsubscribe = socket.subscribe(`challenge:${id}`);
    const off = socket.on((message) => {
      if (message.t === 'challenge' && message.challenge.id === id) set(() => message.challenge);
    });
    return () => {
      unsubscribe();
      off();
    };
  }, [id, set]);

  useEffect(() => {
    if (challenge?.status === 'accepted' && challenge.gameId) navigate(`/${challenge.gameId}`, true);
  }, [challenge]);

  if (failed && !challenge)
    return (
      <main class="ligungi-page ligungi-challenge-page">
        <section class="ligungi-card ligungi-challenge__card">
          <h1>{t.challenge.title}</h1>
          <LoadError error={failed} onRetry={reload} />
        </section>
      </main>
    );
  if (!challenge) return <main class="ligungi-page ligungi-challenge-page" />;

  const link = `${window.location.origin}/challenge/${challenge.id}`;
  const answer = async (send: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await send();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const accept = () =>
    answer(async () => {
      const { gameId } = await api.post<{ gameId: string }>(`/api/challenges/${id}/accept`);
      navigate(`/${gameId}`, true);
    });
  const cancel = () => answer(() => api.delete(`/api/challenges/${id}`));
  const decline = () => answer(() => api.post(`/api/challenges/${id}/decline`));
  const { destination } = challenge;
  const forMe = Boolean(destination?.user && destination.user.id === user?.id);

  const { settings, challenger } = challenge;
  // Someone looking at a challenge meant for another player: describe it from the outside.
  const bystander = !challenge.mine && destination !== null && !forMe;
  // The challenger's colour choice, seen from the viewer: the receiver gets the other side.
  const myColor = challenge.mine || bystander || settings.color === 'random' ? settings.color : settings.color === 'white' ? 'black' : 'white';
  const label = challenge.mine
    ? destination
      ? t.challenge.yourDirect(destination.name)
      : t.challenge.yourLink
    : bystander
      ? t.challenge.title
      : t.challenge.received;
  const person = challenge.mine && destination ? destination : challenger;
  const personLink = (name: string) => (person.user ? <a href={`/@/${person.user.name}`}>{name}</a> : name);
  const tiles: Array<[string, string]> = [
    [t.common.mode, t.modes[settings.mode]],
    [t.challenge.time, speedText(t, settings)],
    [t.challenge.type, [settings.rated ? t.rated : t.casual, ...ruleTags(t, settings)].join(' · ')],
    [bystander ? t.challenge.challengerColor : t.common.yourColor, t.colorChoices[myColor]],
  ];

  return (
    <main class="ligungi-page ligungi-challenge-page">
      <section class="ligungi-card ligungi-challenge__card">
        <p class={`ligungi-challenge__label${challenge.mine || bystander ? '' : ' is-received'}`}>{label}</p>
        {challenge.mine && !destination ? (
          // Inside the Discord Activity the call is the invitation: the opponent is whoever in the call joins this room.
          <h1>{inActivity ? t.discordActivity.waitingTitle : t.challenge.linkTitle}</h1>
        ) : (
          <div class="ligungi-challenge__who">
            <Avatar name={playerName(t, person)} look={person.look} size="large" />
            <div>
              <h1>
                {challenge.mine
                  ? personLink(playerName(t, person))
                  : bystander && destination
                    ? t.challenge.challengesOther(personLink(playerName(t, person)), destination.name)
                    : t.challenge.challengesYou(personLink(playerName(t, person)))}
              </h1>
              <PlayerTitle look={person.look} />
              {person.rating !== null && <p>{t.challenge.rating(person.rating, t.modes[settings.mode])}</p>}
            </div>
          </div>
        )}

        <dl class="ligungi-challenge__tiles">
          {tiles.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {challenge.status === 'canceled' && <p class="ligungi-challenge__notice">{t.challenge.canceled}</p>}
        {challenge.status === 'declined' && (
          <p class="ligungi-challenge__notice">{challenge.mine && destination ? t.challenge.declinedBy(destination.name) : t.challenge.declined}</p>
        )}

        {challenge.status === 'open' && challenge.mine && !destination && !inActivity && (
          <div class="copy-me">
            <input
              class="copy-me__target"
              readOnly
              spellcheck={false}
              aria-label={t.challenge.linkLabel}
              value={link}
              onFocus={(e) => (e.target as HTMLInputElement).select()}
            />
            <button type="button" class="copy-me__button button" onClick={() => void copy(link)}>
              {copied ? t.challenge.copied : t.challenge.copy}
            </button>
          </div>
        )}
        {challenge.status === 'open' && challenge.mine && (
          <>
            <p class="ligungi-challenge__waiting" role="status">
              {destination ? t.challenge.waitingFor(destination.name) : t.challenge.waiting}
            </p>
            <button type="button" class="button button-empty button-red ligungi-challenge__cancel" disabled={busy} onClick={() => void cancel()}>
              {t.challenge.cancel}
            </button>
          </>
        )}

        {challenge.status === 'open' && !challenge.mine && destination && !forMe && (
          <p class="ligungi-challenge__notice">{user ? t.challenge.forSomeoneElse : t.challenge.loginToAnswer}</p>
        )}
        {challenge.status === 'open' &&
          !challenge.mine &&
          (forMe || !destination) &&
          (settings.rated && !user ? (
            <p class="ligungi-challenge__notice">{t.challenge.ratedLogin}</p>
          ) : (
            <div class={`ligungi-challenge__actions${forMe ? '' : ' is-single'}`}>
              <button type="button" class="button ligungi-button-good" disabled={busy} onClick={() => void accept()}>
                {t.challenge.accept}
              </button>
              {forMe && (
                <button type="button" class="button button-empty button-red" disabled={busy} onClick={() => void decline()}>
                  {t.challenge.decline}
                </button>
              )}
            </div>
          ))}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
};
