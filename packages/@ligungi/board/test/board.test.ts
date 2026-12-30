// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROLES, applyMove, initialPosition, legalMoves, moveToString, parseFen, parseMove, toFen, type Move, type Position } from '@ligungi/engine';
import { Gungiground, JAPANESE_PIECE_NAMES, PIECE_ICONS, guidesSvg, type Api, type Shape } from '../src/index.ts';
import { build, sq } from '../../engine/test/helpers.ts';
import { safeInt } from '../src/escape.ts';

let api: Api | undefined;
let root: HTMLElement;

afterEach(() => {
  api?.destroy();
  root?.remove();
  api = undefined;
});

const mount = (position: Position, extra: Parameters<typeof Gungiground>[1] = {}) => {
  root = document.createElement('div');
  document.body.appendChild(root);
  const played: Move[] = [];
  api = Gungiground(root, {
    position,
    moves: legalMoves(position),
    movableColor: 'both',
    onMove: (move) => played.push(move),
    ...extra,
  });
  return played;
};

const press = (target: Element) => {
  for (const type of ['pointerdown', 'pointerup']) {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
  }
};

const squareEl = (name: string) => root.querySelector(`.gg-sq[data-square="${sq(name)}"]`)!;
const click = (name: string) => press(squareEl(name));

describe('Gungiground', () => {
  it('renders 81 squares, rulebook coordinates and both hands', () => {
    mount(initialPosition('intro'));
    expect(root.querySelectorAll('.gg-sq')).toHaveLength(81);
    expect([...root.querySelectorAll('.gg-columns span')].map((n) => n.textContent).join('')).toBe('987654321');
    expect([...root.querySelectorAll('.gg-rows span')].map((n) => n.textContent).join('')).toBe('123456789');
    expect(root.querySelectorAll('.gg-hand-bottom .gg-hand-piece')).toHaveLength(4);
    expect(squareEl('e1').textContent).toBe('帥');
    expect(squareEl('e9').querySelector('.gg-flipped')).not.toBeNull();
  });

  it('stretches the drawings with the board, so they stay on their squares in the 3D view', () => {
    mount(initialPosition('intro'));
    const svg = root.querySelector('.gg-shapes')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 9 9');
    expect(svg.getAttribute('preserveAspectRatio')).toBe('none');
  });

  it('labels the board with the machine notation squares when asked', () => {
    mount(initialPosition('intro'), { coordinateStyle: 'algebraic' });
    const labels = () =>
      [root.querySelectorAll('.gg-columns span'), root.querySelectorAll('.gg-rows span')].map((list) => [...list].map((n) => n.textContent).join(''));
    expect(labels()).toEqual(['abcdefghi', '987654321']);
    api!.set({ orientation: 'black' });
    expect(labels()).toEqual(['ihgfedcba', '123456789']);
  });

  it('gives hands placed outside the board the palette that colors their pieces', () => {
    const top = document.body.appendChild(document.createElement('div'));
    const bottom = document.body.appendChild(document.createElement('div'));
    mount(initialPosition('advanced'), { handElements: { top, bottom } });
    for (const hand of [top, bottom]) {
      expect(hand.classList.contains('gg-palette')).toBe(true);
      expect(hand.querySelector('.gg-hand-piece .gg-piece')).not.toBeNull();
    }
    top.remove();
    bottom.remove();
  });

  it('selects a piece, shows destinations and plays a move', () => {
    const played = mount(build({ e5: 'S' }));
    click('e5');
    expect(squareEl('e5').classList.contains('gg-selected')).toBe(true);
    expect(root.querySelectorAll('.gg-dest')).toHaveLength(4);
    click('e6');
    expect(played.map(moveToString)).toEqual(['e5e6']);
    expect(squareEl('e6').textContent).toBe('侍');
    expect(squareEl('e5').classList.contains('gg-last')).toBe(true);
  });

  describe('a piece being dragged when a new position arrives', () => {
    const point = (type: string) => window.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: 40, clientY: 40 }), { pointerId: undefined }));
    const pick = (target: Element) => {
      target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
      point('pointermove');
      expect(root.querySelector('.gg-ghost')).not.toBeNull();
    };
    /** Lets go over a square: jsdom has no layout, so it is told what is under the pointer. */
    const dropOn = (name: string) => {
      document.elementFromPoint = () => squareEl(name);
      point('pointerup');
    };
    const before = build({ e5: 'S', a5: 'P', i8: 'p' }, { turn: 'black' });
    const waiting = () => mount(before, { movableColor: 'white', premoveMoves: legalMoves({ ...before, turn: 'white' }), onPremove: () => undefined });
    const arrive = (after: Position) => api!.set({ position: after, moves: legalMoves(after), premoveMoves: [] });

    it('stays in the hand and is played, when it can still be', () => {
      const played = waiting();
      pick(squareEl('e5'));
      arrive(applyMove(before, parseMove('i8i7')!));
      expect(root.querySelector('.gg-ghost')).not.toBeNull();
      dropOn('e6');
      expect(played.map(moveToString)).toEqual(['e5e6']);
      expect(root.querySelector('.gg-ghost')).toBeNull();
    });

    it('is let go when it was taken', () => {
      const played = waiting();
      pick(squareEl('e5'));
      arrive(build({ e5: 'g', a5: 'P' }));
      expect(root.querySelector('.gg-ghost')).toBeNull();
      expect(root.querySelector('.gg-dragging')).toBeNull();
      dropOn('e6');
      expect(played).toEqual([]);
    });
  });

  it('ignores scripted presses when only trusted input counts, as a browser extension clicking the board would make', () => {
    let untrusted = 0;
    const played = mount(build({ e5: 'S' }), { trustedInput: true, onUntrusted: () => untrusted++ });
    // Events made with dispatchEvent are untrusted, like those of a script on the page.
    click('e5');
    expect(root.querySelector('.gg-selected')).toBeNull();
    click('e6');
    expect(played).toEqual([]);
    // Each ignored press is told to the page, which counts them for the moderators.
    expect(untrusted).toBe(2);
  });

  it('deselects when the selected piece is clicked again', () => {
    mount(build({ e5: 'S' }));
    click('e5');
    click('e5');
    expect(root.querySelector('.gg-selected')).toBeNull();
  });

  it('ignores pieces of the side that may not move', () => {
    mount(build({ e5: 'S', d7: 'p' }), { movableColor: 'white' });
    click('d7');
    expect(root.querySelector('.gg-selected')).toBeNull();
  });

  it('asks whether to capture or stack and plays the chosen move', () => {
    const played = mount(build({ e5: 'P', e6: 'p' }));
    click('e5');
    expect(squareEl('e6').classList.contains('gg-dest-occupied')).toBe(true);
    click('e6');
    const buttons = [...root.querySelectorAll('.gg-chooser button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['取Capture', '付Stack']);
    press(buttons[1]!);
    expect(played.map(moveToString)).toEqual(['e5e6=']);
    expect(squareEl('e6').querySelector('.gg-height')?.textContent).toBe('2');
  });

  it('plays the choice of the action menu pressed with the keyboard, once', () => {
    let untrusted = 0;
    const position = build({ e5: 'P', e6: 'p' });
    const played = mount(position, { onUntrusted: () => untrusted++ });
    click('e5');
    click('e6');
    const stack = root.querySelectorAll('.gg-chooser button')[1]!;
    // Redrawing leaves the menu, and the focus in it, alone.
    api!.set({ coordinates: false });
    expect(root.querySelectorAll('.gg-chooser button')[1]).toBe(stack);
    // The click that ends a press of the pointer is not a second choice.
    stack.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(played).toEqual([]);
    stack.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(played.map(moveToString)).toEqual(['e5e6=']);

    // A script pressing it is refused like any other scripted press.
    api!.set({ position, moves: legalMoves(position) });
    click('e5');
    click('e6');
    api!.set({ trustedInput: true });
    root.querySelector<HTMLButtonElement>('.gg-chooser button')!.click();
    expect(untrusted).toBe(1);
    expect(played).toHaveLength(1);
  });

  it('keeps the action menu inside the board on the first and last columns', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('gg-chooser') ? 120 : 360;
    });
    const left = (from: string, to: string) => {
      mount(build({ [from]: 'P', [to]: 'p', d1: 'M', f9: 'm' }));
      click(from);
      click(to);
      const at = parseFloat(root.querySelector<HTMLElement>('.gg-chooser')!.style.left);
      api!.destroy();
      root.remove();
      return at;
    };
    expect(left('a5', 'a6')).toBe(0);
    expect(left('i5', 'i6')).toBeCloseTo(100 - 100 / 3);
    expect(left('e5', 'e6')).toBeCloseTo(50 - 100 / 6);
    width.mockRestore();
  });

  it('slides a played piece, unless the system asks for less motion', () => {
    const place = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(Number(this.dataset.square ?? 0) * 10, 0, 10, 10);
    });
    const slides = (reduce: boolean) => {
      vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
      mount(build({ e5: 'S' }));
      click('e5');
      click('e6');
      const moving = squareEl('e6').querySelector<HTMLElement>('.gg-top')!.style.transition !== '';
      api!.destroy();
      root.remove();
      return moving;
    };
    expect([slides(false), slides(true)]).toEqual([true, false]);
    vi.unstubAllGlobals();
    place.mockRestore();
  });

  it('marks the squares where a click captures at once apart from those that open the menu', () => {
    const played = mount(build({ e5: 'P', e6: 'm', a1: 'M', i9: 'p' }));
    click('e5');
    expect(squareEl('e6').classList.contains('gg-dest-capture')).toBe(true);
    click('e6');
    expect(root.querySelector('.gg-chooser button')).toBeNull();
    expect(played.map(moveToString)).toEqual(['e5e6x']);

    api!.destroy();
    root.remove();
    mount(build({ e5: 'P', e6: 'p' }));
    click('e5');
    expect(squareEl('e6').classList.contains('gg-dest-occupied')).toBe(true);
    expect(squareEl('e6').classList.contains('gg-dest-capture')).toBe(false);
  });

  it('offers betrayal when the tactician can turn a tower', () => {
    mount(build({ e5: 'PT', f6: 'p' }, { hands: { white: { soldier: 1 } } }));
    click('e5');
    click('f6');
    const labels = [...root.querySelectorAll('.gg-chooser button')].map((b) => b.textContent);
    expect(labels).toContain('返Betray');
  });

  it('names the pieces each betrayal turns when a square offers several', () => {
    mount(build({ e5: 'PT', f6: 'pr' }, { hands: { white: { soldier: 1, rider: 1 } }, partialBetrayal: true }));
    click('e5');
    click('f6');
    const labels = [...root.querySelectorAll('.gg-chooser button')].map((b) => b.textContent);
    expect(labels).toEqual(expect.arrayContaining(['返Betray: Soldier', '返Betray: Knight', '返Betray: Soldier + Knight']));
  });

  it('drops a piece from the hand', () => {
    const played = mount(build({ e1: 'M', c3: 'P' }, { hands: { white: { spy: 1 } } }));
    press(root.querySelector('.gg-hand-bottom .gg-hand-piece[data-role="spy"]')!);
    expect(root.querySelectorAll('.gg-dest').length).toBeGreaterThan(20);
    expect(squareEl('d4').classList.contains('gg-dest')).toBe(false);
    click('d3');
    expect(played.map(moveToString)).toEqual(['Y*d3']);
  });

  it('flips the board for Black', () => {
    mount(initialPosition('intro'), { orientation: 'black' });
    expect(root.querySelector('.gg-sq')!.getAttribute('data-square')).toBe(String(sq('i1')));
    expect([...root.querySelectorAll('.gg-columns span')].map((n) => n.textContent).join('')).toBe('123456789');
    api!.toggleOrientation();
    expect(root.querySelector('.gg-sq')!.getAttribute('data-square')).toBe(String(sq('a9')));
  });

  it('lists the pieces of a tower, top first', () => {
    mount(build({ e5: 'Pp', a3: 'P' }, { turn: 'white' }), { movableColor: 'white' });
    click('e5');
    const inspector = root.querySelector('.gg-inspector')!;
    expect(inspector.hasAttribute('hidden')).toBe(false);
    expect([...inspector.querySelectorAll('.gg-name')].map((n) => n.textContent)).toEqual(['Soldier', 'Soldier']);
    expect([...inspector.querySelectorAll('.gg-level')].map((n) => n.textContent)).toEqual(['tier 2', 'tier 1']);
  });

  it('shows the tower of the selected piece only when asked to, for touch screens', () => {
    mount(build({ e5: 'pP' }, { turn: 'white' }), { movableColor: 'white' });
    click('e5');
    expect(squareEl('e5').classList.contains('gg-selected')).toBe(true);
    expect(root.querySelector('.gg-inspector')!.hasAttribute('hidden')).toBe(true);
    api!.set({ inspectSelection: true });
    expect(root.querySelector('.gg-inspector')!.hasAttribute('hidden')).toBe(false);
    expect([...root.querySelectorAll('.gg-inspector .gg-name')].map((n) => n.textContent)).toEqual(['Soldier', 'Soldier']);
  });

  it('keeps the balloon of the selected tower off the squares it can move to, whoever is at the bottom', () => {
    const sizes = (['offsetWidth', 'offsetHeight'] as const).map((side) => {
      const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, side)!;
      Object.defineProperty(HTMLElement.prototype, side, {
        configurable: true,
        get(this: HTMLElement) {
          return this.classList.contains('gg-board') ? 390 : side === 'offsetWidth' ? 122 : 71;
        },
      });
      return () => Object.defineProperty(HTMLElement.prototype, side, original);
    });
    try {
      for (const orientation of ['white', 'black'] as const) {
        mount(build({ g3: 'PG', f3: 'p' }, { turn: 'white' }), { movableColor: 'white', inspectSelection: true, orientation });
        click('g3');
        const { left, top } = root.querySelector<HTMLElement>('.gg-inspector')!.style;
        const [x, y] = [left, top].map((value) => (parseFloat(value) * 9) / 100) as [number, number];
        const squares = [...root.querySelectorAll('.gg-sq')];
        const capture = squares.indexOf(squareEl('f3'));
        const [column, row] = [capture % 9, Math.floor(capture / 9)];
        expect(squareEl('f3').className).toMatch(/gg-dest|gg-capture/);
        expect(x < column + 1 && x + (122 * 9) / 390 > column && y < row + 1 && y + (71 * 9) / 390 > row).toBe(false);
        api!.destroy();
        root.remove();
      }
    } finally {
      for (const restore of sizes) restore();
    }
  });

  it('keeps a tapped tower shown when the finger lifts, and drops it when the mouse leaves the board', () => {
    mount(build({ e5: 'Pp' }, { turn: 'white' }), { movableColor: 'white' });
    click('e5');
    const leave = (pointerType: string) => {
      const event = new MouseEvent('pointerleave');
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      root.querySelector('.gg-board')!.dispatchEvent(event);
    };
    leave('touch');
    expect(root.querySelector('.gg-inspector')!.hasAttribute('hidden')).toBe(false);
    leave('mouse');
    expect(root.querySelector('.gg-inspector')!.hasAttribute('hidden')).toBe(true);
  });

  it('uses Japanese names when configured', () => {
    mount(build({ e5: 'Pp' }), { movableColor: null, pieceNames: JAPANESE_PIECE_NAMES });
    click('e5');
    expect(root.querySelector('.gg-inspector .gg-name')!.textContent).toBe('Hyō');
  });

  it('shows only the height of a tower unless asked for the pieces under the top', () => {
    mount(build({ e5: 'PRG' }), { movableColor: null });
    expect(squareEl('e5').querySelector('.gg-height')!.textContent).toBe('3');
    expect(squareEl('e5').querySelector('.gg-contents')).toBeNull();
  });

  it('stacks the pieces under the top in a corner, base first, each in its color and the piece style', () => {
    mount(build({ e5: 'pRG', a1: 'M', d4: 'Ps' }), { movableColor: null, towerContents: 'stack' });
    const chips = [...squareEl('e5').querySelectorAll('.gg-contents .gg-chip')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['兵', '馬']);
    expect(chips.map((chip) => [...chip.classList].find((c) => c === 'gg-white' || c === 'gg-black'))).toEqual(['gg-black', 'gg-white']);
    expect(chips.map((chip) => (chip as HTMLElement).style.getPropertyValue('--chip'))).toEqual(['0', '1']);
    expect(squareEl('d4').querySelectorAll('.gg-chip')).toHaveLength(1);
    expect(squareEl('a1').querySelector('.gg-contents')).toBeNull();
    api!.set({ pieceStyle: 'letters' });
    expect([...squareEl('e5').querySelectorAll('.gg-chip')].map((chip) => chip.textContent)).toEqual(['So', 'Kn']);
  });

  it('can put the pieces under the top in two corners instead, and switch back to the height', () => {
    mount(build({ e5: 'pRG' }), { movableColor: null, towerContents: 'corners' });
    const contents = squareEl('e5').querySelector('.gg-contents')!;
    expect(contents.classList.contains('gg-contents-corners')).toBe(true);
    expect([...contents.querySelectorAll('.gg-chip')].map((chip) => chip.textContent)).toEqual(['兵', '馬']);
    api!.set({ towerContents: 'none' });
    expect(squareEl('e5').querySelector('.gg-contents')).toBeNull();
    expect(squareEl('e5').querySelector('.gg-height')!.textContent).toBe('3');
  });

  it('only writes whole numbers into inline styles', () => {
    expect([safeInt(2), safeInt(1.7), safeInt(Number.NaN), safeInt(Number.POSITIVE_INFINITY)]).toEqual([2, 1, 0, 0]);
  });

  it('shows names and labels from translations as text, never as markup', () => {
    const evil = '<img src="x" onerror="window.hacked = 1">';
    const pieceNames = { ...JAPANESE_PIECE_NAMES, names: { ...JAPANESE_PIECE_NAMES.names, soldier: evil } };
    mount(build({ e5: 'Pp' }, { hands: { white: { soldier: 1 } } }), { movableColor: null, pieceNames, labels: { tower: evil, level: evil } });
    click('e5');
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.gg-inspector .gg-name')!.textContent).toBe(evil);
    expect(root.querySelector('.gg-inspector-title')!.textContent).toContain(evil);
    expect(root.querySelector('.gg-hand-piece')!.getAttribute('title')).toBe(evil);
  });

  it('keeps a piece color it is given out of the markup unless it is white or black', () => {
    const position = build({ e5: 'P' });
    const board = [...position.board];
    board[sq('e5')] = [{ role: 'soldier', color: 'white" data-evil="1' as 'white' }];
    mount({ ...position, board }, { movableColor: null });
    expect(root.querySelector('[data-evil]')).toBeNull();
    expect(squareEl('e5').querySelector('.gg-piece.gg-white')).not.toBeNull();
  });

  it('asks whether to stack or select when clicking an own piece in range', () => {
    const played = mount(build({ e5: 'P', e6: 'S' }));
    click('e5');
    click('e6');
    const buttons = [...root.querySelectorAll('.gg-chooser button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['付Stack', '選Select']);
    press(buttons[1]!);
    expect(played).toEqual([]);
    expect(squareEl('e6').classList.contains('gg-selected')).toBe(true);
    click('e5');
    expect(root.querySelector('.gg-chooser button')?.textContent).toBe('付Stack');
  });

  it('queues a premove while the opponent is thinking and cancels it on an empty click', () => {
    const position = build({ e5: 'S', d7: 'p' }, { turn: 'black' });
    const premoves: Array<string | null> = [];
    mount(position, {
      movableColor: 'white',
      moves: legalMoves(position),
      premoveMoves: legalMoves({ ...position, turn: 'white' }),
      onPremove: (move) => premoves.push(move && moveToString(move)),
    });
    click('e5');
    expect(root.querySelectorAll('.gg-dest.gg-pre').length).toBeGreaterThan(0);
    click('e6');
    expect(premoves).toEqual(['e5e6']);
    expect(squareEl('e6').classList.contains('gg-premove')).toBe(true);
    click('a5');
    expect(premoves).toEqual(['e5e6', null]);
    expect(root.querySelector('.gg-premove')).toBeNull();
  });

  describe('a premove from the hand', () => {
    const drafting = ['M*e1', 'M*e9', 'P*e2'].reduce((position, move) => applyMove(position, parseMove(move)!), initialPosition('advanced'));
    const placements = legalMoves({ ...drafting, turn: 'white' }).filter((move) => move.kind === 'drop');
    const hand = (role: string) => root.querySelector(`.gg-hand-bottom [data-role="${role}"]`)!;
    const waiting = (premoveMoves: readonly Move[] = placements) => {
      const premoves: Array<string | null> = [];
      const played = mount(drafting, {
        movableColor: 'white',
        moves: legalMoves(drafting),
        premoveMoves,
        onPremove: (move) => premoves.push(move && moveToString(move)),
      });
      return { played, premoves };
    };

    it('queues a placement, shows its piece on the square and cancels it with a click, on a piece of the player too', () => {
      const { played, premoves } = waiting();
      press(hand('spy'));
      click('d3');
      expect(premoves).toEqual(['Y*d3']);
      expect(squareEl('d3').classList.contains('gg-premove')).toBe(true);
      expect(squareEl('d3').querySelector('.gg-queued .gg-piece.gg-white.gg-top')).not.toBeNull();
      click('e2');
      expect(premoves.at(-1)).toBeNull();
      expect(root.querySelector('.gg-queued')).toBeNull();
      expect(played).toEqual([]);
    });

    it('asks whether the Tactician betrays, and queues what was chosen', () => {
      const position = build({ e1: 'M', e9: 'm', d2: 'sS' }, { turn: 'black', hands: { white: { tactician: 1, samurai: 1 } } });
      const premoves: Array<string | null> = [];
      mount(position, {
        movableColor: 'white',
        moves: legalMoves(position),
        premoveMoves: legalMoves({ ...position, turn: 'white' }),
        onPremove: (move) => premoves.push(move && moveToString(move)),
      });
      press(hand('tactician'));
      click('d2');
      expect(premoves).toEqual([]);
      press([...root.querySelectorAll('.gg-chooser button')].find((button) => button.textContent!.includes('Betray'))!);
      expect(premoves).toEqual(['T*d2^1']);
    });

    it("keeps the picked piece when the opponent's move arrives, to be placed at once", () => {
      const { played, premoves } = waiting();
      press(hand('spy'));
      const next = applyMove(drafting, parseMove('P*e8')!);
      api!.set({ position: next, moves: legalMoves(next), premoveMoves: [] });
      click('d3');
      expect(played.map(moveToString)).toEqual(['Y*d3']);
      expect(premoves).toEqual([]);
    });

    it('leaves the hand alone when no drop can be queued', () => {
      const { premoves } = waiting([]);
      press(hand('spy'));
      expect(root.querySelector('.gg-hand-piece.gg-selected')).toBeNull();
      expect(root.querySelector('.gg-hand-bottom')!.classList.contains('gg-hand-active')).toBe(false);
      click('d3');
      expect(premoves).toEqual([]);
    });
  });

  it('names no piece and marks no reach while the pieces are hidden', () => {
    mount(build({ d7: 'pp', e5: 'S' }), { movableColor: 'white', pieceVisibility: 'color', hoverReach: true });
    const over = (name: string) => squareEl(name).dispatchEvent(Object.assign(new MouseEvent('pointerover', { bubbles: true }), { pointerType: 'mouse' }));
    over('d7');
    expect(root.querySelector('.gg-inspector')!.hasAttribute('hidden')).toBe(true);
    expect(root.querySelector('.gg-inspector')!.textContent).toBe('');
    over('e5');
    expect(root.querySelector('.gg-reach')).toBeNull();
    api!.set({ peekPieces: true });
    over('d7');
    expect(root.querySelector('.gg-inspector')!.hasAttribute('hidden')).toBe(false);
  });

  it('reports the tower being looked at, for a fixed side panel', () => {
    const inspected: Array<number | null> = [];
    mount(build({ e5: 'S', d7: 'pp' }), { movableColor: 'white', inspector: false, onInspect: (sq) => inspected.push(sq) });
    click('e5');
    click('d7');
    expect(inspected).toContain(sq('e5'));
    expect(inspected[inspected.length - 1]).toBe(sq('d7'));
    expect(root.querySelector('.gg-inspector')!.hasAttribute('hidden')).toBe(true);
  });

  it('keeps showing a hovered tower that cannot move when the mouse clicks it', () => {
    const inspected: Array<number | null> = [];
    mount(build({ e5: 'S', e7: 'p' }, { turn: 'white' }), { movableColor: 'white', onInspect: (square) => inspected.push(square) });
    const mouse = (type: string) => {
      const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: 0, clientY: 0 });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      squareEl('e7').dispatchEvent(event);
    };
    mouse('pointerover');
    expect(inspected.at(-1)).toBe(sq('e7'));
    mouse('pointerdown');
    mouse('pointerup');
    expect(inspected.at(-1)).toBe(sq('e7'));
    // A tap on the tower shown hides it, as before.
    click('e7');
    expect(inspected.at(-1)).toBeNull();
  });

  it('shows the reach of a hovered opponent piece when enabled', () => {
    mount(build({ e5: 'S', e7: 'p' }), { movableColor: 'white', hoverReach: true });
    const event = new MouseEvent('pointerover', { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    squareEl('e7').dispatchEvent(event);
    expect(squareEl('e6').classList.contains('gg-reach')).toBe(true);
    expect(squareEl('e8').classList.contains('gg-reach')).toBe(true);
    expect(squareEl('d6').classList.contains('gg-reach')).toBe(false);
  });

  it('marks the attacked marshal', () => {
    mount(build({ e1: 'M', e9: 'g', a9: 'm' }));
    expect(squareEl('e1').classList.contains('gg-check')).toBe(true);
  });

  describe('hidden pieces', () => {
    const wrap = () => root.querySelector('.gg-wrap')!;
    const title = (name: string) => squareEl(name).getAttribute('title') ?? '';
    const drag = (target: Element) => {
      target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
      window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 40, clientY: 40 }));
      return root.querySelector('.gg-ghost')!;
    };

    it('names no piece of the board in its tooltips unless peeking is allowed', () => {
      mount(build({ e1: 'M', e5: 'Pn', e9: 'm' }), { pieceVisibility: 'color' });
      expect(wrap().classList.contains('gg-hidden-pieces')).toBe(true);
      expect(wrap().classList.contains('gg-invisible-pieces')).toBe(false);
      expect([title('e1'), title('e5'), title('e9')]).toEqual(['', '', '']);
      api!.set({ peekPieces: true });
      expect(wrap().classList.contains('gg-peek')).toBe(true);
      expect(title('e1')).not.toBe('');
      api!.set({ pieceVisibility: 'shown' });
      expect(wrap().classList.contains('gg-hidden-pieces')).toBe(false);
      expect(wrap().classList.contains('gg-peek')).toBe(false);
    });

    it('tells a piece dragged from the board, which stays hidden, from one dragged from the hand', () => {
      mount(build({ e1: 'M', e5: 'P', e9: 'm' }, { hands: { white: { spy: 1 } } }), { pieceVisibility: 'color' });
      expect(drag(squareEl('e5')).classList.contains('gg-from-board')).toBe(true);
      api!.cancel();
      const hand = root.querySelector('.gg-hand-bottom .gg-hand-piece[data-role="spy"]')!;
      expect(hand.getAttribute('title')).toBe('Ninja');
      expect(drag(hand).classList.contains('gg-from-board')).toBe(false);
    });

    it('marks every destination alike on an invisible board, and no attacked marshal', () => {
      const position = build({ e5: 'P', e6: 'm', a1: 'M', a9: 'g' });
      mount(position, { pieceVisibility: 'invisible' });
      expect(wrap().classList.contains('gg-invisible-pieces')).toBe(true);
      expect(squareEl('a1').classList.contains('gg-check')).toBe(false);
      api!.set({ moves: [{ kind: 'move', from: sq('e5'), to: sq('e6'), action: 'capture' }] });
      click('e5');
      expect(squareEl('e6').className).toBe('gg-sq gg-dest');
    });

    it('tells betrayals apart by tier instead of naming the pieces', () => {
      mount(build({ e5: 'PT', f6: 'pr' }, { hands: { white: { soldier: 1, rider: 1 } }, partialBetrayal: true }), { pieceVisibility: 'color' });
      click('e5');
      click('f6');
      const labels = [...root.querySelectorAll('.gg-chooser button')].map((b) => b.textContent);
      expect(labels).toEqual(expect.arrayContaining(['返Betray: tier 1', '返Betray: tier 2', '返Betray: tier 1 + tier 2']));
    });
  });
});

describe('movement guides', () => {
  const count = (svg: string, pattern: RegExp) => (svg.match(pattern) ?? []).length;
  const dots = (svg: string) => count(svg, /r="3\.6"/g);
  const arrows = (svg: string) => count(svg, /<polygon/g);
  const rings = (svg: string) => count(svg, /fill="none"/g);
  const ticks = (svg: string) => count(svg, /r="1\.8"/g);

  it('draws each role from the engine rules', () => {
    expect([dots(guidesSvg('marshal')), arrows(guidesSvg('marshal'))]).toEqual([8, 0]);
    expect([dots(guidesSvg('general')), arrows(guidesSvg('general'))]).toEqual([4, 4]);
    expect(dots(guidesSvg('lancer'))).toBe(5);
    expect(dots(guidesSvg('spy'))).toBe(8);
    expect([ticks(guidesSvg('cannon')), rings(guidesSvg('cannon')), dots(guidesSvg('cannon'))]).toEqual([2, 1, 3]);
    expect([ticks(guidesSvg('archer')), rings(guidesSvg('archer')), dots(guidesSvg('archer'))]).toEqual([1, 3, 1]);
  });

  it('draws the illustrated style with an icon instead of the kanji, with or without guides', () => {
    mount(initialPosition('beginner'), { pieceStyle: 'illustrated' });
    const piece = root.querySelector('.gg-sq .gg-piece.gg-top')!;
    expect(piece.classList.contains('gg-illustrated')).toBe(true);
    expect(piece.querySelector('svg.gg-icon')).not.toBeNull();
    expect(piece.textContent).toBe('');
    const plain = piece.querySelector('svg.gg-icon')!.innerHTML;
    api!.set({ moveGuides: true });
    const guided = root.querySelector('.gg-sq .gg-piece.gg-top svg.gg-icon')!.innerHTML;
    expect(guided.length).toBeGreaterThan(plain.length);
    expect(guided).not.toContain('scale(');
  });

  it('has an icon for every role', () => {
    for (const role of ROLES) expect(PIECE_ICONS[role].length).toBeGreaterThan(20);
  });

  it('renders the guides only when turned on', () => {
    mount(initialPosition('beginner'));
    expect(root.querySelector('.gg-guided')).toBeNull();
    api!.set({ moveGuides: true });
    expect(root.querySelectorAll('.gg-piece.gg-guided .gg-guides').length).toBeGreaterThan(0);
    expect(root.querySelector('.gg-guided span')!.textContent).toMatch(/[一-鿿]/);
  });

  it('draws an arrow and paints squares with taps in draw mode instead of moving', () => {
    const drawn: Shape[] = [];
    const played = mount(build({ e5: 'S' }), { drawMode: true, drawColor: 'red', onDraw: (shape) => drawn.push(shape) });
    click('e5');
    expect(squareEl('e5').classList.contains('gg-draw-origin')).toBe(true);
    expect(root.querySelector('.gg-dest')).toBeNull();
    click('e7');
    click('c3');
    click('c3');
    expect(drawn).toEqual([
      { kind: 'arrow', from: sq('e5'), to: sq('e7'), color: 'red' },
      { kind: 'square', square: sq('c3'), color: 'red' },
    ]);
    expect(played).toEqual([]);
    expect(root.querySelector('.gg-draw-origin')).toBeNull();
  });

  it('draws with the right button: a drag makes an arrow, a click paints the square', () => {
    const drawn: Shape[] = [];
    mount(build({ e5: 'S' }), { onDraw: (shape) => drawn.push(shape) });
    const rightDrag = (from: string, to: string) => {
      squareEl(from).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
      const original = document.elementFromPoint;
      document.elementFromPoint = () => squareEl(to);
      window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, button: 2 }));
      expect(root.querySelector('.gg-arrow.gg-preview') !== null).toBe(from !== to);
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 2 }));
      document.elementFromPoint = original;
    };
    rightDrag('e5', 'g7');
    rightDrag('d4', 'd4');
    expect(drawn).toEqual([
      { kind: 'arrow', from: sq('e5'), to: sq('g7'), color: 'green' },
      { kind: 'square', square: sq('d4'), color: 'green' },
    ]);
    expect(root.querySelector('.gg-arrow')).toBeNull();
  });

  it('shows the shapes it is given: arrows over the board, painted squares under the pieces', () => {
    mount(build({ e5: 'S' }), {
      shapes: [
        { kind: 'arrow', from: sq('e5'), to: sq('e7'), color: 'blue' },
        { kind: 'square', square: sq('e5'), color: 'orange' },
        { kind: 'square', square: sq('a1'), color: 'bad name' },
      ],
    });
    expect(root.querySelectorAll('.gg-shapes .gg-arrow.gg-brush-blue')).toHaveLength(1);
    expect(squareEl('e5').firstElementChild?.className).toBe('gg-mark gg-brush-orange');
    expect(squareEl('a1').querySelector('.gg-mark')?.className).toBe('gg-mark gg-brush-green');
    api!.set({ shapes: [] });
    expect(root.querySelector('.gg-arrow, .gg-mark')).toBeNull();
  });

  it('picks the brush from the keys held while drawing: Shift red, Alt blue, both orange', () => {
    const drawn: Shape[] = [];
    mount(build({ e5: 'S' }), { onDraw: (shape) => drawn.push(shape) });
    for (const keys of [{ shiftKey: true }, { altKey: true }, { shiftKey: true, altKey: true }, {}]) {
      squareEl('d4').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2, ...keys }));
      const original = document.elementFromPoint;
      document.elementFromPoint = () => squareEl('d4');
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 2 }));
      document.elementFromPoint = original;
    }
    expect(drawn.map((shape) => shape.color)).toEqual(['red', 'blue', 'orange', 'green']);
  });

  it('lets a press with the main button erase the shapes, and still does what the press does', () => {
    let erased = 0;
    const played: unknown[] = [];
    mount(build({ e5: 'S' }), {
      shapes: [{ kind: 'square', square: sq('a1'), color: 'green' }],
      onErase: () => erased++,
      targets: [sq('e5')],
      onMove: (move) => played.push(move),
    });
    squareEl('e5').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(erased).toBe(1);
    expect(root.querySelector('.gg-selected')).not.toBeNull();
    // Nothing to erase: nothing reported.
    api!.set({ shapes: [] });
    squareEl('d4').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(erased).toBe(1);
  });

  describe('a press that is interrupted or shared', () => {
    const point = (type: string, target: EventTarget, pointerId: number, at = 0, button = 0) => {
      const event = new MouseEvent(type, { bubbles: true, button, clientX: at, clientY: at });
      Object.defineProperty(event, 'pointerId', { value: pointerId });
      target.dispatchEvent(event);
    };
    const ghosts = () => document.querySelectorAll('.gg-ghost');
    const dragging = () => root.querySelector('.gg-wrap')!.classList.contains('gg-dragging');

    it('leaves nothing behind when the browser takes the finger over or the window goes', () => {
      const played = mount(build({ e1: 'M', e3: 'P', e9: 'm' }));
      for (const interrupt of [() => point('pointercancel', window, 1), () => window.dispatchEvent(new Event('blur'))]) {
        point('pointerdown', squareEl('e3'), 1);
        point('pointermove', window, 1, 40);
        expect(ghosts()).toHaveLength(1);
        interrupt();
        expect(ghosts()).toHaveLength(0);
        expect(dragging()).toBe(false);
        expect(api!.selection).toBeNull();
      }
      // The next move of the pointer drags nothing, and the board still plays.
      point('pointermove', window, 1, 80);
      expect(ghosts()).toHaveLength(0);
      click('e3');
      click('e4');
      expect(played.map(moveToString)).toEqual(['e3e4']);
    });

    it('forgets the arrow being drawn when it is interrupted', () => {
      const drawn: Shape[] = [];
      mount(initialPosition('intro'), { onDraw: (shape) => drawn.push(shape) });
      const original = document.elementFromPoint;
      document.elementFromPoint = () => squareEl('e4');
      point('pointerdown', squareEl('e3'), 1, 0, 2);
      window.dispatchEvent(new Event('blur'));
      point('pointerup', window, 1, 0, 2);
      document.elementFromPoint = original;
      expect(drawn).toEqual([]);
      expect(root.querySelector('.gg-shapes')!.children).toHaveLength(0);
    });

    it('goes on with the finger that drags, whatever another one does', () => {
      const played = mount(build({ e1: 'M', e3: 'P', c3: 'P', e9: 'm' }));
      point('pointerdown', squareEl('e3'), 1);
      point('pointermove', window, 1, 40);
      point('pointerdown', squareEl('c3'), 2);
      expect(api!.selection).toEqual({ kind: 'square', square: sq('e3') });
      point('pointerup', window, 2);
      point('pointercancel', window, 2);
      expect(ghosts()).toHaveLength(1);
      expect(dragging()).toBe(true);
      // jsdom has no layout: the finger lifts over the square in front.
      const original = document.elementFromPoint;
      document.elementFromPoint = () => squareEl('e4');
      point('pointerup', window, 1);
      document.elementFromPoint = original;
      expect(ghosts()).toHaveLength(0);
      expect(played.map(moveToString)).toEqual(['e3e4']);
    });
  });

  it('keeps the picked piece when the page gives the same position and moves again', () => {
    const position = build({ e1: 'M', e3: 'P', e9: 'm' });
    const played = mount(position);
    click('e3');
    const again = parseFen(toFen(position));
    api!.set({ position: again, moves: legalMoves(again), onMove: (move) => played.push(move) });
    expect(api!.selection).toEqual({ kind: 'square', square: sq('e3') });
    click('e4');
    expect(played.map(moveToString)).toEqual(['e3e4']);
    // Another position lets it go, as before.
    api!.set({ position, moves: legalMoves(position) });
    click('e3');
    const other = build({ e1: 'M', e3: 'P', e8: 'm' });
    api!.set({ position: other, moves: legalMoves(other) });
    expect(api!.selection).toBeNull();
  });

  it('ignores the right button when drawing is off', () => {
    mount(build({ e5: 'S' }));
    squareEl('e5').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 2 }));
    expect(root.querySelector('.gg-arrow, .gg-mark, .gg-draw-origin')).toBeNull();
  });
});
