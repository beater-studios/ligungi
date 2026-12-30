// @vitest-environment jsdom
// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from '../../src/components/Modal.tsx';

const tab = (shiftKey = false) =>
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }));
  });

describe('a modal dialog', () => {
  it('takes the focus, keeps Tab inside and gives the focus back when it closes', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const root = document.createElement('div');
    document.body.append(root);
    const onClose = vi.fn();
    act(() => {
      render(h(Modal, { title: 'Create a game', onClose, children: [h('input', { id: 'first' }), h('button', { id: 'last' }, 'Go')] }), root);
    });
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(document.activeElement).toBe(dialog);

    // A focus that got outside comes back to the first control.
    opener.focus();
    tab();
    expect(document.activeElement).toBe(document.querySelector('.close-button'));
    document.querySelector<HTMLElement>('#last')!.focus();
    tab();
    expect(document.activeElement).toBe(document.querySelector('.close-button'));
    tab(true);
    expect(document.activeElement).toBe(document.querySelector('#last'));

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => {
      render(null, root);
    });
    expect(document.activeElement).toBe(opener);
  });

  it('closes with a click on what is around it, but not with a selection that ends there', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const onClose = vi.fn();
    act(() => render(h(Modal, { title: 'Import', onClose, children: h('textarea', { id: 'record' }) }), root));
    const around = root.querySelector<HTMLElement>('.ligungi-modal')!;
    const press = (element: Element) => act(() => void element.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    press(root.querySelector('#record')!);
    act(() => around.click());
    expect(onClose).not.toHaveBeenCalled();
    press(around);
    act(() => around.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => render(null, root));
  });

  it('keeps the page behind still until the last of two closes', () => {
    const root = document.createElement('div');
    const over = document.createElement('div');
    const style = document.documentElement.style;
    style.overflow = 'clip';
    const open = (into: Element) => act(() => render(h(Modal, { title: 'One', onClose: () => undefined, children: null }), into));
    open(root);
    open(over);
    expect(style.overflow).toBe('hidden');
    act(() => render(null, root));
    expect(style.overflow).toBe('hidden');
    act(() => render(null, over));
    expect(style.overflow).toBe('clip');
    style.overflow = '';
  });
});
