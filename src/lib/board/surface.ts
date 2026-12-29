import { flushSync } from 'svelte';
import { theme, type Colors } from '../theme/theme.svelte';
import { Cell } from './cell';
import type { Desk } from './desk';
import { InkLayer } from './ink-layer';
import { Input } from './input';
import type { Mounter } from './mounter';
import { paintSelection } from './overlay';
import { PaperLayer } from './paper';
import { Slide } from './slide';
import type { BoardStore } from './store.svelte';
import { Toolbox } from './tools';
import { SelectTool } from './tools/select';
import type { Under } from './tools/tool';
import type { BoardObject, InkObject, Point } from './types';

/** The elements a board is made of, back to front. */
export interface Sheets {
  root: HTMLElement;
  paper: HTMLCanvasElement;
  world: HTMLElement;
  marker: HTMLCanvasElement;
  ink: HTMLCanvasElement;
  over: HTMLCanvasElement;
}

export interface SurfaceHooks {
  /** A menu was asked for. What it is about has been selected already. */
  menu(at: Point): void;
}

/** More canvas pixels per CSS pixel than this cost a lot and show nothing. */
const SHARPEST = 3;

/**
 * The board on screen: one loop that, at most once per frame, passes on what the pointer did,
 * updates the page, and paints every layer from the same camera, so that they never drift apart.
 */
export class Surface implements Desk {
  readonly tools: Toolbox;
  readonly input: Input;
  readonly #world: Slide;
  readonly #paper: PaperLayer;
  readonly #marker: InkLayer;
  readonly #ink: InkLayer;
  readonly #over: CanvasRenderingContext2D;
  readonly #stop: (() => void)[] = [];
  readonly #dragging = new Cell(false);
  /** A message to oneself arrives after the page has been painted. */
  readonly #painted = new MessageChannel();

  #frame = 0;
  /** While a frame is being prepared, asking for one is answered by that same frame. */
  #preparing = false;
  #dpr = 1;
  #paperFor: unknown[] = [];
  #inkFor: unknown[] = [];
  #inkStale = true;

  constructor(
    readonly board: BoardStore,
    readonly sheets: Sheets,
    readonly mounter: Mounter,
    hooks: SurfaceHooks
  ) {
    this.tools = new Toolbox(this);
    this.input = new Input(sheets.root, this, this.tools, {
      menu: (at, on) => {
        this.#pickForMenu(at, on);
        hooks.menu(at);
      },
      tap: (at, on, kind) => {
        const select = this.tools.get('select') as SelectTool;
        board.looking?.(select.under(at, on, kind)?.id ?? null);
      },
      undo: () => board.undo(),
      redo: () => board.redo()
    });
    this.#world = new Slide(sheets.world);
    this.#paper = new PaperLayer(sheets.paper);
    const again = () => this.#askInk();
    this.#marker = new InkLayer(sheets.marker, board, 'marker', again);
    this.#ink = new InkLayer(sheets.ink, board, 'pen', again);
    this.#over = sheets.over.getContext('2d')!;

    this.#stop.push(
      board.watch((news) => {
        this.#marker.hear(news);
        this.#ink.hear(news);
        mounter.hear(news);
        this.#askInk();
      })
    );
    this.#stop.push(this.#fit(), this.#follow(), () => this.#painted.port1.close());
    this.#painted.port1.onmessage = (e: MessageEvent<number>) => {
      mounter.took(performance.now() - e.data);
    };
    this.ask();
  }

  destroy(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = -1;
    this.input.destroy();
    for (const stop of this.#stop) stop();
  }

  // ——— what others may ask ———

  get colors(): Colors {
    return theme.colors;
  }

  /** True while something is being drawn, dragged or erased. Reactive. */
  get dragging(): boolean {
    return this.#dragging.get();
  }

  ask(): void {
    if (this.#preparing || this.#frame !== 0) return;
    this.#frame = requestAnimationFrame(() => this.#run());
  }

  draw(ink: InkObject | null): void {
    this.#ink.live = ink?.pen === 'pen' ? ink : null;
    this.#marker.live = ink?.pen === 'marker' ? ink : null;
    this.#askInk();
  }

  /** Shows or clears an in-progress stroke streamed live from a paired device. */
  setRemoteLive(sender: string, ink: InkObject | null): void {
    this.#ink.remoteLive.delete(sender);
    this.#marker.remoteLive.delete(sender);
    if (ink) {
      if (ink.pen === 'marker') this.#marker.remoteLive.set(sender, ink);
      else this.#ink.remoteLive.set(sender, ink);
    }
    this.#askInk();
  }

  now(work: () => void): void {
    flushSync(work);
  }

  /** Drops the stroke or drag that is going on. False when there was none. */
  cancel(): boolean {
    return this.input.cancel();
  }

  // ——— the loop ———

  #askInk(): void {
    this.#inkStale = true;
    this.ask();
  }

  #run(): void {
    const start = performance.now();
    this.#frame = 0;
    this.#preparing = true;
    try {
      this.input.pass();
      this.mounter.update(flushSync);
    } finally {
      this.#preparing = false;
    }
    this.#paint();
    if (this.mounter.changed) this.#painted.port2.postMessage(start);
    if (this.mounter.waiting) this.ask();
  }

  #paint(): void {
    const { board, sheets } = this;
    const { camera } = board;
    const { colors } = theme;
    const now = camera.now;
    this.#resize();
    const dpr = this.#dpr;

    // whole device pixels, like the ink, or the two would tremble against each other
    const snap = (v: number) => Math.round(v * now.z * dpr) / dpr;
    const place = `translate(${snap(-now.x)}px, ${snap(-now.y)}px) scale(${now.z})`;
    this.#world.to(place, camera.moving);

    const { width, height } = sheets.paper;
    const paperFor = [now, width, height, colors, this.mounter.far];
    if (changed(paperFor, this.#paperFor)) {
      this.#paperFor = paperFor;
      this.#paper.paint(now, dpr, colors, this.mounter.far);
    }

    const inkFor = [now, width, height, colors, camera.moving];
    if (this.#inkStale || changed(inkFor, this.#inkFor)) {
      this.#inkFor = inkFor;
      this.#inkStale = false;
      for (const layer of [this.#marker, this.#ink]) {
        layer.paint(now, dpr, !camera.moving, colors);
      }
      // blending a canvas with what is under it costs time even when it is empty
      const hidden = this.#marker.empty;
      if (sheets.marker.hidden !== hidden) sheets.marker.hidden = hidden;
    }

    const over = this.#over;
    const { tool } = this.input;
    const dragging = tool instanceof SelectTool && tool.dragging;
    over.setTransform(1, 0, 0, 1, 0, 0);
    over.clearRect(0, 0, width, height);
    over.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintSelection(over, board, colors, dragging);
    tool.paint?.(over, now, colors);
    over.globalAlpha = 1;

    this.input.refresh();
    if (this.#dragging.get() !== this.input.busy) this.#dragging.set(this.input.busy);
  }

  /** Gives the canvases one pixel for every pixel of the screen. */
  #resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, SHARPEST);
    const { w, h } = this.board.camera.screen;
    const width = Math.max(1, Math.round(w * dpr));
    const height = Math.max(1, Math.round(h * dpr));
    this.#dpr = dpr;
    const { paper, marker, ink, over } = this.sheets;
    for (const canvas of [paper, marker, ink, over]) {
      if (canvas.width === width && canvas.height === height) continue;
      canvas.width = width;
      canvas.height = height;
    }
  }

  /** Follows the size of the window. */
  #fit(): () => void {
    const { root } = this.sheets;
    const measure = () => {
      this.board.camera.screen = { w: root.clientWidth, h: root.clientHeight };
      this.ask();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }

  /**
   * While writing past the edge of the screen, the browser scrolls the page to keep the caret in
   * sight. That is taken over by the camera, so that every layer comes along.
   */
  #follow(): () => void {
    const { root } = this.sheets;
    const scrolled = () => {
      const { scrollLeft: x, scrollTop: y } = root;
      if (x === 0 && y === 0) return;
      root.scrollLeft = 0;
      root.scrollTop = 0;
      this.board.camera.panBy(-x, -y);
    };
    root.addEventListener('scroll', scrolled);
    return () => root.removeEventListener('scroll', scrolled);
  }

  /** Right click means "this one": it selects what it hits, unless that is selected already. */
  #pickForMenu(at: Point, on: Under): void {
    const { board } = this;
    const select = this.tools.get('select') as SelectTool;
    const hit: BoardObject | null = select.under(at, on);
    if (!hit) {
      if (board.inside === null) board.select([]);
      return;
    }
    if (board.selection.includes(hit.id)) return;
    board.tool = 'select';
    board.leave();
    board.select([hit.id]);
  }
}

const changed = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length !== b.length || a.some((v, i) => v !== b[i]);

const current = new Cell<Surface | null>(null);
export const setSurface = (surface: Surface | null): void => current.set(surface);
/** The board that is on screen, or null before there is one. For shortcuts and menus. Reactive. */
export const surface = (): Surface | null => current.get();
