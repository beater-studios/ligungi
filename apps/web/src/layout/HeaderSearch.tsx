// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UserSearchResult } from '@ligungi/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../core/api.ts';
import { useT } from '../i18n/index.ts';
import { icons } from '../icons.ts';
import { navigate, useLocation } from '../core/router.ts';

const MIN_LENGTH = 2;
const DEBOUNCE_MS = 150;
const LIST_ID = 'header-search-results';
const optionId = (index: number) => `${LIST_ID}-${index}`;

export const HeaderSearch = () => {
  const t = useT();
  const { path } = useLocation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  /** The players found, and for what: the list of the text before stays on the screen while the new one is on its way. */
  const [found, setFound] = useState<{ readonly term: string; readonly list: readonly UserSearchResult[]; readonly error: string | null } | null>(null);
  const results = found?.list ?? null;
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  /** Enter was pressed before the results of the text typed arrived: the first of them opens when they do. */
  const entered = useRef(false);

  useEffect(() => {
    setOpen(false);
    setQuery('');
  }, [path]);

  useEffect(() => {
    document.body.classList.toggle('clinput', open);
    if (!open) {
      entered.current = false;
      if (document.activeElement === input.current) input.current?.blur();
      return;
    }
    const close = (event: MouseEvent) => {
      if (box.current && !event.composedPath().includes(box.current)) setOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);

  useEffect(() => {
    const term = query.trim();
    entered.current = false;
    if (term.length < MIN_LENGTH) {
      setFound(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      api
        .get<UserSearchResult[]>(`/api/users?q=${encodeURIComponent(term)}`)
        .then((list) => {
          if (!alive) return;
          setFound({ term, list, error: null });
          setActive(0);
          if (entered.current && list[0]) go(list[0].user.name);
        })
        .catch((err: Error) => alive && setFound({ term, list: [], error: err.message }));
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);

  const go = (name: string) => navigate(`/@/${name}`);

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setOpen(false);
    if (event.key === 'Enter' && found?.term !== query.trim()) {
      event.preventDefault();
      entered.current = true;
      return;
    }
    if (!results?.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(results[active]!.user.name);
    }
  };

  const listed = open && results !== null && results.length > 0;
  return (
    <div id="clinput" class="ligungi-search" role="search" ref={box}>
      <button
        type="button"
        class="link"
        title={t.search.label}
        aria-label={t.search.label}
        aria-expanded={open}
        data-icon={icons.Search}
        onClick={() => (open ? setOpen(false) : input.current?.focus())}
      />
      <input
        ref={input}
        type="text"
        inputMode="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listed}
        aria-controls={LIST_ID}
        aria-activedescendant={listed ? optionId(active) : undefined}
        spellcheck={false}
        autoComplete="off"
        placeholder={t.search.placeholder}
        aria-label={t.search.label}
        tabIndex={open ? 0 : -1}
        maxLength={20}
        value={query}
        onFocus={() => setOpen(true)}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        onKeyDown={onKey}
      />
      {listed && (
        <ul id={LIST_ID} class="ligungi-search__results" role="listbox" aria-label={t.search.label}>
          {results.map((result, index) => (
            <li key={result.user.id} role="none">
              <a
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                tabIndex={-1}
                class={`user-link ${result.online ? 'online' : 'offline'}${index === active ? ' active' : ''}`}
                href={`/@/${result.user.name}`}
                onMouseEnter={() => setActive(index)}
              >
                <i class="line" />
                {result.user.name}
              </a>
            </li>
          ))}
        </ul>
      )}
      <div role="status">
        {open && results?.length === 0 && <p class="ligungi-search__results ligungi-search__empty">{found?.error ?? t.search.noResults}</p>}
      </div>
    </div>
  );
};
