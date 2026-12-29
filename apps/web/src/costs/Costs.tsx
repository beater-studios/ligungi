// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { LINKS } from '../i18n/content/shared.tsx';
import { useT } from '../i18n/index.ts';

/** When the figures below were last checked, shown at the top of the page: change it with them. */
export const COSTS_UPDATED = '2026-12-23';

/** What each thing costs a year, in reais, the currency it is paid in. The server is the part of it ligungi uses. */
const YEARLY = [
  ['server', 407.94],
  ['domain', 90.08],
  ['free', 0],
] as const;
/** Reais to the dollar, for the rough figure below the table. */
const REAIS_PER_DOLLAR = 5.7;

/** To ten cents, and the total is the sum of these, so the column adds up. */
const monthly = (yearly: number): number => Math.round((yearly / 12) * 10) / 10;
const total = (figures: readonly number[]): number => figures.reduce((sum, figure) => sum + figure, 0);

const YEAR = total(YEARLY.map(([, yearly]) => yearly));
const MONTH = total(YEARLY.map(([, yearly]) => monthly(yearly)));

export const CostsTable = () => {
  const t = useT();
  const reais = (value: number) => `R$\u00a0${value.toLocaleString(t.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <>
      <table class="ligungi-figures ligungi-costs">
        <thead>
          <tr>
            <th scope="col">{t.costs.item}</th>
            <th scope="col">{t.costs.month}</th>
            <th scope="col">{t.costs.year}</th>
          </tr>
        </thead>
        <tbody>
          {YEARLY.map(([item, yearly]) => (
            <tr key={item}>
              <th scope="row">{t.costs.items[item]}</th>
              <td>{reais(monthly(yearly))}</td>
              <td>{reais(yearly)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t.costs.total}</th>
            <td>{reais(MONTH)}</td>
            <td>{reais(YEAR)}</td>
          </tr>
        </tfoot>
      </table>
      <p>{t.costs.dollars(Math.round(MONTH / REAIS_PER_DOLLAR), Math.round(YEAR / REAIS_PER_DOLLAR))}</p>
    </>
  );
};

export const CostsSupport = () => (
  <a class="button" href={LINKS.support} target="_blank" rel="noopener noreferrer">
    {useT().home.support.go}
  </a>
);
