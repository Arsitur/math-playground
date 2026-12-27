import { InkBuilder, inkFrom, type FreshInk } from '../../objects/ink/builder';
import { HOLD_SHAPE_KINDS, prefs } from '../../theme/prefs.svelte';
import { dotCursor, tipCursor } from '../cursors';
import type { Desk } from '../desk';
import { boxBetween, distance } from '../geometry';
import { recognize, type Clean } from '../recognize';
import type { Camera, InkObject, Point } from '../types';
import type { Colors } from '../../theme/theme.svelte';
import type { Press, Tool } from './tool';

/** Holding still this long at the end of a stroke turns it into the shape it looks like (ms). */
const HOLD = 500;
/** Moving less than this counts as holding still, in CSS pixels. */
const STILL = 3.5;

/** How long the subtle "no shape recognized" ring remains visible (ms). */
const MISSED_MS = 480;

/** The pen and the marker. */
export class PenTool implements Tool {
  #stroke: InkBuilder | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Where the pointer was when it last really moved. */
  #rest: Point = { x: 0, y: 0 };
  /** The clean shape, once there is one, and where the pointer was when it appeared. */
  #clean: { shape: Clean; held: Point } | null = null;
  /** Fading cue when hold-to-shape fires on a long stroke with no match. */
  #missed: { at: Point; until: number } | null = null;
  #hover: Point | null = null;

  constructor(
    readonly desk: Desk,
    readonly name: 'pen' | 'marker'
  ) {}

  get cursor(): string {
    const { board, colors } = this.desk;
    const { color, size } = board.inks[this.name];
    const width = size * board.camera.z;
    const make = this.name === 'pen' ? dotCursor : tipCursor;
    return make(colors[color], colors.paper, width);
  }

  down(p: Press): void {
    const { board } = this.desk;
    const ink = board.inks[this.name];
    this.#stroke = new InkBuilder(
      this.name,
      ink.color,
      ink.size,
      p.kind === 'pen',
      1 / board.camera.z
    );
    this.#clean = null;
    this.#missed = null;
    this.#hover = null;
    this.#rest = p.screen;
    this.#add(p);
    this.#wait();
  }

  move(p: Press): void {
    if (!this.#stroke) return;
    if (this.#clean) {
      this.#reshape(p.at);
      return;
    }
    if (distance(p.screen, this.#rest) > STILL) {
      this.#rest = p.screen;
      this.#missed = null;
      this.#wait();
    }
    this.#add(p);
  }

  up(p: Press): void {
    const stroke = this.#stroke;
    if (!stroke) return;
    if (!this.#clean) for (const s of p.samples) stroke.add(s.x, s.y, s.pressure);
    const fresh = this.#clean ? this.#cleanInk(p.at) : stroke.finish();
    this.#stop();
    // on the board first, then off the canvas it was drawn on: both in the same frame
    this.desk.board.add(fresh, { label: this.name === 'pen' ? 'Draw' : 'Highlight' });
    this.desk.draw(null);
  }

  cancel(): void {
    this.#missed = null;
    this.#stop();
    this.desk.draw(null);
  }

  leave(): void {
    this.#hover = null;
    this.cancel();
  }

  hover(p: Press | null): void {
    // a pencil held over the paper has no cursor of its own
    const hover = p?.kind === 'pen' ? p.screen : null;
    if (!hover && !this.#hover) return;
    this.#hover = hover;
    this.desk.ask();
  }

  #add(p: Press): void {
    const stroke = this.#stroke!;
    for (const s of p.samples) stroke.add(s.x, s.y, s.pressure);
    // a guess of where the pencil is by the time this is on screen; never part of the stroke
    this.#show(stroke.finish(stroke.points(p.kind === 'pen' ? p.ahead.slice(0, 2) : [])));
  }

  #show(ink: FreshInk): void {
    this.desk.draw({ ...ink, id: '', idea: null, born: 0 } satisfies InkObject);
  }

  #stop(): void {
    clearTimeout(this.#timer);
    this.#stroke = null;
    this.#clean = null;
  }

  #wait(): void {
    clearTimeout(this.#timer);
    if (!prefs.holdToShape) return;
    this.#timer = setTimeout(() => this.#tidy(), HOLD);
  }

  #tidy(): void {
    if (!prefs.holdToShape) return;
    const stroke = this.#stroke;
    if (!stroke) return;
    const flat = stroke.points();
    const path: Point[] = [];
    // judged as it looks on screen, so that it works the same at every zoom
    const z = 1 / stroke.unit;
    for (let i = 0; i < flat.length; i += 3) path.push({ x: flat[i] * z, y: flat[i + 1] * z });
    const allowed = new Set<Clean['shape']>(HOLD_SHAPE_KINDS.filter((k) => prefs.holdShapes[k]));
    if (allowed.size === 0) return;
    const shape = recognize(path, allowed);
    if (!shape) {
      let long = 0;
      for (let i = 1; i < path.length; i++) long += distance(path[i - 1], path[i]);
      if (long >= 24) {
        this.#missed = { at: { ...this.#rest }, until: performance.now() + MISSED_MS };
        this.desk.ask();
      }
      return;
    }
    this.#missed = null;
    shape.points = shape.points.map((p) => ({ x: p.x / z, y: p.y / z }));
    this.#clean = { shape, held: { x: flat[flat.length - 3], y: flat[flat.length - 2] } };
    navigator.vibrate?.(8);
    this.#show(this.#cleanInk());
  }

  /** The clean shape is still in hand: moving on turns a line and scales anything else. */
  #reshape(at: Point): void {
    this.#show(this.#cleanInk(at));
  }

  #cleanInk(at?: Point): FreshInk {
    const stroke = this.#stroke!;
    const { shape, held } = this.#clean!;
    let { points } = shape;
    const slack = (STILL * 2) * stroke.unit;
    if (at && distance(at, held) > slack) {
      points = shape.shape === 'line' ? turnedTo(points, at) : scaledTo(points, held, at);
    }
    const { pressure } = stroke;
    const flat = points.flatMap((p) => [p.x, p.y, pressure]);
    return inkFrom(flat, stroke);
  }

  paint(ctx: CanvasRenderingContext2D, camera: Camera, colors: Colors): void {
    if (this.#missed) {
      const left = this.#missed.until - performance.now();
      if (left <= 0) {
        this.#missed = null;
      } else {
        const t = Math.min(1, left / MISSED_MS);
        const { x, y } = this.#missed.at;
        ctx.save();
        ctx.globalAlpha = t * 0.72;
        ctx.strokeStyle = colors.muted;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(x, y, 13 + (1 - t) * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        const r = 3.5;
        ctx.beginPath();
        ctx.moveTo(x - r, y - r);
        ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r);
        ctx.lineTo(x - r, y + r);
        ctx.stroke();
        ctx.restore();
        this.desk.ask();
      }
    }
    const at = this.#hover;
    if (!at || this.#stroke) return;
    const { color, size } = this.desk.board.inks[this.name];
    // the tip of the pen, as large as it will write
    ctx.fillStyle = colors[color];
    ctx.strokeStyle = colors.paper;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (this.name === 'marker') {
      const h = Math.max(size * camera.z, 4);
      ctx.globalAlpha = 0.6;
      ctx.roundRect(at.x - 2.5, at.y - h / 2, 5, h, 1.5);
    } else ctx.arc(at.x, at.y, Math.max((size * camera.z) / 2, 1.75), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

/** The same line with its end somewhere else. */
function turnedTo(points: readonly Point[], end: Point): Point[] {
  const a = points[0];
  const n = points.length - 1;
  return points.map((_, i) => ({
    x: a.x + ((end.x - a.x) * i) / n,
    y: a.y + ((end.y - a.y) * i) / n
  }));
}

/** The same shape, larger or smaller around its middle, as far as the pointer went out or in. */
function scaledTo(points: readonly Point[], from: Point, to: Point): Point[] {
  const box = boxBetween(
    { x: Math.min(...points.map((p) => p.x)), y: Math.min(...points.map((p) => p.y)) },
    { x: Math.max(...points.map((p) => p.x)), y: Math.max(...points.map((p) => p.y)) }
  );
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const k = Math.max(0.1, distance(c, to) / Math.max(distance(c, from), 1e-6));
  return points.map((p) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k }));
}
