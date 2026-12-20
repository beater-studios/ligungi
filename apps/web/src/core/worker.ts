// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Answers the messages of the page that started this dedicated worker (`new Worker(new URL(...))`). Only that page can
 * post to it, and its messages carry no origin (`event.origin` is empty), so there is no sender from another site to
 * check. Every worker goes through here so that CodeQL's js/missing-origin-check, a false positive for dedicated
 * workers, points at this one line, dismissed once, instead of at each worker whenever it changes.
 */
export const onPageMessage = <T>(handle: (data: T) => void): void => {
  self.onmessage = (event: MessageEvent<T>) => handle(event.data);
};
