// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Component, type ComponentChildren } from 'preact';
import { useT } from '../i18n/index.ts';

const Broken = () => {
  const t = useT();
  return (
    <main class="ligungi-broken page-small box box-pad page">
      <div role="alert">
        <h1 class="box__top">{t.broken.title}</h1>
        <p>{t.broken.text}</p>
      </div>
      <div class="ligungi-actions">
        <button type="button" class="button" onClick={() => window.location.reload()}>
          {t.broken.reload}
        </button>
        <a class="button button-empty" href="/">
          {t.broken.home}
        </a>
      </div>
    </main>
  );
};

interface Props {
  /** The address shown: going to another one tries again. */
  readonly at: string;
  /** Shows nothing instead of the message, for a page put over a video. */
  readonly silent?: boolean;
  readonly children: ComponentChildren;
}

/** A page that fails while it is drawn says so, with a way out, instead of leaving the site blank or dead. */
export class ErrorBoundary extends Component<Props, { readonly failedAt: string | null }> {
  override state: { readonly failedAt: string | null } = { failedAt: null };

  override componentDidCatch(error: unknown): void {
    console.error(error);
    this.setState({ failedAt: this.props.at });
  }

  override componentDidUpdate(): void {
    const { failedAt } = this.state;
    if (failedAt !== null && failedAt !== this.props.at) this.setState({ failedAt: null });
  }

  override render({ at, silent, children }: Props) {
    if (this.state.failedAt !== at) return children;
    return silent ? null : <Broken />;
  }
}
