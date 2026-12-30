// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LoadError } from '../../components/LoadError.tsx';
import { icons } from '../../icons.ts';
import { Example, Section } from './parts.tsx';

export const FeedbackSection = () => (
  <Section id="feedback" title="Feedback">
    <Example label="First player mark">
      <span class="ligungi-first">1st</span>
    </Example>
    <Example label="Waiting (.ligungi-waiting, home)">
      <div class="ligungi-waiting">
        <div class="ligungi-waiting__spinner" aria-hidden="true" />
        <h2>Waiting for an opponent</h2>
        <div class="ligungi-waiting__seek">
          <span>Advanced · 10+5 · Casual</span>
          <button type="button" class="button button-empty button-red">
            Cancel game
          </button>
        </div>
        <p class="ligungi-waiting__hint">Your game is in the lobby and starts as soon as someone accepts it.</p>
      </div>
    </Example>
    <Example label="Connection notice (ConnectionToast, fixed at the bottom): stays while offline, a few seconds when back">
      <div class="ligungi-ds__row">
        <div class="ligungi-toast__box ligungi-toast__box--bad">You are offline. This page stays open and reconnects when the internet is back.</div>
        <div class="ligungi-toast__box ligungi-toast__box--good">Back online.</div>
      </div>
    </Example>
    <Example label="Something that did not load (LoadError, with useLoad): never an empty list, nor loading for ever">
      <LoadError error={new Error('ligungi could not be reached.')} onRetry={() => undefined} />
    </Example>
    <Example label="Confirmation (Modal + .ligungi-modal__actions): secondary first, then the action">
      <div>
        <p>It leaves the lobby and nobody else can accept it.</p>
        <p class="ligungi-modal__summary">Advanced · 10+5 · Casual</p>
        <div class="ligungi-modal__actions">
          <button type="button" class="button button-empty">
            Keep waiting
          </button>
          <button type="button" class="button button-red">
            Yes, cancel
          </button>
        </div>
      </div>
    </Example>
    <Example label="Tour step (tour/TourHost.tsx, fixed beside the lit element; static here): an action step asks to click the element and has no Next">
      <section class="ligungi-tour__card ligungi-tour__card--static" aria-label="Tour step example">
        <span class="ligungi-tour__arrow ligungi-tour__arrow--top" style={{ left: '40px' }} aria-hidden="true" />
        <button type="button" class="ligungi-tour__close" aria-label="Close the tour" data-icon={icons.X} />
        <div class="ligungi-tour__progress">
          <span class="ligungi-tour__dots" aria-hidden="true">
            <span class="is-past" />
            <span class="is-past" />
            <span class="is-current" />
            <span />
            <span />
          </span>
          3 of 5
        </div>
        <h2>Open games</h2>
        <p>Games other players created, waiting for an opponent.</p>
        <p class="ligungi-tour__hint">Click Correspondence to continue.</p>
        <div class="ligungi-tour__buttons">
          <button type="button" class="button button-empty">
            Back
          </button>
          <button type="button" class="button button-empty ligungi-tour__skip">
            Skip the tour
          </button>
        </div>
      </section>
    </Example>
  </Section>
);
