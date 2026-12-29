import { inkBounds, paintInk } from '../objects/ink/stroke';
import { overlaps } from './geometry';
import type { BoardStore, News } from './store.svelte';
import type { Box, Camera, Color, InkObject, Point } from './types';

/** Side of a tile, in canvas pixels. */
const TILE = 512;
/** Time spent on filling tiles in one frame (ms). Tiles that are not ready show up a frame later. */
const BUDGET = 6;
/** The same when there is nothing to see yet: then one longer frame is better than many holes. */
const FIRST_BUDGET = 60;
/** Strokes painted between frame-budget checks during progressive zoom-out builds. */
const CHUNK = 200;
/** Switch from spatial grid cell loops to direct sorted-order scan when zoomed far out. */
const LARGE_QUERY_CELLS = 256;
/** Strokes that change often are kept out of the tiles until they have been left alone this long. */
const COOL = 350;
/** Tiles further away than this from the screen are given back, in tiles. */
const KEEP = 2;

interface Tile {
  /** None while there is nothing on it: most of a board is empty. */
  ctx: CanvasRenderingContext2D | null;
  col: number;
  row: number;
  /** Needs painting: something in it changed. */
  stale: boolean;
  /** Remaining strokes to paint when building progressively across frames. */
  strokes?: InkObject[];
  cursor: number;
  /** True only when all overlapping strokes have been painted onto `ctx`. */
  ready: boolean;
}

/** All tiles made for one zoom. */
interface Sheet {
  /** Canvas pixels per board unit. */
  scale: number;
  tiles: Map<string, Tile>;
}

/**
 * One canvas of ink (the pen's or the marker's).
 *
 * Thousands of strokes cannot be painted again on every frame, so they are painted once onto
 * tiles that are moved about. The strokes being drawn or dragged right now go straight on top.
 */
export class InkLayer {
  readonly #ctx: CanvasRenderingContext2D;
  #sheet: Sheet = { scale: 0, tiles: new Map() };
  /** The tiles of the zoom before, shown underneath until the new ones are ready. */
  #under: Sheet | null = null;
  readonly #spare: CanvasRenderingContext2D[] = [];
  /** Strokes left out of the tiles, and when they last changed. */
  readonly #hot = new Map<string, number>();
  #colors: Readonly<Record<Color, string>> | null = null;
  #empty = true;
  #lastScale = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** A stroke that is not on the board yet. */
  live: InkObject | null = null;
  /** In-progress strokes streamed live from paired devices, keyed by sender id. */
  readonly remoteLive = new Map<string, InkObject>();

  /** True when the canvas has nothing on it, so that it can be left out altogether. */
  get empty(): boolean {
    return this.#empty;
  }

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly board: BoardStore,
    readonly pen: 'pen' | 'marker',
    /** Asks for another frame. */
    readonly again: () => void
  ) {
    this.#ctx = canvas.getContext('2d')!;
  }

  /** Follows changes to the board. */
  hear(news: News): void {
    if (news.k === 'open') {
      this.#hot.clear();
      this.#forget();
      return;
    }
    if (news.k !== 'changes') return;
    const now = performance.now();
    const made = news.changes.filter((c) => !c.before).length;
    const onTop = new Set(this.board.order.slice(this.board.order.length - made));
    for (const { id, before, after } of news.changes) {
      const was = this.#mine(before);
      const is = this.#mine(after);
      if (!was && !is) continue;
      if (!was && is && !before && onTop.has(id)) {
        // the usual case, a new stroke on top of all others: just add it
        this.#addToTiles(is);
        continue;
      }
      if (was && !this.#hot.has(id)) this.#soil(inkBounds(was));
      if (is) this.#hot.set(id, now);
      else this.#hot.delete(id);
    }
  }

  #mine(object: unknown): InkObject | null {
    const ink = object as InkObject | null;
    return ink?.type === 'ink' && ink.pen === this.pen ? ink : null;
  }

  /** Paints what the camera sees. `dpr` canvas pixels go into a CSS pixel. */
  paint(camera: Camera, dpr: number, still: boolean, colors: Readonly<Record<Color, string>>): void {
    const { canvas } = this;
    const ctx = this.#ctx;
    const w = canvas.width;
    const h = canvas.height;
    if (colors !== this.#colors) {
      this.#colors = colors;
      this.#forget();
    }
    this.#coolDown();
    const scale = camera.z * dpr;
    this.#choose(scale, still);
    const view = { x: camera.x, y: camera.y, w: w / scale, h: h / scale };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.#empty) ctx.clearRect(0, 0, w, h);
    this.#empty = true;

    const waiting = this.#fill(view, still);
    if (this.#under) {
      if (waiting) this.#blit(this.#under, camera, scale);
      else {
        this.#release(this.#under);
        this.#under = null;
      }
    }
    this.#blit(this.#sheet, camera, scale, waiting);
    if (waiting) this.again();

    // on the same pixels as the tiles, or strokes would twitch when they move into them
    const origin = {
      x: -Math.round(-camera.x * scale) / scale,
      y: -Math.round(-camera.y * scale) / scale
    };
    for (const id of this.#hot.keys()) {
      const ink = this.board.objects.get(id) as InkObject | undefined;
      if (ink && overlaps(inkBounds(ink), view)) this.#paintNow(ink, scale, origin);
    }
    if (this.live) this.#paintNow(this.live, scale, origin);
    for (const remote of this.remoteLive.values()) {
      if (overlaps(inkBounds(remote), view)) this.#paintNow(remote, scale, origin);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.#lastScale = scale;
  }

  #paintNow(ink: InkObject, scale: number, origin: Point): void {
    paintInk(this.#ctx, ink, this.#colors![ink.color], scale, origin);
    this.#empty = false;
  }

  /** Decides at which zoom to have tiles. While zooming, the old ones are stretched for a while. */
  #choose(scale: number, still: boolean): void {
    const off = scale / this.#sheet.scale;
    if (off === 1 || (!still && off > 0.5 && off < 2)) return;
    if (this.#under) this.#release(this.#under);
    this.#under = this.#sheet.tiles.size > 0 ? this.#sheet : null;
    this.#sheet = { scale, tiles: new Map() };
  }

  /** Paints the tiles in view that need it, as far as time allows. True when some are left. */
  #fill(view: Box, still: boolean): boolean {
    const { scale, tiles } = this.#sheet;
    const side = TILE / scale;
    const c0 = Math.floor(view.x / side);
    const c1 = Math.floor((view.x + view.w) / side);
    const r0 = Math.floor(view.y / side);
    const r1 = Math.floor((view.y + view.h) / side);

    for (const [key, tile] of tiles) {
      const far =
        tile.col < c0 - KEEP || tile.col > c1 + KEEP || tile.row < r0 - KEEP || tile.row > r1 + KEEP;
      if (far) {
        tiles.delete(key);
        this.#clean(tile);
      }
    }

    const missing = (ring: number): [col: number, row: number][] => {
      const found: [col: number, row: number][] = [];
      for (let r = r0 - ring; r <= r1 + ring; r++) {
        for (let c = c0 - ring; c <= c1 + ring; c++) {
          const tile = tiles.get(`${c},${r}`);
          if (!tile || tile.stale || !tile.ready) found.push([c, r]);
        }
      }
      return found;
    };
    const wanted = missing(0);
    if (wanted.length === 0) {
      // nothing to do for what is on screen: get ready for where the person may go next
      const next = missing(1)[0];
      if (next && (still || this.#sheet.scale === this.#lastScale)) {
        const [nc, nr] = next;
        const box = tileBox(nc, nr, side);
        const list = this.#strokesIn(box);
        const tile = this.#seedTile(nc, nr, list);
        this.#paintChunk(tile, side, Infinity);
        if (!tile.ready) this.again();
        else this.again();
      }
      return false;
    }

    // Seed any new/stale tiles in a single union-region pass so strokes are bucketed once.
    const unseeded = wanted.filter(([c, r]) => {
      const tile = tiles.get(`${c},${r}`);
      return !tile || tile.stale;
    });
    if (unseeded.length > 0) {
      let uc0 = Infinity;
      let uc1 = -Infinity;
      let ur0 = Infinity;
      let ur1 = -Infinity;
      const wantedKeys = new Set<string>();
      for (const [c, r] of unseeded) {
        if (c < uc0) uc0 = c;
        if (c > uc1) uc1 = c;
        if (r < ur0) ur0 = r;
        if (r > ur1) ur1 = r;
        wantedKeys.add(`${c},${r}`);
      }
      const buckets = new Map<string, InkObject[]>();
      const unionBox = {
        x: uc0 * side,
        y: ur0 * side,
        w: (uc1 - uc0 + 1) * side,
        h: (ur1 - ur0 + 1) * side
      };
      for (const ink of this.#strokesIn(unionBox)) {
        const b = inkBounds(ink);
        const bc0 = Math.max(uc0, Math.floor(b.x / side));
        const bc1 = Math.min(uc1, Math.floor((b.x + b.w) / side));
        const br0 = Math.max(ur0, Math.floor(b.y / side));
        const br1 = Math.min(ur1, Math.floor((b.y + b.h) / side));
        for (let r = br0; r <= br1; r++) {
          for (let c = bc0; c <= bc1; c++) {
            const key = `${c},${r}`;
            if (!wantedKeys.has(key)) continue;
            let list = buckets.get(key);
            if (!list) {
              list = [];
              buckets.set(key, list);
            }
            list.push(ink);
          }
        }
      }
      for (const [c, r] of unseeded) {
        this.#seedTile(c, r, buckets.get(`${c},${r}`) ?? []);
      }
    }

    const readyCount = [...tiles.values()].filter((t) => t.ready).length;
    const budget = readyCount === 0 && !this.#under ? FIRST_BUDGET : BUDGET;
    // from the middle outwards: that is where the person is looking
    const mc = (c0 + c1) / 2;
    const mr = (r0 + r1) / 2;
    wanted.sort((a, b) => Math.hypot(a[0] - mc, a[1] - mr) - Math.hypot(b[0] - mc, b[1] - mr));
    const start = performance.now();
    let madeProgress = false;
    for (const [c, r] of wanted) {
      const tile = tiles.get(`${c},${r}`);
      if (!tile || tile.ready) continue;
      while (!tile.ready) {
        if (madeProgress && performance.now() - start > budget) return true;
        this.#paintChunk(tile, side, CHUNK);
        madeProgress = true;
      }
    }
    return false;
  }

  #strokesIn(region: Box): InkObject[] {
    const found: InkObject[] = [];
    const cell = this.board.spatial.cellSize;
    const cols = Math.floor((region.x + region.w) / cell) - Math.floor(region.x / cell) + 1;
    const rows = Math.floor((region.y + region.h) / cell) - Math.floor(region.y / cell) + 1;
    if (!Number.isFinite(cols * rows) || cols * rows > LARGE_QUERY_CELLS) {
      // Already in z-order: avoids spatial cell loops and sorting on giant zoom-out views.
      for (const id of this.board.order) {
        if (this.#hot.has(id)) continue;
        const object = this.board.objects.get(id);
        if (!object || object.type !== 'ink' || object.pen !== this.pen) continue;
        if (overlaps(inkBounds(object), region)) found.push(object);
      }
      return found;
    }
    for (const id of this.board.spatial.query(region)) {
      const object = this.board.objects.get(id);
      if (!object || object.type !== 'ink' || object.pen !== this.pen || this.#hot.has(id)) continue;
      if (overlaps(inkBounds(object), region)) found.push(object);
    }
    found.sort((a, b) => this.board.orderIndex(a.id) - this.board.orderIndex(b.id));
    return found;
  }

  #seedTile(col: number, row: number, mine: InkObject[]): Tile {
    const { tiles } = this.#sheet;
    const key = `${col},${row}`;
    let tile = tiles.get(key);
    if (!tile) {
      tile = { ctx: null, col, row, stale: false, cursor: 0, ready: false };
      tiles.set(key, tile);
    }
    tile.stale = false;
    tile.cursor = 0;
    if (mine.length === 0) {
      this.#clean(tile);
      tile.strokes = undefined;
      tile.ready = true;
      return tile;
    }
    if (tile.ctx) wipe(tile.ctx);
    tile.strokes = mine;
    tile.ready = false;
    return tile;
  }

  #paintChunk(tile: Tile, side: number, count: number): void {
    const strokes = tile.strokes;
    if (!strokes || tile.cursor >= strokes.length) {
      tile.strokes = undefined;
      tile.cursor = 0;
      tile.ready = true;
      return;
    }
    const ctx = (tile.ctx ??= this.#fresh());
    const box = tileBox(tile.col, tile.row, side);
    const scale = this.#sheet.scale;
    const end = Math.min(strokes.length, tile.cursor + count);
    for (let i = tile.cursor; i < end; i++) {
      const ink = strokes[i];
      paintInk(ctx, ink, this.#colors![ink.color], scale, box);
    }
    tile.cursor = end;
    if (tile.cursor >= strokes.length) {
      tile.strokes = undefined;
      tile.cursor = 0;
      tile.ready = true;
    }
  }

  /** An empty canvas for a tile. */
  #fresh(): CanvasRenderingContext2D {
    const old = this.#spare.pop();
    if (old) {
      wipe(old);
      return old;
    }
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    return canvas.getContext('2d')!;
  }

  /** Takes the canvas of a tile away, to be used again. */
  #clean(tile: Tile): void {
    if (tile.ctx && this.#spare.length < 24) this.#spare.push(tile.ctx);
    tile.ctx = null;
  }

  /** Paints a stroke on the tiles that are already there. */
  #addToTiles(ink: InkObject): void {
    if (!this.#colors) return;
    const bounds = inkBounds(ink);
    for (const sheet of this.#under ? [this.#sheet, this.#under] : [this.#sheet]) {
      const side = TILE / sheet.scale;
      for (const tile of sheet.tiles.values()) {
        const box = tileBox(tile.col, tile.row, side);
        if (tile.stale || !overlaps(bounds, box)) continue;
        if (!tile.ready) {
          tile.strokes?.push(ink);
          continue;
        }
        paintInk((tile.ctx ??= this.#fresh()), ink, this.#colors[ink.color], sheet.scale, box);
      }
    }
  }

  /** Marks the tiles under a box as out of date. */
  #soil(box: Box): void {
    const side = TILE / this.#sheet.scale;
    for (const tile of this.#sheet.tiles.values()) {
      if (overlaps(box, tileBox(tile.col, tile.row, side))) tile.stale = true;
    }
    // the old zoom is only shown for a moment; without it nothing wrong can shine through
    if (this.#under) {
      this.#release(this.#under);
      this.#under = null;
    }
  }

  /** Puts strokes that have come to rest back into the tiles. */
  #coolDown(): void {
    if (this.#hot.size === 0) return;
    const now = performance.now();
    let warm = false;
    for (const [id, since] of this.#hot) {
      if (now - since < COOL || this.board.busy) {
        warm = true;
        continue;
      }
      this.#hot.delete(id);
      const ink = this.#mine(this.board.objects.get(id) ?? null);
      if (ink) this.#soil(inkBounds(ink));
    }
    if (!warm) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(this.again, COOL);
  }

  #blit(sheet: Sheet, camera: Camera, scale: number, holes = false): void {
    if (sheet.tiles.size === 0) return;
    const ctx = this.#ctx;
    const k = scale / sheet.scale;
    const size = TILE * k;
    // at rest tiles sit exactly on the pixels they were painted for
    const x0 = Math.round(-camera.x * scale);
    const y0 = Math.round(-camera.y * scale);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = k !== 1;
    for (const tile of sheet.tiles.values()) {
      if (!tile.ready) continue;
      // whole pixels on every side, or fine lines would show between tiles while zooming
      const x = Math.round(x0 + tile.col * size);
      const y = Math.round(y0 + tile.row * size);
      const w = Math.round(x0 + (tile.col + 1) * size) - x;
      const h = Math.round(y0 + (tile.row + 1) * size) - y;
      if (x > this.canvas.width || y > this.canvas.height || x + w < 0 || y + h < 0) continue;
      if (holes) ctx.clearRect(x, y, w, h);
      if (!tile.ctx) continue;
      ctx.drawImage(tile.ctx.canvas, x, y, w, h);
      this.#empty = false;
    }
  }

  #release(sheet: Sheet): void {
    for (const tile of sheet.tiles.values()) this.#clean(tile);
    sheet.tiles.clear();
  }

  /** Everything has to be painted again. */
  #forget(): void {
    this.#release(this.#sheet);
    if (this.#under) this.#release(this.#under);
    this.#under = null;
  }
}

const tileBox = (col: number, row: number, side: number): Box => ({
  x: col * side,
  y: row * side,
  w: side,
  h: side
});

function wipe(ctx: CanvasRenderingContext2D): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, TILE, TILE);
}
