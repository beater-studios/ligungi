// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ROLES,
  actionsOn,
  applyMove,
  findMarshal,
  initialPosition,
  isMarshalAttacked,
  moveToString,
  opposite,
  reachableSquares,
  toFen,
  topOf,
  type Color,
  type Move,
  type Piece,
  type Position,
  type Role,
  type Square,
} from '@ligungi/engine';
import { balloonPlace, coordinateLabels, visualSquares } from './geometry.ts';
import { escapeHtml, safeColor, safeInt } from './escape.ts';
import { glyphClass, pieceGlyph } from './glyph.ts';
import { DEFAULT_LABELS, ENGLISH_PIECE_NAMES, colorLabel, pieceName, type Labels } from './labels.ts';
import type { Api, Config, Selection, Shape } from './types.ts';

const DRAG_THRESHOLD = 4;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Brush names end up in class names, so anything unexpected falls back to the first brush. */
const brush = (color: string): string => (/^[a-z]+$/.test(color) ? color : 'green');

interface Drag {
  /** The finger or mouse that started it: the others do not move it nor end it. */
  readonly pointerId: number;
  readonly selection: Selection;
  readonly wasSelected: boolean;
  readonly startX: number;
  readonly startY: number;
  ghost: HTMLElement | null;
}

type ChooserOption = { readonly move: Move } | { readonly select: Square };

/** Whether a player choosing a move chooses among the same ones: equal, even when the page made them anew. */
const sameChoices = (a: Config, b: Config): boolean =>
  a.movableColor === b.movableColor &&
  (a.position === b.position || toFen(a.position) === toFen(b.position)) &&
  (a.moves === b.moves || (a.moves.length === b.moves.length && a.moves.every((move, i) => moveToString(move) === moveToString(b.moves[i]!))));

const DEFAULTS: Config = {
  position: initialPosition('advanced'),
  orientation: 'white',
  movableColor: null,
  moves: [],
  lastMove: null,
  coordinates: true,
  coordinateStyle: 'rulebook',
  pieceNames: ENGLISH_PIECE_NAMES,
  moveGuides: false,
  pieceStyle: 'kanji',
  towerContents: 'none',
  pieceVisibility: 'shown',
  peekPieces: false,
  labels: {},
  onMove: null,
  premoveMoves: [],
  premove: null,
  onPremove: null,
  animation: true,
  handElements: null,
  inspector: true,
  inspectSelection: false,
  onInspect: null,
  hoverReach: false,
  targets: [],
  shapes: [],
  onDraw: null,
  drawColor: 'green',
  onErase: null,
  drawMode: false,
  trustedInput: false,
  onUntrusted: null,
};

const sameSelection = (a: Selection | null, b: Selection | null): boolean =>
  !!a && !!b && (a.kind === 'square' ? b.kind === 'square' && a.square === b.square : b.kind === 'hand' && a.color === b.color && a.role === b.role);

/** A goal star: gold with a dark outline, so it stands out on any board color, light or dark. */
const GOAL_STAR =
  '<svg class="gg-goal" viewBox="-8 -12.5 116 116" aria-hidden="true" focusable="false">' +
  '<path d="M50 0 61 35H98L68 57 79 91 50 70 21 91 32 57 2 35H39Z"/></svg>';

/** The only move onto a square is a capture, so a click there captures at once instead of opening the menu. */
const capturesDirectly = (moves: readonly Move[]): boolean => moves.length === 1 && moves[0]!.kind === 'move' && moves[0]!.action === 'capture';

/** The brush picked by the modifier keys held while drawing with the right button, as on lichess. */
const modifierBrush = (event: PointerEvent): string | null =>
  event.shiftKey && event.altKey ? 'orange' : event.shiftKey ? 'red' : event.altKey ? 'blue' : null;

export class Board implements Api {
  #config: Config;
  #selection: Selection | null = null;
  #chooser: { square: Square; options: ChooserOption[] } | null = null;
  #inspected: Square | null = null;
  #drag: Drag | null = null;
  #lastMoveKey: string | null = null;
  #hover: Square | null = null;
  #reported: Square | null | undefined = undefined;
  /** Where the arrow being drawn starts: by a right-button drag, or by a first tap in draw mode. */
  #drawStart: Square | null = null;
  #drawEnd: Square | null = null;
  #rightDrawing = false;
  /** The brush a modifier key picked for the right-button drawing under way, over `drawColor`. */
  #brush: string | null = null;
  #squareEls = new Map<Square, HTMLElement>();
  /** The markup last written into each node, so a redraw rewrites only what changed (a tap mostly changes classes). */
  #written = new WeakMap<Element, string>();
  /** The Marshal in check for the last position drawn: finding it walks every enemy piece's reach. */
  #check: { readonly position: Position; readonly square: Square | undefined } | null = null;
  readonly #root: HTMLElement;
  readonly #wrap: HTMLElement;
  readonly #board: HTMLElement;
  readonly #columns: HTMLElement;
  readonly #rows: HTMLElement;
  readonly #hands: Record<'top' | 'bottom', HTMLElement>;
  readonly #chooserEl: HTMLElement;
  readonly #inspectorEl: HTMLElement;
  readonly #shapesEl: SVGSVGElement;
  readonly #cleanup: Array<() => void> = [];

  constructor(root: HTMLElement, config: Partial<Config> = {}) {
    this.#config = { ...DEFAULTS, ...config };
    this.#lastMoveKey = this.#config.lastMove ? moveToString(this.#config.lastMove) : null;
    this.#root = root;
    const doc = root.ownerDocument;
    const el = (className: string, parent: HTMLElement) => {
      const node = doc.createElement('div');
      node.className = className;
      parent.appendChild(node);
      return node;
    };
    this.#wrap = el('gg-wrap', root);
    const external = this.#config.handElements;
    const top = external?.top ?? el('gg-hand gg-hand-top', this.#wrap);
    const main = el('gg-main', this.#wrap);
    const bottom = external?.bottom ?? el('gg-hand gg-hand-bottom', this.#wrap);
    if (external) {
      // Hands placed elsewhere on the page are outside .gg-wrap, so they need the palette to color their pieces.
      top.classList.add('gg-hand', 'gg-hand-top', 'gg-palette');
      bottom.classList.add('gg-hand', 'gg-hand-bottom', 'gg-palette');
    }
    this.#hands = { top, bottom };
    this.#columns = el('gg-coords gg-columns', main);
    const boardWrap = el('gg-board-wrap', main);
    this.#rows = el('gg-coords gg-rows', main);
    this.#board = el('gg-board', boardWrap);
    for (const [x, y] of [
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
    ] as const) {
      const star = el('gg-star', this.#board);
      star.style.left = `${(x * 100) / 3}%`;
      star.style.top = `${(y * 100) / 3}%`;
    }
    this.#shapesEl = doc.createElementNS(SVG_NS, 'svg');
    this.#shapesEl.setAttribute('class', 'gg-shapes');
    this.#shapesEl.setAttribute('viewBox', '0 0 9 9');
    // The board is squashed in the 3D view; the drawings lie on it, so they squash with it.
    this.#shapesEl.setAttribute('preserveAspectRatio', 'none');
    this.#shapesEl.setAttribute('aria-hidden', 'true');
    this.#board.appendChild(this.#shapesEl);
    this.#chooserEl = el('gg-chooser', boardWrap);
    this.#inspectorEl = el('gg-inspector', boardWrap);
    this.#buildSquares();
    this.#bindEvents();
    this.#render();
  }

  get selection(): Selection | null {
    return this.#selection;
  }

  set(config: Partial<Config>): void {
    const orientationChanged = config.orientation !== undefined && config.orientation !== this.#config.orientation;
    const before = this.#config;
    this.#config = { ...before, ...config };
    if ((config.position || config.moves || config.movableColor !== undefined) && !sameChoices(before, this.#config)) {
      if (!this.#keepsSelection(before.position)) {
        this.#selection = null;
        this.#endDrag();
      }
      this.#chooser = null;
    }
    if (!this.#config.drawMode && !this.#rightDrawing) this.#drawStart = null;
    if (orientationChanged) this.#buildSquares();
    this.#render();
    const lastMove = this.#config.lastMove;
    const key = lastMove ? moveToString(lastMove) : null;
    if (key !== this.#lastMoveKey) {
      this.#lastMoveKey = key;
      if (lastMove && config.position && !orientationChanged) this.#animate(lastMove);
    }
  }

  /**
   * Whether the piece picked before a new position stays picked: one from the hand during the draft, when a placement
   * arrives (the opponent's or a queued one), and any piece being dragged, as long as it is still there to be played.
   */
  #keepsSelection(before: Position): boolean {
    const selection = this.#selection;
    const { position, movableColor } = this.#config;
    if (!selection) return false;
    if (selection.kind === 'hand') {
      const drafting = before.phase === 'draft' && position.phase === 'draft' && movableColor === selection.color;
      return (drafting || this.#drag !== null) && this.#canSelect(selection.color, 'drop') && position.hands[selection.color][selection.role] > 0;
    }
    const was = topOf(before.board[selection.square]!);
    const is = topOf(position.board[selection.square]!);
    return this.#drag !== null && !!was && !!is && was.role === is.role && was.color === is.color && this.#canSelect(is.color, 'move');
  }

  toggleOrientation(): void {
    this.set({ orientation: opposite(this.#config.orientation) });
  }

  cancel(): void {
    this.#selection = null;
    this.#chooser = null;
    this.#drawStart = null;
    this.#drawEnd = null;
    this.#rightDrawing = false;
    this.#endDrag();
    this.#render();
  }

  destroy(): void {
    this.#endDrag();
    for (const fn of this.#cleanup) fn();
    this.#root.replaceChildren();
    if (this.#config.handElements) for (const hand of Object.values(this.#hands)) hand.replaceChildren();
  }

  /** Nothing may tell what the pieces on the board are. */
  get #secret(): boolean {
    return this.#config.pieceVisibility !== 'shown' && !this.#config.peekPieces;
  }

  get #labels(): Labels {
    return { ...DEFAULT_LABELS, ...this.#config.labels };
  }

  #canMove(color: Color): boolean {
    const { movableColor, position } = this.#config;
    if (!movableColor || position.turn !== color) return false;
    return movableColor === 'both' || movableColor === color;
  }

  /** Whether `color` may queue a move of this kind: of a piece on the board, or a drop from the hand. */
  #canPremove(color: Color, kind: 'move' | 'drop'): boolean {
    const { movableColor, position, premoveMoves } = this.#config;
    return movableColor === color && position.turn !== color && premoveMoves.some((move) => move.kind === kind);
  }

  #canSelect(color: Color, kind: 'move' | 'drop'): boolean {
    return this.#canMove(color) || this.#canPremove(color, kind);
  }

  #selectionColor(selection: Selection | null): Color | undefined {
    if (!selection) return undefined;
    if (selection.kind === 'hand') return selection.color;
    return topOf(this.#config.position.board[selection.square]!)?.color;
  }

  #isPremoving(): boolean {
    const color = this.#selectionColor(this.#selection);
    return color !== undefined && color !== this.#config.position.turn;
  }

  #movesFor(selection: Selection | null): Move[] {
    if (!selection) return [];
    const list = this.#isPremoving() ? this.#config.premoveMoves : this.#config.moves;
    return list.filter((move) =>
      selection.kind === 'square' ? move.kind === 'move' && move.from === selection.square : move.kind === 'drop' && move.role === selection.role,
    );
  }

  #destinations(): Map<Square, Move[]> {
    const dests = new Map<Square, Move[]>();
    for (const move of this.#movesFor(this.#selection)) {
      if (move.kind === 'done') continue;
      dests.set(move.to, [...(dests.get(move.to) ?? []), move]);
    }
    return dests;
  }

  #buildSquares(): void {
    this.#board.querySelectorAll('.gg-sq').forEach((node) => node.remove());
    this.#squareEls.clear();
    const doc = this.#root.ownerDocument;
    for (const square of visualSquares(this.#config.orientation)) {
      const node = doc.createElement('div');
      node.className = 'gg-sq';
      node.dataset.square = String(square);
      this.#board.appendChild(node);
      this.#squareEls.set(square, node);
    }
  }

  #bindEvents(): void {
    const win = this.#root.ownerDocument.defaultView!;
    const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, handler: (event: HTMLElementEventMap[K]) => void) => {
      target.addEventListener(type, handler as EventListener);
      this.#cleanup.push(() => target.removeEventListener(type, handler as EventListener));
    };
    // Every move starts with a press on the board, a hand or the action menu: that is where scripted presses stop.
    const pressed = (event: Event): boolean => {
      if (!this.#config.trustedInput || event.isTrusted) return true;
      this.#config.onUntrusted?.();
      return false;
    };
    on(this.#board, 'pointerdown', (event) => pressed(event) && this.#onBoardDown(event));
    on(this.#board, 'pointerover', (event) => this.#onHover(event));
    // A finger lifting off the screen also fires pointerleave: only the mouse leaving clears the tower looked at, or a
    // tapped tower would be dropped as soon as it was shown.
    on(this.#board, 'pointerleave', (event) => {
      if (event.pointerType === 'mouse') this.#setHover(null);
    });
    on(this.#board, 'contextmenu', (event) => event.preventDefault());
    for (const hand of Object.values(this.#hands)) on(hand, 'pointerdown', (event) => pressed(event) && this.#onHandDown(event));
    on(this.#chooserEl, 'pointerdown', (event) => pressed(event) && this.#onChooserPress(event));
    // Enter, Space and assistive technology press a button without a pointer: a click that counts no presses.
    on(this.#chooserEl, 'click', (event) => event.detail === 0 && pressed(event) && this.#onChooserPress(event));
    on(win, 'pointermove', (event) => this.#onDragMove(event));
    on(win, 'pointerup', (event) => this.#onDragEnd(event));
    // The browser takes the finger over (a scroll, a gesture of the system) or the window goes: no release will come.
    on(win, 'pointercancel', (event) => this.#dropPress(event.pointerId));
    on(win, 'blur', () => this.#dropPress());
    on(win, 'keydown', (event) => {
      if (event.key === 'Escape') this.cancel();
    });
  }

  #squareFromEvent(event: Event): Square | undefined {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('.gg-sq');
    return target ? Number(target.dataset.square) : undefined;
  }

  #onBoardDown(event: PointerEvent): void {
    if (this.#dragging(event)) return;
    const square = this.#squareFromEvent(event);
    if (event.button === 2) {
      if (square === undefined || !this.#config.onDraw) return;
      event.preventDefault();
      this.#rightDrawing = true;
      this.#brush = modifierBrush(event);
      this.#drawStart = square;
      this.#drawEnd = square;
      this.#renderShapes();
      return;
    }
    if (event.button > 0) return;
    if (square === undefined) return;
    event.preventDefault();
    // Drawings are a thinking aid: a press to play erases them, and the press still does what it does.
    if (this.#config.onErase && this.#config.shapes.length > 0 && !this.#config.drawMode) this.#config.onErase();
    if (this.#config.drawMode && this.#config.onDraw) {
      this.#tapDraw(square);
      return;
    }
    if (this.#chooser) {
      this.#chooser = null;
      this.#render();
      return;
    }
    if (this.#selection && this.#destinations().has(square)) {
      this.#complete(square, false);
      return;
    }
    const top = topOf(this.#config.position.board[square]!);
    if (top && this.#canSelect(top.color, 'move')) {
      this.#startSelection({ kind: 'square', square }, event);
      return;
    }
    this.#selection = null;
    if (this.#config.premove) this.#setPremove(null);
    // A second tap hides the tower again; a mouse already shows it by hovering, so its click keeps it shown.
    this.#inspected = this.#inspected === square && event.pointerType !== 'mouse' ? null : square;
    this.#render();
  }

  #onHandDown(event: PointerEvent): void {
    if (event.button > 0 || this.#dragging(event)) return;
    const item = (event.target as HTMLElement | null)?.closest<HTMLElement>('.gg-hand-piece');
    if (!item) return;
    event.preventDefault();
    const color = item.dataset.color as Color;
    const role = item.dataset.role as Role;
    this.#chooser = null;
    if (!this.#canSelect(color, 'drop')) {
      this.#selection = null;
      this.#render();
      return;
    }
    this.#startSelection({ kind: 'hand', color, role }, event);
  }

  #startSelection(selection: Selection, event: PointerEvent | null): void {
    const wasSelected = sameSelection(this.#selection, selection);
    this.#endDrag();
    this.#selection = selection;
    this.#inspected = null;
    this.#drag = event ? { pointerId: event.pointerId, selection, wasSelected, startX: event.clientX, startY: event.clientY, ghost: null } : null;
    this.#render();
  }

  #squareAt(x: number, y: number): Square | undefined {
    const target = this.#root.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('.gg-sq');
    return target && this.#board.contains(target) ? Number(target.dataset.square) : undefined;
  }

  #tapDraw(square: Square): void {
    const start = this.#drawStart;
    if (start === null) {
      this.#drawStart = square;
      this.#render();
      return;
    }
    this.#drawStart = null;
    this.#render();
    this.#emitShape(start, square);
  }

  #emitShape(from: Square, to: Square): void {
    const color = this.#brush ?? this.#config.drawColor;
    this.#config.onDraw?.(from === to ? { kind: 'square', square: from, color } : { kind: 'arrow', from, to, color });
  }

  #onDragMove(event: PointerEvent): void {
    if (this.#rightDrawing) {
      const square = this.#squareAt(event.clientX, event.clientY) ?? null;
      if (square !== this.#drawEnd) {
        this.#drawEnd = square;
        this.#renderShapes();
      }
      return;
    }
    const drag = this.#drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.ghost) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) return;
      const piece = this.#selectedPiece();
      if (!piece) return;
      const size = this.#board.getBoundingClientRect().width / 9;
      const ghost = this.#root.ownerDocument.createElement('div');
      ghost.className = `gg-ghost${drag.selection.kind === 'square' ? ' gg-from-board' : ''}`;
      ghost.style.width = ghost.style.height = `${size}px`;
      ghost.innerHTML = this.#pieceHtml(piece, true);
      this.#wrap.appendChild(ghost);
      drag.ghost = ghost;
      this.#wrap.classList.add('gg-dragging');
      this.#inspected = null;
      this.#render();
    }
    drag.ghost.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`;
  }

  #onDragEnd(event: PointerEvent): void {
    if (this.#rightDrawing) {
      const start = this.#drawStart;
      const end = this.#squareAt(event.clientX, event.clientY);
      this.#rightDrawing = false;
      this.#drawStart = null;
      this.#drawEnd = null;
      this.#renderShapes();
      if (start !== null && end !== undefined) this.#emitShape(start, end);
      this.#brush = null;
      return;
    }
    const drag = this.#drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.#drag = null;
    if (drag.ghost) {
      const under = this.#root.ownerDocument.elementFromPoint(event.clientX, event.clientY);
      const target = under?.closest<HTMLElement>('.gg-sq');
      this.#endDrag(drag);
      const square = target && this.#board.contains(target) ? Number(target.dataset.square) : undefined;
      if (square !== undefined && this.#destinations().has(square)) {
        this.#complete(square, true);
        return;
      }
      if (!(drag.selection.kind === 'square' && square === drag.selection.square)) this.#selection = null;
      this.#render();
      return;
    }
    if (drag.wasSelected) {
      this.#selection = null;
      this.#render();
    }
  }

  /** Another pointer is dragging a piece: a second finger resting on the board plays nothing. */
  #dragging(event: PointerEvent): boolean {
    return Boolean(this.#drag?.ghost) && this.#drag!.pointerId !== event.pointerId;
  }

  /** Lets go of the press under way without playing or drawing anything; `pointerId`, only when it is that one's. */
  #dropPress(pointerId?: number): void {
    if (this.#rightDrawing) {
      this.#rightDrawing = false;
      this.#drawStart = null;
      this.#drawEnd = null;
      this.#brush = null;
      this.#renderShapes();
    }
    const drag = this.#drag;
    if (!drag || (pointerId !== undefined && drag.pointerId !== pointerId)) return;
    this.#endDrag();
    this.#selection = null;
    this.#render();
  }

  #endDrag(drag: Drag | null = this.#drag): void {
    drag?.ghost?.remove();
    this.#wrap.classList.remove('gg-dragging');
    if (drag === this.#drag) this.#drag = null;
  }

  #onChooserPress(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    const button = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-option]');
    const chooser = this.#chooser;
    if (!button || !chooser) return;
    const option = chooser.options[Number(button.dataset.option)];
    if (!option) return;
    this.#chooser = null;
    if ('select' in option) this.#startSelection({ kind: 'square', square: option.select }, null);
    else this.#commit(option.move, false);
  }

  #onHover(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || this.#drag?.ghost) return;
    const square = this.#squareFromEvent(event);
    this.#setHover(square ?? null);
  }

  #setHover(square: Square | null): void {
    if (square === this.#hover && square === this.#inspected) return;
    this.#hover = square;
    this.#inspected = square;
    this.#renderInspector();
  }

  /** Tells the page which tower to show: the hovered or tapped one, else the selected one. */
  #notifyInspect(): void {
    const selected = this.#selection?.kind === 'square' ? this.#selection.square : null;
    const target = this.#inspected ?? selected;
    if (target === this.#reported) return;
    this.#reported = target;
    this.#config.onInspect?.(target);
  }

  #renderReach(): void {
    const marks = new Set<Square>();
    const { position, hoverReach } = this.#config;
    const square = this.#hover;
    if (hoverReach && !this.#secret && square !== null && !this.#selection && !this.#drag) {
      const tower = position.board[square]!;
      const piece = topOf(tower);
      if (piece) {
        for (const to of reachableSquares(position, square)) {
          if (actionsOn(position, piece, tower.length, to).length) marks.add(to);
        }
      }
    }
    for (const [sq, node] of this.#squareEls) node.classList.toggle('gg-reach', marks.has(sq));
  }

  #complete(square: Square, viaDrag: boolean): void {
    const options: ChooserOption[] = (this.#destinations().get(square) ?? []).map((move) => ({ move }));
    const target = topOf(this.#config.position.board[square]!);
    if (!viaDrag && target && target.color === this.#selectionColor(this.#selection) && this.#canSelect(target.color, 'move')) {
      options.push({ select: square });
    }
    const only = options.length === 1 ? options[0] : undefined;
    if (only && 'move' in only) {
      this.#commit(only.move, viaDrag);
    } else if (options.length > 1) {
      this.#chooser = { square, options };
      this.#render();
    }
  }

  #commit(move: Move, viaDrag: boolean): void {
    if (this.#isPremoving()) this.#setPremove(move);
    else this.#play(move, !viaDrag);
  }

  #setPremove(move: Move | null): void {
    this.#config = { ...this.#config, premove: move };
    this.#selection = null;
    this.#chooser = null;
    this.#render();
    this.#config.onPremove?.(move);
  }

  #play(move: Move, animate: boolean): void {
    const position = applyMove(this.#config.position, move);
    this.#config = { ...this.#config, position, moves: [], lastMove: move };
    this.#lastMoveKey = moveToString(move);
    this.#selection = null;
    this.#chooser = null;
    this.#inspected = null;
    this.#render();
    if (animate) this.#animate(move);
    this.#config.onMove?.(move);
  }

  #animate(move: Move): void {
    if (!this.#config.animation || move.kind !== 'move') return;
    if (this.#root.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const from = this.#squareEls.get(move.from);
    const to = this.#squareEls.get(move.to);
    const piece = to?.querySelector<HTMLElement>('.gg-piece.gg-top');
    if (!from || !to || !piece) return;
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (!dx && !dy) return;
    piece.style.transition = 'none';
    piece.style.translate = `${dx}px ${dy}px`;
    piece.style.zIndex = '10';
    void piece.offsetWidth;
    piece.style.transition = 'translate 0.18s ease-out';
    piece.style.translate = '0px 0px';
    // A redraw keeps a square whose markup did not change, so the piece must lose these styles however the move ends.
    const settle = () => {
      piece.style.zIndex = '';
      piece.style.transition = '';
    };
    piece.addEventListener('transitionend', settle, { once: true });
    piece.addEventListener('transitioncancel', settle, { once: true });
  }

  #selectedPiece(): Piece | undefined {
    const selection = this.#selection;
    if (!selection) return undefined;
    if (selection.kind === 'hand') return { role: selection.role, color: selection.color };
    return topOf(this.#config.position.board[selection.square]!);
  }

  #pieceHtml(piece: Piece, top: boolean, level = 0): string {
    const color = safeColor(piece.color);
    const flipped = color !== safeColor(this.#config.orientation) ? ' gg-flipped' : '';
    const { pieceStyle, moveGuides, pieceNames } = this.#config;
    const layout = glyphClass(pieceStyle, moveGuides);
    return `<div class="gg-piece gg-${color}${flipped}${layout ? ` ${layout}` : ''} ${top ? 'gg-top' : 'gg-under'}" style="--level:${safeInt(level)}"><span>${pieceGlyph(piece.role, pieceStyle, moveGuides, pieceNames)}</span></div>`;
  }

  /** The drop queued as a premove onto this square, if any, as the piece it will place. */
  #queuedDrop(square: Square): Piece | undefined {
    const { premove, position, movableColor } = this.#config;
    if (premove?.kind !== 'drop' || premove.to !== square) return undefined;
    const color = opposite(position.turn);
    return movableColor === color ? { role: premove.role, color } : undefined;
  }

  #towerHtml(square: Square): string {
    const tower = this.#config.position.board[square]!;
    const queued = this.#queuedDrop(square);
    if (tower.length === 0 && !queued) return '';
    const shown = queued ? [...tower, queued] : tower;
    const pieces = shown.map((piece, level) => this.#pieceHtml(piece, level === shown.length - 1, level)).join('');
    const badge = tower.length > 1 ? `<span class="gg-height">${tower.length}</span>` : '';
    const mode = this.#config.towerContents === 'corners' ? 'corners' : 'stack';
    const contents =
      this.#config.towerContents !== 'none' && tower.length > 1
        ? `<span class="gg-contents gg-contents-${mode}" aria-hidden="true">${tower
            .slice(0, -1)
            .map((piece, level) => this.#chipHtml(piece, level))
            .join('')}</span>`
        : '';
    return `<div class="gg-tower${queued ? ' gg-queued' : ''}" style="--height:${safeInt(shown.length)}">${pieces}${contents}${badge}</div>`;
  }

  /** One piece under the top, in a corner: upright, in the piece style without guides, level 0 being the base. */
  #chipHtml(piece: Piece, level: number): string {
    const { pieceStyle, pieceNames } = this.#config;
    const layout = glyphClass(pieceStyle, false);
    return `<span class="gg-chip gg-${safeColor(piece.color)}${layout ? ` ${layout}` : ''}" style="--chip:${safeInt(level)}">${pieceGlyph(piece.role, pieceStyle, false, pieceNames)}</span>`;
  }

  #squareTitle(square: Square): string {
    const tower = this.#config.position.board[square]!;
    const top = topOf(tower);
    if (!top || this.#secret) return '';
    const labels = this.#labels;
    return `${pieceName(top.role, this.#config.pieceNames)} (${colorLabel(top.color, labels)})${tower.length > 1 ? `, ${labels.tower} ${tower.length}` : ''}`;
  }

  #render(): void {
    const { position, lastMove, coordinates, coordinateStyle, orientation, premove } = this.#config;
    const dests = this.#destinations();
    const lastSquares = new Set<Square>();
    if (lastMove && lastMove.kind !== 'done') {
      lastSquares.add(lastMove.to);
      if (lastMove.kind === 'move') lastSquares.add(lastMove.from);
    }
    const premoveSquares = new Set<Square>();
    if (premove && premove.kind !== 'done') {
      premoveSquares.add(premove.to);
      if (premove.kind === 'move') premoveSquares.add(premove.from);
    }
    if (this.#check?.position !== position) {
      const square = position.phase === 'play' && isMarshalAttacked(position, position.turn) ? findMarshal(position, position.turn) : undefined;
      this.#check = { position, square };
    }
    const marshal = this.#check.square;
    const dragging = this.#drag?.ghost && this.#selection?.kind === 'square' ? this.#selection.square : undefined;
    const premoving = this.#isPremoving();
    const targets = new Set(this.#config.targets);
    const marks = new Map<Square, string>();
    for (const shape of this.#config.shapes) if (shape.kind === 'square') marks.set(shape.square, brush(shape.color));
    const drawOrigin = this.#rightDrawing ? null : this.#drawStart;
    const { pieceVisibility, peekPieces } = this.#config;
    const invisible = pieceVisibility === 'invisible';

    this.#wrap.dataset.orientation = orientation;
    this.#wrap.classList.toggle('gg-has-coords', coordinates);
    this.#wrap.classList.toggle('gg-hidden-pieces', pieceVisibility !== 'shown');
    this.#wrap.classList.toggle('gg-invisible-pieces', invisible);
    this.#wrap.classList.toggle('gg-peek', pieceVisibility !== 'shown' && peekPieces);
    for (const [square, node] of this.#squareEls) {
      // On an invisible board no mark may tell an occupied square from an empty one.
      const occupied = !invisible && position.board[square]!.length > 0;
      const classes = ['gg-sq'];
      if (lastSquares.has(square)) classes.push('gg-last');
      if (premoveSquares.has(square)) classes.push('gg-premove');
      if (this.#selection?.kind === 'square' && this.#selection.square === square) classes.push('gg-selected');
      const destMoves = dests.get(square);
      if (destMoves) {
        classes.push(occupied ? 'gg-dest-occupied' : 'gg-dest');
        if (occupied && capturesDirectly(destMoves)) classes.push('gg-dest-capture');
        if (premoving) classes.push('gg-pre');
      }
      if (marshal === square && !invisible) classes.push('gg-check');
      if (dragging === square) classes.push('gg-drag-origin');
      if (targets.has(square)) classes.push('gg-target');
      if (drawOrigin === square) classes.push('gg-draw-origin');
      const className = classes.join(' ');
      if (node.className !== className) node.className = className;
      const mark = marks.get(square);
      this.#write(
        node,
        (mark ? `<span class="gg-mark gg-brush-${mark}" aria-hidden="true"></span>` : '') + this.#towerHtml(square) + (targets.has(square) ? GOAL_STAR : ''),
      );
      const title = this.#squareTitle(square);
      if (node.title !== title) node.title = title;
    }

    const { columns, rows } = coordinateLabels(orientation, coordinateStyle);
    this.#write(this.#columns, coordinates ? columns.map((c) => `<span>${escapeHtml(c)}</span>`).join('') : '');
    this.#write(this.#rows, coordinates ? rows.map((r) => `<span>${escapeHtml(r)}</span>`).join('') : '');
    this.#renderHand('bottom', orientation);
    this.#renderHand('top', opposite(orientation));
    this.#renderShapes();
    this.#renderChooser();
    this.#renderInspector();
  }

  #arrowSvg(from: Square, to: Square, color: string, extra = ''): string {
    const a = this.#anchor(from);
    const b = this.#anchor(to);
    const x1 = a.column + 0.5;
    const y1 = a.row + 0.5;
    const length = Math.hypot(b.column - a.column, b.row - a.row);
    const dx = (b.column - a.column) / length;
    const dy = (b.row - a.row) / length;
    const tipX = b.column + 0.5 - dx * 0.12;
    const tipY = b.row + 0.5 - dy * 0.12;
    const head = 0.42;
    const half = 0.27;
    const baseX = tipX - dx * head;
    const baseY = tipY - dy * head;
    const n = (value: number) => value.toFixed(3);
    const points = [
      [tipX, tipY],
      [baseX - dy * half, baseY + dx * half],
      [baseX + dy * half, baseY - dx * half],
    ]
      .map(([x, y]) => `${n(x!)},${n(y!)}`)
      .join(' ');
    return `<g class="gg-arrow gg-brush-${brush(color)}${extra}"><line x1="${n(x1)}" y1="${n(y1)}" x2="${n(baseX + dx * 0.05)}" y2="${n(baseY + dy * 0.05)}"/><polygon points="${points}"/></g>`;
  }

  #renderShapes(): void {
    const arrows = this.#config.shapes
      .filter((shape): shape is Extract<Shape, { kind: 'arrow' }> => shape.kind === 'arrow' && shape.from !== shape.to)
      .map((shape) => this.#arrowSvg(shape.from, shape.to, shape.color));
    const start = this.#drawStart;
    const end = this.#drawEnd;
    if (this.#rightDrawing && start !== null && end !== null && end !== start) {
      arrows.push(this.#arrowSvg(start, end, this.#brush ?? this.#config.drawColor, ' gg-preview'));
    }
    this.#write(this.#shapesEl, arrows.join(''));
  }

  #renderHand(slot: 'top' | 'bottom', color: Color): void {
    const hand = this.#config.position.hands[color];
    const selection = this.#selection;
    const active = this.#canSelect(color, 'drop');
    const labels = this.#labels;
    const node = this.#hands[slot];
    node.dataset.color = color;
    node.classList.toggle('gg-hand-active', active);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', `${labels.hand} (${colorLabel(color, labels)})`);
    this.#write(
      node,
      ROLES.filter((role) => hand[role] > 0)
        .map((role) => {
          const selected = selection?.kind === 'hand' && selection.color === color && selection.role === role ? ' gg-selected' : '';
          const count = hand[role] > 1 ? `<span class="gg-count">${hand[role]}</span>` : '';
          const title = escapeHtml(pieceName(role, this.#config.pieceNames));
          return `<div class="gg-hand-piece${selected}" data-color="${safeColor(color)}" data-role="${role}" title="${title}">${this.#pieceHtml({ role, color }, true)}${count}</div>`;
        })
        .join(''),
    );
  }

  /** Writes markup into a node only when it differs from what was written there last. */
  #write(node: Element, html: string): void {
    if (this.#written.get(node) === html) return;
    node.innerHTML = html;
    this.#written.set(node, html);
  }

  #anchor(square: Square): { column: number; row: number } {
    const index = visualSquares(this.#config.orientation).indexOf(square);
    return { column: index % 9, row: Math.floor(index / 9) };
  }

  #renderChooser(): void {
    const chooser = this.#chooser;
    const node = this.#chooserEl;
    if (!chooser) {
      node.hidden = true;
      this.#write(node, '');
      return;
    }
    const labels = this.#labels;
    const tower = this.#config.position.board[chooser.square]!;
    // With partial betrayal (a casual option) one square can offer several, so each names the pieces it turns.
    const betrayals = chooser.options.filter((option) => !('select' in option) && option.move.kind !== 'done' && option.move.betray?.length).length;
    const describe = (option: ChooserOption): [string, string] => {
      if ('select' in option) return ['選', labels.select];
      const move = option.move;
      if (move.kind === 'done') return ['', ''];
      if (move.betray?.length) {
        if (betrayals < 2) return ['返', labels.betray];
        const names = move.betray.map((level) => (this.#secret ? `${labels.level} ${level + 1}` : pieceName(tower[level]!.role, this.#config.pieceNames)));
        return ['返', `${labels.betray}: ${names.join(' + ')}`];
      }
      if (move.kind === 'drop') return ['新', labels.drop];
      return move.action === 'capture' ? ['取', labels.capture] : ['付', labels.stack];
    };
    this.#write(
      node,
      chooser.options
        .map((option, index) => {
          const [kanji, text] = describe(option);
          return `<button type="button" data-option="${index}"><b>${kanji}</b>${escapeHtml(text)}</button>`;
        })
        .join(''),
    );
    const { column, row } = this.#anchor(chooser.square);
    node.style.top = `${((row >= 6 ? row : row + 1) * 100) / 9}%`;
    node.classList.toggle('gg-above', row >= 6);
    node.hidden = false;
    // Centered on the square, but never past the edges of the board, which on a phone are the edges of the screen.
    const width = node.offsetWidth / (this.#board.offsetWidth || 1);
    node.style.left = `${Math.max(0, Math.min(1 - width, (column + 0.5) / 9 - width / 2)) * 100}%`;
  }

  #renderInspector(): void {
    this.#notifyInspect();
    this.#renderReach();
    const selected = this.#config.inspectSelection && this.#selection?.kind === 'square' ? this.#selection.square : null;
    const square = this.#chooser || this.#drag?.ghost ? null : (this.#inspected ?? selected);
    const tower = square === null ? [] : this.#config.position.board[square]!;
    const node = this.#inspectorEl;
    if (!this.#config.inspector || this.#secret || square === null || tower.length < 2) {
      node.hidden = true;
      node.innerHTML = '';
      return;
    }
    const labels = this.#labels;
    const items = [...tower]
      .map((piece, level) => ({ piece, level }))
      .reverse()
      .map(
        ({ piece, level }) =>
          `<li>${this.#pieceHtml(piece, true)}<span class="gg-name">${escapeHtml(pieceName(piece.role, this.#config.pieceNames))}</span><span class="gg-level">${escapeHtml(labels.level)} ${level + 1}</span></li>`,
      )
      .join('');
    node.innerHTML = `<div class="gg-inspector-title">${escapeHtml(labels.tower)} (${tower.length})</div><ol>${items}</ol>`;
    node.hidden = false;
    // Measured from the corner, where the edge of the board does not squeeze it.
    node.style.left = '0';
    // In the 3D view the squares are wider than they are tall.
    const [across, down] = [this.#board.offsetWidth / 9 || 1, this.#board.offsetHeight / 9 || 1];
    const destinations = square === selected ? [...this.#destinations()] : [];
    const { x, y } = balloonPlace(
      this.#anchor(square),
      { width: node.offsetWidth / across, height: node.offsetHeight / down },
      destinations.map(([to, moves]) => ({ ...this.#anchor(to), capture: moves.some((move) => move.kind === 'move' && move.action === 'capture') })),
    );
    node.style.left = `${(x * 100) / 9}%`;
    node.style.top = `${(y * 100) / 9}%`;
  }
}
