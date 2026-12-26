import type { Desk } from './desk';
import { isIPad } from '../ui/keys';
import { ZOOM_MAX, ZOOM_MIN } from './camera.svelte';
import { Cell } from './cell';
import { clamp, distance } from './geometry';
import type { Toolbox } from './tools';
import {
  NOTHING,
  slopOf,
  underOf,
  type PointerKind,
  type Press,
  type Sample,
  type Tool,
  type Under
} from './tools/tool';
import type { Point } from './types';
import { isTyping } from './typing';

/** Inside objects, these take the pointer for themselves. */
const HANDS_OFF = '[data-grab], button, input, select, textarea, a[href]';
/** While one is inside an object, these are still a hold on the whole of it. */
const BODY = '[data-body]';
/** And these all fingers: a second one on them is not the beginning of a pinch on the board. */
const ALL_FINGERS = '[data-fingers="all"]';

const PENCIL_KEY = 'math-playground:pencil';

/** Two clicks this close in time are a double click (ms). */
const DOUBLE = 380;
/** A finger held still this long opens the menu (ms). */
const LONG = 500;
/** Fingers that come and go within this time are a tap (ms). */
const TAP = 280;
/** Touches this soon after the pencil are the hand that holds it (ms). */
const PALM = 160;
/** Contacts larger than this are not a fingertip, in CSS pixels. */
const FAT = 58;

type Role =
  /** Drives the active tool. */
  | 'tool'
  | 'pan'
  /** One of the two fingers of a pinch. */
  | 'pinch'
  /** On something inside an object that deals with it, unless a second finger joins. */
  | 'theirs'
  /** A palm, or a finger that has already done its work. */
  | 'ignored';

interface Contact {
  id: number;
  kind: PointerKind;
  role: Role;
  start: Point;
  now: Point;
  since: number;
  /** Went further than a tap would. */
  moved: boolean;
  /** What it came down on. */
  target: EventTarget | null;
  /** Ignored palm contact so it never blocks two-finger undo / pinch. */
  palm?: boolean;
}

export interface InputHooks {
  /** Right click or long press. */
  menu(at: Point, on: Under): void;
  /** A click or a tap while the board is only looked at. */
  tap(at: Point, on: Under, kind: PointerKind): void;
  undo(): void;
  redo(): void;
}

/**
 * Everything that comes from mouse, pencil, fingers and wheel. Decides whether it moves the
 * camera or is meant for the active tool, and tells palms from fingers. Moves meant for a tool
 * pile up until the next frame calls `pass`, so that what they change is painted in that frame.
 */
export class Input {
  readonly #contacts = new Map<number, Contact>();
  #tool: Tool | null = null;
  /** The last that was heard of the pointer that drives the tool. */
  #latest: PointerEvent | null = null;
  /** Moves that have not been passed on yet. */
  #waiting: { event: PointerEvent; samples: Sample[]; ahead: Point[] } | null = null;
  #down: { on: Under; clicks: number } = { on: NOTHING, clicks: 1 };
  #lastClick = { at: { x: 0, y: 0 }, time: -Infinity, clicks: 0, kind: 'mouse' as PointerKind };
  #long: ReturnType<typeof setTimeout> | undefined;

  /** A pencil has been used on this device: from then on fingers do not draw. */
  #pencil = false;
  #pencilAt = -Infinity;
  /** The fingers that are part of one touch, for taps. */
  #touch = { most: 0, since: 0, moved: false };
  #pinch: { ids: [number, number]; apart: number; under: Point; z: number; far: boolean } | null =
    null;
  /** A finger of the pinch has moved, and the camera has not followed yet. */
  #pinched = false;
  readonly #space = new Cell(false);
  /** Something in an object is being told that its finger is gone. */
  #calling = false;
  /** Where the mouse is over the board, or null when it is somewhere else. */
  #mouse: Point | null = null;

  /** Movement still owed to the camera by a wheel that turns in coarse steps. */
  #owed = { x: 0, y: 0, zoom: 0, at: { x: 0, y: 0 } };
  #gliding = false;
  /** Recent positions of a panning finger, for letting go with a swing. */
  #trail: { at: Point; time: number }[] = [];
  #swing = 0;

  readonly #stop = new AbortController();

  constructor(
    readonly root: HTMLElement,
    readonly desk: Desk,
    readonly tools: Toolbox,
    readonly hooks: InputHooks
  ) {
    try {
      this.#pencil = isIPad() || localStorage.getItem(PENCIL_KEY) === '1';
    } catch {
      this.#pencil = isIPad();
    }
    const { signal } = this.#stop;
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      run: (e: HTMLElementEventMap[K]) => void,
      passive = false
    ) => root.addEventListener(type, run, { signal, passive });

    on('pointerdown', (e) => this.#press(e));
    on('pointermove', (e) => this.#moveOn(e));
    on('pointerup', (e) => this.#lift(e, false));
    on('pointercancel', (e) => {
      if (!this.#calling) this.#lift(e, true);
    });
    on('pointerleave', (e) => {
      this.#mouse = null;
      if (this.#contacts.size === 0) this.#hover(null, e);
    });
    on('wheel', (e) => this.#wheel(e));
    on('contextmenu', (e) => {
      if (isTyping(e.target)) return;
      e.preventDefault();
      // fingers and pencils get their menu from the long press
      if (e.pointerType === 'touch' || e.pointerType === 'pen' || this.desk.board.still) return;
      this.hooks.menu(this.#point(e), underOf(e.composedPath()));
    });
    on('dragstart', (e) => {
      if (!isTyping(e.target)) e.preventDefault();
    });
    // iPadOS turns pencil strokes near text fields into typing, and pages into rubber, unless told
    on('touchmove', (e) => {
      if (e.cancelable && !this.#isInside(underOf(e.composedPath()))) e.preventDefault();
    });

    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      root.addEventListener(type, (e) => this.#macPinch(e as SafariGesture), { signal });
    }
    window.addEventListener('keydown', (e) => this.#key(e, true), { signal });
    window.addEventListener('keyup', (e) => this.#key(e, false), { signal });
    window.addEventListener('blur', () => this.#letGo(), { signal });
  }

  destroy(): void {
    this.#stop.abort();
    this.#letGo();
  }

  /** The tool the pointer is driving right now, or the one it would drive. */
  get tool(): Tool {
    return this.#tool ?? this.tools.get(this.desk.board.tool);
  }

  /** True while a tool is being used. */
  get busy(): boolean {
    return this.#tool !== null;
  }

  /** Drops whatever the pointer is doing, as if it had never started. False if it did nothing. */
  cancel(): boolean {
    if (!this.#tool) return false;
    this.#cancelTool();
    for (const c of this.#contacts.values()) if (c.role === 'tool') c.role = 'ignored';
    return true;
  }

  /** Where the mouse is on the board (screen), or null when it is not on it. */
  get mouse(): Point | null {
    return this.#mouse;
  }

  get cursor(): string {
    const panning = [...this.#contacts.values()].some((c) => c.role === 'pan');
    if (panning) return 'grabbing';
    if (this.pans || this.desk.board.still) return 'grab';
    return this.tool.cursor;
  }

  /** The space bar is down: the mouse moves the board, whatever is under it. Reactive. */
  get pans(): boolean {
    return this.#space.get();
  }

  // ——— pressing ———

  #press(e: PointerEvent): void {
    this.#swing++;
    const kind = kindOf(e);
    const at = this.#point(e);
    const path = e.composedPath();
    const on = underOf(path);
    const now = timeOf(e);

    // the right button opens the menu, and the ones at the side belong to the browser
    if (kind === 'mouse' && e.button > 1) return;
    const pans = e.button === 1 || (kind === 'mouse' && this.pans) || this.desk.board.still;
    if (matches(path, BODY) && this.#isInside(on)) this.desk.board.leave();
    if (!pans && this.#handsOff(path, on)) {
      this.#lastClick.time = -Infinity;
      if (kind !== 'touch' || matches(path, ALL_FINGERS) || this.#isPalm(e, now)) return;
      const fingers = this.#fingers();
      this.#contacts.set(e.pointerId, contact(e, kind, 'theirs', at, now));
      if (fingers.length === 0) this.#touch = { most: 1, since: now, moved: true };
      else if (fingers.length === 1) {
        // what is under the second finger never hears of it
        e.stopPropagation();
        this.#startPinch(fingers[0], this.#contacts.get(e.pointerId)!);
      }
      return;
    }

    if (kind === 'pen') {
      this.#seePencil();
      this.#pencilAt = now;
      this.#dropPalms(now);
    }
    if (kind === 'touch' && this.#isPalm(e, now)) {
      const palm = contact(e, kind, 'ignored', at, now);
      palm.palm = true;
      this.#contacts.set(e.pointerId, palm);
      return;
    }

    try {
      this.root.setPointerCapture(e.pointerId);
    } catch {
      // it is gone already; its end arrives here all the same
    }
    // keeps the browser from selecting, dragging, or moving the focus while something is drawn
    if (!isTyping(e.target)) e.preventDefault();
    const typing = document.activeElement;
    if (typing instanceof HTMLElement && typing !== document.body) typing.blur();

    const c = contact(e, kind, 'ignored', at, now);
    this.#contacts.set(e.pointerId, c);
    if (kind === 'touch') {
      const fingers = this.#fingers();
      if (fingers.length === 1) this.#touch = { most: 1, since: now, moved: false };
      this.#touch.most = Math.max(this.#touch.most, fingers.length);
      if (fingers.length === 2) {
        this.#startPinch(fingers[0], fingers[1]);
        return;
      }
      if (fingers.length > 2) {
        this.#pinch = null;
        for (const f of fingers) f.role = 'ignored';
        return;
      }
    }

    if (pans || this.#panWith(kind, at)) c.role = 'pan';
    else if (this.#tool) return;
    else {
      c.role = 'tool';
      const { board } = this.desk;
      const drawing = board.tool === 'pen' || board.tool === 'marker';
      // the other end of the pencil, or its side button
      const erase = kind === 'pen' && drawing && (e.button === 5 || (e.buttons & 34) !== 0);
      this.#tool = this.tools.get(erase ? 'eraser' : board.tool);
      this.#latest = e;
      this.#down = { on, clicks: this.#countClick(at, kind, now) };
      this.#tool.down(this.#pressOf(e, [this.#sample(e)], []));
    }
    if (c.role === 'pan') this.#trail = [{ at, time: now }];
    clearTimeout(this.#long);
    const holds = kind === 'touch' || (kind === 'pen' && this.desk.board.tool === 'select');
    if (holds && !this.desk.board.still) {
      this.#long = setTimeout(() => this.#holdOn(c, on), LONG);
    }
    this.#showCursor();
  }

  /** What one finger, the hand tool and the like do: move the paper. */
  #panWith(kind: PointerKind, at: Point): boolean {
    const { board } = this.desk;
    if (board.tool === 'hand') return true;
    if (kind !== 'touch' || !this.#pencil) return false;
    // with a pencil around, fingers move the paper, but what is selected can still be dragged
    if (board.tool !== 'select') return !board.tool.startsWith('place:');
    const p = board.camera.toBoard(at);
    const slack = 14 / board.camera.z;
    return !board.selection.some((id) => {
      const o = board.objects.get(id);
      return (
        o !== undefined &&
        p.x > o.x - slack &&
        p.x < o.x + o.w + slack &&
        p.y > o.y - slack &&
        p.y < o.y + o.h + slack
      );
    });
  }

  #countClick(at: Point, kind: PointerKind, now: number): number {
    const last = this.#lastClick;
    const near = distance(at, last.at) < (kind === 'mouse' ? 6 : 26);
    const again = now - last.time < DOUBLE && near && kind === last.kind;
    return again ? last.clicks + 1 : 1;
  }

  // ——— moving ———

  #moveOn(e: PointerEvent): void {
    const at = this.#point(e);
    if (e.pointerType === 'mouse') this.#mouse = at;
    const c = this.#contacts.get(e.pointerId);
    if (!c) {
      if (kindOf(e) === 'pen') this.#pencilAt = timeOf(e);
      if (e.buttons === 0 && this.#contacts.size === 0) this.#hover(at, e);
      return;
    }
    if (c.kind === 'pen') this.#pencilAt = timeOf(e);
    const before = c.now;
    c.now = at;
    if (!c.moved && distance(at, c.start) > Math.max(slopOf(c.kind), 6)) {
      c.moved = true;
      clearTimeout(this.#long);
      if (c.kind === 'touch' && c.role !== 'ignored') this.#touch.moved = true;
    }
    if (c.role === 'pan') {
      // a finger that only taps should not make the paper twitch
      if (c.kind === 'touch' && !c.moved) c.now = before;
      else {
        this.desk.board.camera.panBy(at.x - before.x, at.y - before.y);
        this.#trail.push({ at, time: timeOf(e) });
        if (this.#trail.length > 8) this.#trail.shift();
      }
    } else if (c.role === 'pinch') {
      if (c.moved || this.#pinchMoved()) this.#beginPinch();
      // the two fingers are heard one after the other, but only make sense together
      this.#pinched = true;
      this.desk.ask();
    } else if (c.role === 'tool' && this.#tool) {
      this.#latest = e;
      const samples = (e.getCoalescedEvents?.() ?? []).map((s) => this.#sample(s));
      if (samples.length === 0) samples.push(this.#sample(e));
      const ahead = (e.getPredictedEvents?.() ?? []).map((s) => this.#sample(s));
      if (this.#waiting) {
        this.#waiting.samples.push(...samples);
        this.#waiting.event = e;
        this.#waiting.ahead = ahead;
      } else this.#waiting = { event: e, samples, ahead };
      this.desk.ask();
    }
  }

  /**
   * Follows the pinch and hands the moves that have piled up to the tool. Called at the start of
   * every frame.
   */
  pass(): void {
    this.#movePinch();
    const waiting = this.#waiting;
    this.#waiting = null;
    if (!waiting || !this.#tool) return;
    this.#tool.move(this.#pressOf(waiting.event, waiting.samples, waiting.ahead));
  }

  #hover(at: Point | null, e: PointerEvent): void {
    const tool = this.tools.get(this.desk.board.tool);
    if (at && this.pans) tool.hover?.(null);
    else {
      this.#down = { on: underOf(e.composedPath()), clicks: 1 };
      tool.hover?.(at && this.#pressOf(e, [], []));
    }
    this.#showCursor();
  }

  // ——— letting go ———

  #lift(e: PointerEvent, cancelled: boolean): void {
    const c = this.#contacts.get(e.pointerId);
    if (!c) return;
    const now = timeOf(e);
    // a pointer that was taken away does not say where it was
    if (!cancelled) c.now = this.#point(e);
    // as long as both fingers are there to be asked
    this.#movePinch();
    this.#contacts.delete(e.pointerId);
    clearTimeout(this.#long);
    if (c.kind === 'pen') this.#pencilAt = now;

    if (c.role === 'tool' && this.#tool) {
      // a finger is taken away for a gesture of the system, a pencil in the middle of writing
      if (cancelled && c.kind === 'touch') this.#cancelTool();
      else if (cancelled) this.#endTool();
      else {
        this.pass();
        const { clicks } = this.#down;
        const click = !c.moved;
        this.#lastClick = { at: c.now, time: click ? now : -Infinity, clicks, kind: c.kind };
        const tool = this.#tool;
        this.#tool = null;
        tool.up(this.#pressOf(e, [this.#sample(e)], []));
      }
    } else if (c.role === 'pan') {
      if (c.kind === 'touch') this.#letSwing(now);
      const alone = c.kind !== 'touch' || this.#touch.most === 1;
      const isTap = !cancelled && !c.moved && alone && e.button === 0 && now - c.since < LONG;
      if (isTap && this.desk.board.still) this.hooks.tap(c.now, underOf(e.composedPath()), c.kind);
    } else if (c.role === 'pinch') this.#endPinch(now);

    if (c.kind === 'touch' && this.#fingers().length === 0) {
      const { most, since, moved } = this.#touch;
      if (!cancelled && !moved && now - since < TAP && most > 1) {
        if (most === 2) this.hooks.undo();
        else if (most === 3) this.hooks.redo();
      }
      // a tap with one panning finger selects, like a click would
      if (!cancelled && c.role === 'pan' && !c.moved && most === 1) this.#tapWith(e, c, now);
    }
    this.#showCursor();
  }

  /** One finger pans once there is a pencil, but it can still point at things. */
  #tapWith(e: PointerEvent, c: Contact, now: number): void {
    const { board } = this.desk;
    if (board.tool !== 'select' || board.still || now - c.since > LONG) return;
    const tool = this.tools.get('select');
    const clicks = this.#countClick(c.now, c.kind, now);
    this.#down = { on: underOf(e.composedPath()), clicks };
    this.#lastClick = { at: c.now, time: now, clicks, kind: c.kind };
    const press = this.#pressOf(e, [this.#sample(e)], []);
    tool.down(press);
    tool.up(press);
  }

  #cancelTool(): void {
    const tool = this.#tool;
    this.#tool = null;
    this.#waiting = null;
    tool?.cancel();
  }

  /** Lets go where the pointer was last seen. */
  #endTool(): void {
    this.pass();
    const tool = this.#tool;
    this.#tool = null;
    if (tool && this.#latest) tool.up(this.#pressOf(this.#latest, [], []));
  }

  /** The window lost the pointer. What was being done ends here, and stays. */
  #letGo(): void {
    clearTimeout(this.#long);
    this.#space.set(false);
    this.#endTool();
    this.#contacts.clear();
    this.#pinch = null;
    this.#showCursor();
  }

  // ——— long press ———

  #holdOn(c: Contact, on: Under): void {
    if (c.moved || !this.#contacts.has(c.id) || this.#fingers().length > 1) return;
    const { board } = this.desk;
    if (c.kind === 'touch' && board.tool !== 'select' && board.tool !== 'hand' && !this.#pencil) return;
    if (this.#tool) this.#cancelTool();
    c.role = 'ignored';
    this.#touch.moved = true;
    navigator.vibrate?.(8);
    this.hooks.menu(c.now, on);
  }

  // ——— palms ———

  #seePencil(): void {
    if (this.#pencil) return;
    this.#pencil = true;
    try {
      localStorage.setItem(PENCIL_KEY, '1');
    } catch {
      // storage is off: known until the page is closed
    }
  }

  #isPalm(e: PointerEvent, now: number): boolean {
    if (!this.#pencil) return false;
    const writing = [...this.#contacts.values()].some((c) => c.kind === 'pen');
    return writing || now - this.#pencilAt < PALM || Math.max(e.width, e.height) > FAT;
  }

  /** The hand lands a moment before the pencil. What it did in that moment is taken back. */
  #dropPalms(now: number): void {
    let recent = false;
    for (const c of this.#contacts.values()) {
      if (c.kind !== 'touch') continue;
      if (now - c.since < PALM && c.role !== 'ignored') recent = true;
      if (c.role === 'tool') this.#cancelTool();
      c.role = 'ignored';
      c.palm = true;
    }
    if (recent && this.#trail.length > 0) {
      const from = this.#trail[0].at;
      const to = this.#trail[this.#trail.length - 1].at;
      this.desk.board.camera.panBy(from.x - to.x, from.y - to.y);
    }
    this.#trail = [];
    this.#pinch = null;
    this.#touch.moved = true;
    clearTimeout(this.#long);
  }

  // ——— two fingers ———

  #fingers(): Contact[] {
    return [...this.#contacts.values()].filter((c) => c.kind === 'touch' && !c.palm);
  }

  #pinchMoved(): boolean {
    const pinch = this.#pinch;
    if (!pinch || pinch.far) return false;
    const [a, b] = pinch.ids.map((id) => this.#contacts.get(id));
    if (!a || !b) return false;
    return (
      Math.abs(distance(a.now, b.now) - pinch.apart) > 4 ||
      distance(a.now, a.start) > 4 ||
      distance(b.now, b.start) > 4
    );
  }

  #startPinch(a: Contact, b: Contact): void {
    clearTimeout(this.#long);
    // a finger that is dragging something in an object goes on doing that
    if (a.role === 'theirs' && a.moved) {
      b.role = 'ignored';
      return;
    }
    for (const c of [a, b]) if (c.role === 'theirs') this.#callOff(c);
    // the first finger may have begun something before the second came down
    if (this.#tool) this.#cancelTool();
    a.role = 'pinch';
    b.role = 'pinch';
    this.#pinched = false;
    const middle = between(a.now, b.now);
    this.#pinch = {
      ids: [a.id, b.id],
      apart: Math.max(distance(a.now, b.now), 1),
      under: this.desk.board.camera.toBoard(middle),
      z: this.desk.board.camera.z,
      far: false
    };
    this.#showCursor();
  }

  /** What a finger has begun inside an object is over: it belongs to something else now. */
  #callOff({ id: pointerId, target }: Contact): void {
    this.#calling = true;
    const how = { pointerId, pointerType: 'touch', bubbles: true, composed: true };
    target?.dispatchEvent(new PointerEvent('pointercancel', how));
    this.#calling = false;
  }

  /**
   * It is clear now that this is no two-finger tap. What counts is where the fingers are at this
   * very moment: the next frame may be a long time away.
   */
  #beginPinch(): void {
    const pinch = this.#pinch;
    if (!pinch || pinch.far) return;
    const [a, b] = pinch.ids.map((id) => this.#contacts.get(id));
    if (!a || !b) return;
    pinch.far = true;
    pinch.apart = Math.max(distance(a.now, b.now), 1);
    pinch.under = this.desk.board.camera.toBoard(between(a.now, b.now));
  }

  #movePinch(): void {
    const pinch = this.#pinch;
    if (!pinch?.far || !this.#pinched) return;
    this.#pinched = false;
    const [a, b] = pinch.ids.map((id) => this.#contacts.get(id));
    if (!a || !b) return;
    const { camera } = this.desk.board;
    const middle = between(a.now, b.now);
    const z = clamp((pinch.z * distance(a.now, b.now)) / pinch.apart, ZOOM_MIN, ZOOM_MAX);
    camera.set({ x: pinch.under.x - middle.x / z, y: pinch.under.y - middle.y / z, z });
  }

  #endPinch(now: number): void {
    this.#pinch = null;
    const [left] = this.#fingers().filter((c) => c.role === 'pinch');
    if (!left) return;
    // the finger that stays goes on moving the paper from where it is
    left.role = 'pan';
    left.moved = true;
    this.#trail = [{ at: left.now, time: now }];
  }

  /** A trackpad pinch in Safari on a Mac. On an iPad the fingers have already done it. */
  #macPinch(e: SafariGesture): void {
    e.preventDefault();
    if (this.#contacts.size > 0) return;
    const { camera } = this.desk.board;
    if (e.type === 'gesturestart') this.#pinchFrom = camera.z;
    else if (e.type === 'gesturechange') {
      camera.zoomTo(this.#pinchFrom * e.scale, this.#pointAt(e.clientX, e.clientY));
    }
  }
  #pinchFrom = 1;

  // ——— the wheel ———

  #wheel(e: WheelEvent): void {
    // an object that is being worked on from inside may have used it for its own view
    if (e.defaultPrevented) return;
    e.preventDefault();
    this.#swing++;
    const { camera } = this.desk.board;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? camera.screen.h : 1;
    let dx = e.deltaX * unit;
    let dy = e.deltaY * unit;
    const at = this.#point(e);
    // a mouse wheel turns in steps, a trackpad flows
    const coarse = e.deltaMode !== 0 || (Math.abs(dy) >= 60 && dx === 0) || Math.abs(dx) >= 60;
    if (e.ctrlKey || e.metaKey) {
      if (coarse) {
        this.#owed.zoom -= clamp(dy, -140, 140) * 0.0022;
        this.#owed.at = at;
        this.#glide();
      } else camera.zoomTo(camera.z * Math.exp(-dy * 0.01), at);
      return;
    }
    if (e.shiftKey && dx === 0) [dx, dy] = [dy, 0];
    if (coarse) {
      this.#owed.x -= dx;
      this.#owed.y -= dy;
      this.#glide();
    } else camera.panBy(-dx, -dy);
  }

  /** Pays out what is owed over a few frames instead of all at once. */
  #glide(): void {
    if (this.#gliding) return;
    this.#gliding = true;
    const { flights } = this.desk.board.camera;
    const step = () => {
      const { camera } = this.desk.board;
      const owed = this.#owed;
      if (camera.flights !== flights) {
        // a shortcut or a button took the camera somewhere else meanwhile
        this.#gliding = false;
        this.#owed = { x: 0, y: 0, zoom: 0, at: owed.at };
        return;
      }
      const part = 0.32;
      const [x, y, zoom] = [owed.x * part, owed.y * part, owed.zoom * part];
      owed.x -= x;
      owed.y -= y;
      owed.zoom -= zoom;
      if (x || y) camera.panBy(x, y);
      if (zoom) camera.zoomTo(camera.z * Math.exp(zoom), owed.at);
      if (Math.abs(owed.x) + Math.abs(owed.y) < 0.5 && Math.abs(owed.zoom) < 0.002) {
        this.#gliding = false;
        this.#owed = { x: 0, y: 0, zoom: 0, at: owed.at };
      } else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** The paper keeps moving for a moment after a quick flick. */
  #letSwing(now: number): void {
    const trail = this.#trail.filter((t) => now - t.time < 90);
    this.#trail = [];
    if (trail.length < 2) return;
    const a = trail[0];
    const b = trail[trail.length - 1];
    const time = Math.max(b.time - a.time, 8);
    let vx = (b.at.x - a.at.x) / time;
    let vy = (b.at.y - a.at.y) / time;
    if (Math.hypot(vx, vy) < 0.25) return;
    const swing = ++this.#swing;
    let last = now;
    const step = (time: number) => {
      if (swing !== this.#swing) return;
      const dt = clamp(time - last, 1, 40);
      last = time;
      this.desk.board.camera.panBy(vx * dt, vy * dt);
      const slower = Math.exp(-dt / 260);
      vx *= slower;
      vy *= slower;
      if (Math.hypot(vx, vy) > 0.02) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ——— the space bar ———

  #key(e: KeyboardEvent, down: boolean): void {
    if (e.code !== 'Space' || isTyping(e.target)) return;
    const target = e.target as Element | null;
    if (target?.closest?.('button, a, summary, [role=button], [role=menuitem]')) return;
    e.preventDefault();
    if (this.pans === down) return;
    this.#space.set(down);
    this.#showCursor();
  }

  // ——— helpers ———

  #showCursor(): void {
    const cursor = this.cursor;
    if (this.root.style.cursor !== cursor) this.root.style.cursor = cursor;
  }

  /** Reads the cursor of the active tool again. */
  refresh(): void {
    this.#showCursor();
  }

  #isInside({ object }: Under): boolean {
    const { inside } = this.desk.board;
    return inside !== null && object === inside;
  }

  /** Whether something on the way of an event deals with the pointer by itself. */
  #handsOff(path: readonly EventTarget[], on: Under): boolean {
    if (this.desk.board.tool !== 'select') return false;
    return this.#isInside(on) || matches(path, HANDS_OFF);
  }

  #point(e: MouseEvent): Point {
    return this.#pointAt(e.clientX, e.clientY);
  }

  #pointAt(x: number, y: number): Point {
    // the board fills the window from its corner; reading the layout here would be a waste
    return { x, y };
  }

  #sample(e: PointerEvent): Sample {
    const at = this.desk.board.camera.toBoard(this.#point(e));
    return { ...at, pressure: e.pointerType === 'mouse' ? 0.5 : e.pressure || 0.5 };
  }

  #pressOf(e: PointerEvent, samples: readonly Sample[], ahead: readonly Point[]): Press {
    const screen = this.#point(e);
    return {
      at: this.desk.board.camera.toBoard(screen),
      screen,
      kind: kindOf(e),
      samples,
      ahead,
      clicks: this.#down.clicks,
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.ctrlKey || e.metaKey,
      on: this.#down.on
    };
  }
}

interface SafariGesture extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

const kindOf = (e: PointerEvent): PointerKind =>
  e.pointerType === 'pen' ? 'pen' : e.pointerType === 'touch' ? 'touch' : 'mouse';

/**
 * When something has happened. A busy page hears of it a while later, and then two quick clicks are
 * still a double click, and two slow ones that come at once are none.
 */
function timeOf(e: Event): number {
  const now = performance.now();
  return e.timeStamp > 0 && e.timeStamp < now ? e.timeStamp : now;
}

const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Whether anything on the way of an event is one of these. */
const matches = (path: readonly EventTarget[], selector: string): boolean =>
  path.some((e) => e instanceof Element && e.matches(selector));

const contact = (
  { pointerId: id, target }: PointerEvent,
  kind: PointerKind,
  role: Role,
  at: Point,
  since: number
): Contact => ({ id, kind, role, start: at, now: at, since, moved: false, target });
