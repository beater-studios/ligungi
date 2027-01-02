// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, type ComponentChildren } from 'preact';
import { Ext, LINKS, Mail, REPO, STUDIO } from './shared.tsx';

/**
 * The Markdown of the long pages: `## ` and `### ` headings, paragraphs, `> ` notes (a paragraph set apart, such as who
 * a section is for), `- ` and `1. ` lists (one item per line), tables (`| a | b |` lines, the second one `|---|---|`, with the
 * first row and the first column as headers), `**bold**`, links and five placeholders, `{email}` (the
 * contact address), `{sources}` (a block with the rule sources), `{assets}` (the press kit's images), `{costs}` (the table of costs) and `{platforms}` (the cards of the other platforms). A link goes to
 * a page of the site (`[how to play](/learn)`, with one parameter at most, `/puzzles?theme=defense`) or names an external address of `LINKS` (`[lila](lila)`), so the
 * addresses stay in code and a translation cannot add links of its own.
 */

/** External addresses a page can link to by name. */
export const LINK_TARGETS: Readonly<Record<string, string>> = { ...LINKS, studio: STUDIO, repo: REPO };

const INTERNAL = /^\/(?!\/)[a-z0-9/-]*(\?[a-z]+=[a-z0-9-]+)?$/;
const isExternal = (target: string): boolean => Object.hasOwn(LINK_TARGETS, target);
const PLACEHOLDERS = ['email', 'sources', 'assets', 'costs', 'platforms'] as const;
const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|\{email\}/g;

type Block =
  | { readonly kind: 'h2'; readonly text: string }
  | { readonly kind: 'h3'; readonly text: string }
  | { readonly kind: 'p'; readonly text: string }
  | { readonly kind: 'note'; readonly text: string }
  | { readonly kind: 'ul'; readonly items: readonly string[] }
  | { readonly kind: 'ol'; readonly items: readonly string[] }
  | { readonly kind: 'table'; readonly head: readonly string[]; readonly rows: ReadonlyArray<readonly string[]> }
  | { readonly kind: 'sources' }
  | { readonly kind: 'assets' }
  | { readonly kind: 'costs' }
  | { readonly kind: 'platforms' };

const TABLE_RULE = /^\|(\s*:?-+:?\s*\|)+$/;
const cells = (line: string): string[] =>
  line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());

const parse = (source: string): Block[] =>
  source
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk): Block => {
      const lines = chunk.split('\n').map((line) => line.trim());
      if (chunk === '{sources}') return { kind: 'sources' };
      if (chunk === '{assets}') return { kind: 'assets' };
      if (chunk === '{costs}') return { kind: 'costs' };
      if (chunk === '{platforms}') return { kind: 'platforms' };
      if (lines.length === 1 && chunk.startsWith('## ')) return { kind: 'h2', text: chunk.slice(3) };
      if (lines.length === 1 && chunk.startsWith('### ')) return { kind: 'h3', text: chunk.slice(4) };
      if (lines.every((line) => line.startsWith('> '))) return { kind: 'note', text: lines.map((line) => line.slice(2)).join(' ') };
      if (lines.every((line) => line.startsWith('- '))) return { kind: 'ul', items: lines.map((line) => line.slice(2)) };
      if (lines.every((line) => /^\d+\. /.test(line))) return { kind: 'ol', items: lines.map((line) => line.replace(/^\d+\. /, '')) };
      if (TABLE_RULE.test(lines[1] ?? '') && lines.every((line) => line.length > 1 && line.startsWith('|') && line.endsWith('|')))
        return { kind: 'table', head: cells(lines[0]!), rows: lines.slice(2).map(cells) };
      return { kind: 'p', text: lines.join(' ') };
    });

const inline = (text: string): ComponentChildren[] => {
  const out: ComponentChildren[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    out.push(text.slice(last, match.index));
    const [whole, bold, label, target] = match;
    if (bold !== undefined) out.push(<b>{inline(bold)}</b>);
    else if (label !== undefined && target !== undefined) {
      if (INTERNAL.test(target)) out.push(<a href={target}>{inline(label)}</a>);
      else if (isExternal(target)) out.push(<Ext href={LINK_TARGETS[target]!}>{inline(label)}</Ext>);
      else out.push(label);
    } else if (whole === '{email}') out.push(<Mail />);
    last = match.index + whole.length;
  }
  out.push(text.slice(last));
  return out.filter((part) => part !== '');
};

/** What is wrong with a page's Markdown for the site: links to unknown targets, unknown placeholders, open bold. */
export const markdownProblems = (source: string): string[] => {
  const problems: string[] = [];
  for (const [, , target] of source.matchAll(/\[([^\]]+)\]\(([^)]*)\)/g)) {
    if (!target || !(INTERNAL.test(target) || isExternal(target))) problems.push(`unknown link target ${target ?? ''}`);
  }
  for (const [, name] of source.matchAll(/\{([^}]*)\}/g))
    if (!(PLACEHOLDERS as readonly string[]).includes(name ?? '')) problems.push(`unknown placeholder {${name}}`);
  for (const line of source.split('\n')) if ((line.match(/\*\*/g) ?? []).length % 2) problems.push(`open bold in "${line.slice(0, 40)}"`);
  return problems;
};

export const placeholdersOf = (source: string): string[] => [...new Set([...source.matchAll(/\{(\w+)\}/g)].map(([, name]) => name!))].sort();

interface MarkdownProps {
  readonly source: string;
  /** Rendered where the page has `{sources}`. */
  readonly sources?: ComponentChildren;
  /** Rendered where the page has `{assets}`. */
  readonly assets?: ComponentChildren;
  /** Rendered where the page has `{costs}`. */
  readonly costs?: ComponentChildren;
  /** Rendered where the page has `{platforms}`. */
  readonly platforms?: ComponentChildren;
  readonly listClass?: string;
}

export const Markdown = ({ source, sources, assets, costs, platforms, listClass }: MarkdownProps) => (
  <>
    {parse(source).map((block, index) => {
      if (block.kind === 'h2') return <h2 key={index}>{inline(block.text)}</h2>;
      if (block.kind === 'h3') return <h3 key={index}>{inline(block.text)}</h3>;
      if (block.kind === 'p') return <p key={index}>{inline(block.text)}</p>;
      if (block.kind === 'note')
        return (
          <p key={index} class="ligungi-note">
            {inline(block.text)}
          </p>
        );
      if (block.kind === 'sources') return <Fragment key={index}>{sources}</Fragment>;
      if (block.kind === 'assets') return <Fragment key={index}>{assets}</Fragment>;
      if (block.kind === 'costs') return <Fragment key={index}>{costs}</Fragment>;
      if (block.kind === 'platforms') return <Fragment key={index}>{platforms}</Fragment>;
      if (block.kind === 'table')
        return (
          // Wider than a phone, it scrolls sideways on its own, which the keyboard must reach too.
          <div key={index} class="ligungi-table" role="region" aria-label={block.head.filter(Boolean).join(', ')} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, i) =>
                    cell ? (
                      <th key={i} scope="col">
                        {inline(cell)}
                      </th>
                    ) : (
                      <td key={i} />
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {block.rows.map(([first = '', ...rest], i) => (
                  <tr key={i}>
                    <th scope="row">{inline(first)}</th>
                    {rest.map((cell, j) => (
                      <td key={j}>{inline(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      const items = block.items.map((item, i) => <li key={i}>{inline(item)}</li>);
      return block.kind === 'ul' ? (
        <ul key={index} class={listClass}>
          {items}
        </ul>
      ) : (
        <ol key={index}>{items}</ol>
      );
    })}
  </>
);

/** The FAQ: each `## ` heading is a question, and the Markdown up to the next one is its answer. */
export const faqItems = (source: string): Array<{ readonly q: string; readonly a: string }> =>
  source
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [q = '', ...rest] = part.split('\n');
      return { q: q.trim(), a: rest.join('\n').trim() };
    })
    .filter((item) => item.q && item.a);
