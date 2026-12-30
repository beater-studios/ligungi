// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  PROFILE_BIO_MAX,
  type AccountLook,
  type AccountSettings,
  type DiscordLinkView,
  type ProfileDetails,
  type SessionView,
  type TwoFactorSetup,
  type TwoFactorView,
} from '@ligungi/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { act } from 'preact/test-utils';
import { click, find, findAll, openSite, resetSite, server, settle, submit, type } from '../support/site.tsx';
import { ALICE } from '../support/fixtures.ts';
import { failure, unreachable } from '../support/server.ts';

const { accountEmail, session: signedIn } = await import('../../src/core/session.ts');

beforeEach(resetSite);

const button = (label: string) => findAll<HTMLButtonElement>('button').find((element) => element.textContent?.trim() === label);

/** An answer the test gives when it wants to. */
const deferred = () => {
  let resolve: (answer: unknown) => void = () => undefined;
  const promise = new Promise<unknown>((done) => (resolve = done));
  return { promise, resolve };
};

const session = (id: string, current: boolean, userAgent: string | null): SessionView => ({
  id,
  current,
  createdAt: Date.UTC(2026, 10, 1),
  seenAt: Date.UTC(2026, 11, 5),
  userAgent,
});

describe('the password', () => {
  const openSecurity = async () => {
    server.get('/api/account/two-factor', { enabled: false, recoveryCodesLeft: 0 } satisfies TwoFactorView).get('/api/account/sessions', []);
    await openSite('/account/security', { account: ALICE });
  };

  it('refuses two different new passwords without asking the server', async () => {
    await openSecurity();
    await type(find<HTMLInputElement>('#acc-current'), 'old password');
    await type(find<HTMLInputElement>('#acc-next'), 'new password 1');
    await type(find<HTMLInputElement>('#acc-confirm'), 'new password 2');
    await submit(find('#acc-current').closest('form')!);
    expect(find('#acc-current').closest('form')!.textContent).toContain('The new passwords do not match.');
    expect(server.callsTo('/api/account/password')).toEqual([]);
  });

  it('changes it, clears the fields and says other devices must sign in again', async () => {
    server.post('/api/account/password', { ok: true });
    await openSecurity();
    await type(find<HTMLInputElement>('#acc-current'), 'old password');
    await type(find<HTMLInputElement>('#acc-next'), 'new password 1');
    await type(find<HTMLInputElement>('#acc-confirm'), 'new password 1');
    await submit(find('#acc-current').closest('form')!);
    expect(server.callsTo('/api/account/password', 'POST')[0]?.body).toEqual({ current: 'old password', next: 'new password 1' });
    expect(find<HTMLInputElement>('#acc-current').value).toBe('');
    expect(find('#acc-current').closest('form')!.textContent).toContain('Password changed. Other devices must sign in again.');
  });

  it('shows the devices left once the others were signed out', async () => {
    let list = [session('here', true, null), session('phone', false, null)];
    server.post('/api/account/password', () => {
      list = [session('new', true, null)];
      return { ok: true };
    });
    await openSecurity();
    server.get('/api/account/sessions', () => list);
    await openSite('/account', { account: ALICE });
    await openSite('/account/security', { account: ALICE });
    expect(findAll('.ligungi-sessions li')).toHaveLength(2);
    await type(find<HTMLInputElement>('#acc-current'), 'old password');
    await type(find<HTMLInputElement>('#acc-next'), 'new password 1');
    await type(find<HTMLInputElement>('#acc-confirm'), 'new password 1');
    await submit(find('#acc-current').closest('form')!);
    expect(findAll('.ligungi-sessions li')).toHaveLength(1);
    expect(find('#acc-current').closest('form')!.textContent).toContain('Password changed.');
  });

  it('shows the server refusing a wrong current password', async () => {
    server.post('/api/account/password', failure(403, 'wrongPassword'));
    await openSecurity();
    await type(find<HTMLInputElement>('#acc-current'), 'wrong');
    await type(find<HTMLInputElement>('#acc-next'), 'new password 1');
    await type(find<HTMLInputElement>('#acc-confirm'), 'new password 1');
    await submit(find('#acc-current').closest('form')!);
    expect(find('#acc-current').closest('form')!.textContent).toContain('Current password is incorrect.');
  });
});

describe('the devices signed in', () => {
  it('lists them, signs one out and then all the others', async () => {
    let list = [
      session('here', true, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'),
      session('phone', false, 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36'),
      session('old', false, null),
    ];
    server
      .get('/api/account/two-factor', { enabled: false, recoveryCodesLeft: 0 } satisfies TwoFactorView)
      .get('/api/account/sessions', () => list)
      .delete('/api/account/sessions/:id', (_, { id }) => {
        list = list.filter((entry) => entry.id !== id);
        return { ok: true };
      })
      .delete('/api/account/sessions', () => {
        list = list.filter((entry) => entry.current);
        return { ok: true };
      });
    await openSite('/account/security', { account: ALICE });

    const rows = () => findAll('.ligungi-sessions li');
    expect(rows()).toHaveLength(3);
    expect(rows()[0]!.textContent).toContain('This device');
    expect(rows()[2]!.textContent).toContain('Unknown browser');
    expect(rows()[0]!.querySelector('button')).toBeNull();

    await click(rows()[1]!.querySelector('button'));
    expect(server.callsTo('/api/account/sessions/phone', 'DELETE')).toHaveLength(1);
    expect(rows()).toHaveLength(2);
    // With one other device left, "sign out all others" would be the same as its own button.
    expect(button('Sign out all others')).toBeUndefined();

    list.push(session('tablet', false, null));
    await openSite('/account', { account: ALICE });
    await openSite('/account/security', { account: ALICE });
    await click(button('Sign out all others'));
    expect(server.callsTo('/api/account/sessions', 'DELETE')).toHaveLength(1);
    expect(rows()).toHaveLength(1);
  });
});

it('loads the devices again when one to sign out is already gone', async () => {
  let list = [session('here', true, null), session('phone', false, null)];
  server
    .get('/api/account/two-factor', { enabled: false, recoveryCodesLeft: 0 } satisfies TwoFactorView)
    .get('/api/account/sessions', () => list)
    .delete('/api/account/sessions/:id', () => {
      list = list.filter((entry) => entry.current);
      return failure(404, 'sessionNotFound');
    });
  await openSite('/account/security', { account: ALICE });
  await click(find('.ligungi-sessions li button'));
  expect(findAll('.ligungi-sessions li')).toHaveLength(1);
  expect(document.querySelector('.ligungi-sessions + .error')).not.toBeNull();
});

describe('two-step verification', () => {
  it('is turned on with the password, the code from the app and the recovery codes shown once', async () => {
    let enabled = false;
    server
      .get('/api/account/two-factor', (): TwoFactorView => ({ enabled, recoveryCodesLeft: enabled ? 10 : 0 }))
      .get('/api/account/sessions', [])
      .post('/api/account/two-factor/setup', {
        secret: 'ABCDEFGHIJKLMNOP',
        uri: 'otpauth://totp/ligungi:alice?secret=ABCDEFGHIJKLMNOP&issuer=ligungi',
      } satisfies TwoFactorSetup)
      .post('/api/account/two-factor/enable', () => {
        enabled = true;
        return { recoveryCodes: ['aaaa-bbbb', 'cccc-dddd'], revoked: 2 };
      });
    await openSite('/account/security', { account: ALICE });

    await click(button('Turn on'));
    await type(find<HTMLInputElement>('#tf-password'), 'my password');
    await submit(find('#tf-password').closest('form')!);
    expect(server.callsTo('/api/account/two-factor/setup', 'POST')[0]?.body).toEqual({ password: 'my password' });
    expect(find('.ligungi-two-factor__key code').textContent).toBe('ABCD EFGH IJKL MNOP');

    await type(find<HTMLInputElement>('#tf-code'), '123456');
    await submit(find('#tf-code').closest('form')!);
    expect(server.callsTo('/api/account/two-factor/enable', 'POST')[0]?.body).toEqual({ code: '123456', signOutOthers: true });
    expect(findAll('.ligungi-recovery__codes code').map((code) => code.textContent)).toEqual(['aaaa-bbbb', 'cccc-dddd']);
    expect(find('.ligungi-recovery').textContent).toContain('Verification on. 2 other devices were signed out.');
    // The list of devices is loaded again, now without the ones signed out.
    expect(server.callsTo('/api/account/sessions', 'GET').length).toBeGreaterThan(1);

    await click(button('I saved the codes'));
    expect(find('.ligungi-two-factor__status').textContent).toBe('On. 10 recovery codes left.');
  });

  it('drops a setup left midway, so its secret is not kept', async () => {
    server
      .get('/api/account/two-factor', { enabled: false, recoveryCodesLeft: 0 } satisfies TwoFactorView)
      .get('/api/account/sessions', [])
      .post('/api/account/two-factor/setup', { secret: 'ABCDEFGHIJKLMNOP', uri: 'otpauth://totp/x' } satisfies TwoFactorSetup)
      .delete('/api/account/two-factor/setup', { ok: true });
    await openSite('/account/security', { account: ALICE });
    await click(button('Turn on'));
    await type(find<HTMLInputElement>('#tf-password'), 'my password');
    await submit(find('#tf-password').closest('form')!);
    await click(find('.ligungi-two-factor__cancel'));
    expect(server.callsTo('/api/account/two-factor/setup', 'DELETE')).toHaveLength(1);
    expect(button('Turn on')).toBeDefined();
  });

  /** The setup up to the code of the app, whose answer waits for the test. */
  const confirmLate = async () => {
    const answer = deferred();
    server
      .get('/api/account/two-factor', { enabled: false, recoveryCodesLeft: 0 } satisfies TwoFactorView)
      .get('/api/account/sessions', [])
      .post('/api/account/two-factor/setup', { secret: 'ABCDEFGHIJKLMNOP', uri: 'otpauth://totp/x' } satisfies TwoFactorSetup)
      .post('/api/account/two-factor/enable', () => answer.promise)
      .delete('/api/account/two-factor/setup', { ok: true });
    await openSite('/account/security', { account: ALICE });
    await click(button('Turn on'));
    await type(find<HTMLInputElement>('#tf-password'), 'my password');
    await submit(find('#tf-password').closest('form')!);
    await type(find<HTMLInputElement>('#tf-code'), '123456');
    await submit(find('#tf-code').closest('form')!);
    return answer;
  };
  const drops = () => server.callsTo('/api/account/two-factor/setup', 'DELETE').length;

  it('cannot be canceled while the code is being confirmed', async () => {
    const answer = await confirmLate();
    expect(find<HTMLButtonElement>('.ligungi-two-factor__cancel').disabled).toBe(true);
    answer.resolve({ recoveryCodes: ['aaaa-bbbb'], revoked: 0 });
    await settle();
    expect(find('.ligungi-recovery__codes').textContent).toBe('aaaa-bbbb');
    expect(drops()).toBe(0);
  });

  it('left while the code is being confirmed, drops the setup only if the server refuses the code', async () => {
    const accepted = await confirmLate();
    await openSite('/account/data', { account: ALICE });
    accepted.resolve({ recoveryCodes: ['aaaa-bbbb'], revoked: 0 });
    await settle();
    expect(drops()).toBe(0);

    const refused = await confirmLate();
    await openSite('/account/data', { account: ALICE });
    expect(drops()).toBe(0);
    refused.resolve(failure(400, 'wrongTwoFactorCode'));
    await settle();
    expect(drops()).toBe(1);
  });

  it('makes new recovery codes and turns off with the password and a code', async () => {
    let enabled = true;
    server
      .get('/api/account/two-factor', (): TwoFactorView => ({ enabled, recoveryCodesLeft: 3 }))
      .get('/api/account/sessions', [])
      .post('/api/account/two-factor/recovery', { recoveryCodes: ['eeee-ffff'] })
      .post('/api/account/two-factor/disable', () => {
        enabled = false;
        return { ok: true };
      });
    await openSite('/account/security', { account: ALICE });
    expect(find('.ligungi-two-factor__status').textContent).toBe('On. 3 recovery codes left.');

    await click(button('Make new codes'));
    await type(find<HTMLInputElement>('#tf-code'), '654321');
    await submit(find('#tf-code').closest('form')!);
    expect(server.callsTo('/api/account/two-factor/recovery', 'POST')[0]?.body).toEqual({ code: '654321' });
    expect(findAll('.ligungi-recovery__codes code').map((code) => code.textContent)).toEqual(['eeee-ffff']);
    await click(button('I saved the codes'));

    await click(button('Turn off'));
    await type(find<HTMLInputElement>('#tf-password'), 'my password');
    await type(find<HTMLInputElement>('#tf-code'), 'eeee-ffff');
    await submit(find('#tf-code').closest('form')!);
    expect(server.callsTo('/api/account/two-factor/disable', 'POST')[0]?.body).toEqual({ password: 'my password', code: 'eeee-ffff' });
    expect(button('Turn on')).toBeDefined();
  });

  it('keeps the form and shows a wrong code', async () => {
    server
      .get('/api/account/two-factor', { enabled: true, recoveryCodesLeft: 3 } satisfies TwoFactorView)
      .get('/api/account/sessions', [])
      .post('/api/account/two-factor/recovery', failure(400, 'wrongTwoFactorCode'));
    await openSite('/account/security', { account: ALICE });
    await click(button('Make new codes'));
    await type(find<HTMLInputElement>('#tf-code'), '000000');
    await submit(find('#tf-code').closest('form')!);
    expect(find('#tf-code').closest('form')!.textContent).toContain('Wrong or already used code.');
  });
});

describe('privacy', () => {
  it('saves who may challenge and follow, and goes back when the server refuses', async () => {
    let fail = false;
    server
      .get('/api/account/settings', { challengePolicy: 'everyone', followPolicy: 'everyone', chat: true, puzzleRanking: false })
      .get('/api/account/blocks', [])
      .post('/api/account/settings', (call) =>
        fail
          ? failure(500, 'internal', 'Server error')
          : { challengePolicy: 'everyone', followPolicy: 'everyone', chat: true, puzzleRanking: false, ...(call.body as object) },
      );
    await openSite('/account/privacy', { account: ALICE });
    const option = (name: string, label: string) =>
      findAll<HTMLInputElement>(`input[name="${name}"]`).find((radio) => radio.closest('label')?.textContent?.includes(label));

    await click(option('acc-challenges', 'Nobody'));
    expect(server.callsTo('/api/account/settings', 'POST')[0]?.body).toEqual({ challengePolicy: 'nobody' });
    expect(find('main [role="status"]').textContent).toBe('Preference saved.');
    expect(option('acc-challenges', 'Nobody')?.checked).toBe(true);

    await click(find('#acc-chat'));
    expect(server.callsTo('/api/account/settings', 'POST')[1]?.body).toEqual({ chat: false });
    expect(find<HTMLInputElement>('#acc-chat').checked).toBe(false);

    fail = true;
    await click(option('acc-followers', 'Nobody'));
    expect(option('acc-followers', 'Any player')?.checked).toBe(true);
  });

  it('saves changes made in a row one at a time, and ends showing what the server has', async () => {
    let stored: AccountSettings = { challengePolicy: 'everyone', followPolicy: 'everyone', chat: true, puzzleRanking: true };
    const first = deferred();
    server
      .get('/api/account/settings', () => stored)
      .get('/api/account/blocks', [])
      .post('/api/account/settings', async (call) => {
        if ('chat' in (call.body as object)) return first.promise;
        return (stored = { ...stored, ...(call.body as object) });
      });
    await openSite('/account/privacy', { account: ALICE });
    await click(find('#acc-chat'));
    await click(find('#acc-puzzle-ranking'));
    expect(server.callsTo('/api/account/settings', 'POST')).toHaveLength(1);
    expect(find<HTMLInputElement>('#acc-puzzle-ranking').checked).toBe(false);

    first.resolve(failure(500, 'internal', 'Server error'));
    await settle();
    expect(server.callsTo('/api/account/settings', 'POST').map((call) => call.body)).toEqual([{ chat: false }, { puzzleRanking: false }]);
    expect(find<HTMLInputElement>('#acc-chat').checked).toBe(true);
    expect(find<HTMLInputElement>('#acc-puzzle-ranking').checked).toBe(false);
    // The change that failed is still told, though the one after it was saved.
    expect(find('main form [role="status"]').className).toBe('error');
  });

  it('lists the blocked players and unblocks one', async () => {
    server
      .get('/api/account/settings', { challengePolicy: 'everyone', followPolicy: 'everyone', chat: true, puzzleRanking: false })
      .get('/api/account/blocks', ['carol'])
      .delete('/api/users/:name/block', { ok: true });
    await openSite('/account/privacy', { account: ALICE });
    expect(find('.ligungi-blocked').textContent).toContain('carol');
    await click(find('.ligungi-blocked button'));
    expect(server.callsTo('/api/users/carol/block', 'DELETE')).toHaveLength(1);
    expect(document.querySelector('.ligungi-blocked')).toBeNull();
    expect(find('main').textContent).toContain('You have not blocked anyone.');
  });
});

/** Picks `value` in the select `selector`, as a person would. */
const choose = async (selector: string, value: string) => {
  const select = find<HTMLSelectElement>(selector);
  await act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};

describe('the profile', () => {
  const openProfile = async (details: ProfileDetails = { bio: '', country: null, links: {} }) => {
    server
      .get('/api/account/profile', details)
      .get('/api/account/look', LOOK)
      .get('/api/account/discord', { enabled: false, matchmaking: false, link: null } satisfies DiscordLinkView)
      .post('/api/account/profile', (call) => call.body);
    await openSite('/account', { account: ALICE });
    return find('form.ligungi-profile-editor');
  };
  const LOOK: AccountLook = { emblem: null, title: null, achievements: [], champion: false, holidays: false };
  const tab = (name: string) => click(find(`#profile-tab-${name}`));

  it('saves the bio, the country and the links, and refuses a link the site cannot have', async () => {
    const form = await openProfile();
    await tab('links');
    // Only the sites in use are listed; another one comes from the list.
    expect(document.querySelector('#acc-link-github')).toBeNull();
    await choose('#acc-link-add', 'github');
    expect(document.activeElement?.id).toBe('acc-link-github');
    expect(find<HTMLButtonElement>('.ligungi-save-bar button[type="submit"]').disabled).toBe(true);

    await type(find<HTMLInputElement>('#acc-link-github'), 'not a valid name!');
    expect(form.textContent).toContain('That name is not valid on this site.');
    expect(find('.ligungi-save-bar').textContent).toContain('Unsaved changes.');
    await submit(form);
    expect(server.callsTo('/api/account/profile', 'POST')).toEqual([]);

    await type(find<HTMLInputElement>('#acc-link-github'), 'alice-dev');
    await tab('about');
    await type(find<HTMLTextAreaElement>('#acc-bio'), 'Gungi player from Recife.');
    await choose('#acc-country', 'br');
    expect(find('.ligungi-profile-card').textContent).toContain('Gungi player from Recife.');
    expect(find('.ligungi-profile-card__progress').textContent).toContain('Your profile: 3 of 5');
    await submit(form);
    const sent = server.callsTo('/api/account/profile', 'POST')[0]?.body as { bio: string; country: string; links: Record<string, string> };
    expect(sent.bio).toBe('Gungi player from Recife.');
    expect(sent.country).toBe('br');
    expect(sent.links.github).toBe('alice-dev');
    // Only what changed is sent.
    expect(server.callsTo('/api/account/look', 'POST')).toEqual([]);
    expect(find('.ligungi-save-bar').textContent).toContain('Profile saved.');
    expect(find('.ligungi-save-bar').classList.contains('is-dirty')).toBe(false);
  });

  it('takes the player to the field that cannot be saved, in whatever tab it is', async () => {
    const form = await openProfile({ bio: '', country: null, links: { github: 'alice-dev' } });
    await tab('links');
    await type(find<HTMLInputElement>('#acc-link-github'), 'not a valid name!');
    await tab('emblem');
    await submit(form);
    expect(document.activeElement?.id).toBe('acc-link-github');
    expect(form.textContent).toContain('That name is not valid on this site.');

    await tab('about');
    await type(find<HTMLTextAreaElement>('#acc-bio'), 'x'.repeat(PROFILE_BIO_MAX + 1));
    await tab('title');
    await submit(form);
    expect(document.activeElement?.id).toBe('acc-bio');
    find('#acc-bio').blur();
    await submit(form);
    expect(document.activeElement?.id).toBe('acc-bio');
    expect(server.callsTo('/api/account/profile', 'POST')).toEqual([]);
  });

  it('does not open for editing until the saved emblem and title are known', async () => {
    server
      .get('/api/account/profile', { bio: '', country: null, links: {} } satisfies ProfileDetails)
      .get('/api/account/look', failure(500, 'internal', 'Server error'))
      .get('/api/account/discord', { enabled: false, matchmaking: false, link: null } satisfies DiscordLinkView);
    await openSite('/account', { account: ALICE });
    expect(document.querySelector('form.ligungi-profile-editor')).toBeNull();
    server.get('/api/account/look', LOOK);
    await click(find('.ligungi-load-error button'));
    expect(document.querySelector('.ligungi-load-error')).toBeNull();
    expect(document.querySelector('form.ligungi-profile-editor')).not.toBeNull();
  });

  it('removes a link, and discards the changes not saved', async () => {
    const form = await openProfile({ bio: 'Hi.', country: null, links: { github: 'alice-dev', youtube: 'alice' } });
    await tab('links');
    expect(find<HTMLInputElement>('#acc-link-github').value).toBe('alice-dev');

    await click(find('button[aria-label="Remove GitHub"]'));
    expect(document.querySelector('#acc-link-github')).toBeNull();
    expect(document.activeElement?.id).toBe('acc-link-add');
    await tab('about');
    await type(find<HTMLTextAreaElement>('#acc-bio'), 'Changed.');
    await click(button('Discard'));
    expect(find<HTMLTextAreaElement>('#acc-bio').value).toBe('Hi.');
    await tab('links');
    expect(find<HTMLInputElement>('#acc-link-github').value).toBe('alice-dev');

    await click(find('button[aria-label="Remove GitHub"]'));
    await submit(form);
    const sent = server.callsTo('/api/account/profile', 'POST')[0]?.body as { links: Record<string, string> };
    expect(sent.links.github).toBe('');
    expect(sent.links.youtube).toBe('alice');
  });

  it('asks on the card for what is still empty, and takes there', async () => {
    await openProfile();
    const adds = findAll<HTMLButtonElement>('.ligungi-profile-card__add').map((one) => one.textContent);
    expect(adds).toEqual(['+ Choose your country', '+ Write a bio', '+ Add your links']);
    expect(find('#profile-tab-about').textContent).toContain('(to fill in)');
    await click(findAll<HTMLButtonElement>('.ligungi-profile-card__add')[2]);
    expect(find('#profile-tab-links').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement?.id).toBe('acc-link-add');
  });
});

describe('Discord', () => {
  it('checks a paused link again, and unlinks it', async () => {
    let paused = true;
    const view = (): DiscordLinkView => ({
      enabled: true,
      matchmaking: false,
      link: { discordName: 'alice#1', tier: null, paused, relink: false, linkedAt: Date.UTC(2026, 10, 1) },
    });
    server
      .get('/api/account/profile', { bio: '', country: null, links: {} } satisfies ProfileDetails)
      .get('/api/account/discord', view)
      .post('/api/account/discord/check', () => {
        paused = false;
        return view();
      })
      .delete('/api/account/discord', { enabled: true, matchmaking: false, link: null } satisfies DiscordLinkView);
    await openSite('/account', { account: ALICE });
    const card = () => find('.ligungi-discord-link');
    expect(card().textContent).toContain('Linked to alice#1 on Discord.');
    expect(card().textContent).toContain('You are not on the ligungi Discord server');

    await click(button('Check again'));
    expect(card().textContent).toContain('Welcome back: your rank is up to date.');
    await click(button('Unlink'));
    expect(server.callsTo('/api/account/discord', 'DELETE')).toHaveLength(1);
    expect(card().textContent).toContain('Your Discord account is unlinked and the rank was removed.');
    expect(find<HTMLAnchorElement>('.ligungi-discord-link a.button').getAttribute('href')).toBe('/api/discord/link');
  });

  it('offers to link again once Discord stopped signing the player in', async () => {
    server.get('/api/account/profile', { bio: '', country: null, links: {} } satisfies ProfileDetails).get('/api/account/discord', {
      enabled: true,
      matchmaking: false,
      link: { discordName: 'alice#1', tier: null, paused: false, relink: true, linkedAt: Date.UTC(2026, 10, 1) },
    } satisfies DiscordLinkView);
    await openSite('/account', { account: ALICE });
    expect(find('.ligungi-discord-link__paused').textContent).toContain('Inside Discord you play as a guest');
    expect(find<HTMLAnchorElement>('.ligungi-discord-link__paused a').getAttribute('href')).toBe('/api/discord/link');
  });

  it('shows the result of linking once, when Discord sends the player back', async () => {
    server
      .get('/api/account/profile', { bio: '', country: null, links: {} } satisfies ProfileDetails)
      .get('/api/account/discord', { enabled: true, matchmaking: false, link: null } satisfies DiscordLinkView);
    await openSite('/account?discord=taken', { account: ALICE });
    expect(find('.ligungi-discord-link').textContent).toContain('That Discord account is already linked to another ligungi account.');
    expect(window.location.search).toBe('');
  });
});

describe('the data and the account', () => {
  it('offers the data download, and deletes the account only with the password and the confirmation', async () => {
    server.post('/api/account/delete', { ok: true });
    await openSite('/account/data', { account: ALICE });
    expect(find('.ligungi-account__download').textContent).toBe('Download my data');

    const remove = find<HTMLButtonElement>('form.ligungi-danger button[type="submit"]');
    expect(remove.disabled).toBe(true);
    await type(find<HTMLInputElement>('#acc-delete-password'), 'my password');
    expect(remove.disabled).toBe(true);
    await click(find('#acc-delete-sure'));
    expect(remove.disabled).toBe(false);
    await submit(find('form.ligungi-danger'));
    expect(server.callsTo('/api/account/delete', 'POST')[0]?.body).toEqual({ password: 'my password' });
    expect(window.location.pathname).toBe('/');
  });

  it('leaves nothing of the account on the page or in the browser, even when the server no longer answers', async () => {
    localStorage.setItem(`ligungi.seenParts.${ALICE.name}`, '[]');
    server.post('/api/account/delete', { ok: true });
    await openSite('/account/data', { account: ALICE });
    server.get('/api/me', unreachable);
    await type(find<HTMLInputElement>('#acc-delete-password'), 'my password');
    await click(find('#acc-delete-sure'));
    await submit(find('form.ligungi-danger'));
    expect(signedIn.get().user).toBeNull();
    expect(accountEmail.get()).toBeNull();
    expect(localStorage.getItem(`ligungi.seenParts.${ALICE.name}`)).toBeNull();
  });

  it('keeps the account when the password is wrong', async () => {
    server.post('/api/account/delete', failure(403, 'wrongPassword'));
    await openSite('/account/data', { account: ALICE });
    await type(find<HTMLInputElement>('#acc-delete-password'), 'wrong');
    await click(find('#acc-delete-sure'));
    await submit(find('form.ligungi-danger'));
    expect(find('form.ligungi-danger').textContent).toContain('Current password is incorrect.');
    expect(window.location.pathname).toBe('/account/data');
  });
});
