// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { useScrollLock } from '../core/scrollLock.ts';
import { useT } from '../i18n/index.ts';

export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog. The focus moves into it when it opens, Tab and Shift+Tab stay inside it, and when it closes the focus
 * goes back where it was, so a keyboard never lands on the page hidden behind it (WCAG 2.4.3, 2.4.11).
 */
export const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) => {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  /** A text selected by dragging out of the dialog ends in a click on the backdrop, which must not close it. */
  const pressedOutside = useRef(false);
  useScrollLock();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.focus();
    const onTab = (event: KeyboardEvent) => {
      const dialog = box.current;
      if (event.key !== 'Tab' || !dialog) return;
      const stops = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = stops[0];
      const last = stops.at(-1);
      if (!first || !last) return;
      const inside = dialog.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onTab);
    return () => {
      document.removeEventListener('keydown', onTab);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <div
      class="ligungi-modal"
      onPointerDown={(event) => (pressedOutside.current = event.target === event.currentTarget)}
      onClick={(event) => pressedOutside.current && event.target === event.currentTarget && onClose()}
    >
      <div class="ligungi-modal__box box" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <div class="close-button-anchor">
          <button type="button" class="close-button" aria-label={t.common.close} data-icon={''} onClick={onClose} />
        </div>
        <div class="dialog-content">
          <h2>{title}</h2>
          {children}
        </div>
      </div>
    </div>
  );
};
