import { mix, on } from '../../draw/colors';
import { bandsOf, courseOf, isClose, MOST_PLACES } from '../../draw/course';
import { labelOf, partsOf, turned } from '../../draw/shapes';
import type { Shape } from '../../math/value';
import type { ViewOf } from '../../math/world-types';
import { drape, NO_THREAD } from './drape';
import { clipped, Sheets } from './flat';
import { cross, dot, plus, unit, type V3 } from './lens';
import { Crates, dyed, pack, Pen, type Dyed, type Piece, type Word } from './model';
import { placed, type Setting } from './setting';
import { calm } from './surfaces';
import { written } from './lines';

/** Drawing more of them than this takes too long, and nobody could count them. */
const MOST = { point: 6000, other: 500 };
/** Points closer than this to the next one are drawn as a line. The box is 2 wide. */
const CLOSE = 0.025;
/** A full turn has so many corners. */
const ROUND = 72;
/** How much of what is behind it a single flat shape hides, and one of many. */
const VEIL = { one: 0.4, many: 0.86 };
/** The font size of labels, in board units. */
const TEXT = 17;

/** One shape, or many that make up something larger. */
export function shapes(view: ViewOf<'shapes'>, setting: Setting, name?: string): Piece {
  const { n, at } = view;
  if (!n) return {};
  const { brush, as } = setting;
  const course = as === undefined || as === 'line' ? courseOf(view) : null;
  if (course) {
    const places = course.map((p) => (p.every(Number.isFinite) ? placed(setting, p) : null));
    if (as === 'line' || isClose(places, CLOSE)) return joined(places, setting);
  }
  const most = at(0).k === 'point' ? MOST.point : MOST.other;
  const step = Math.max(1, Math.ceil(n / most));
  const drawing = new Drawing(setting, n);
  for (let i = 0; i < n; i += step) {
    const color = n > 1 ? on(brush.ramp, i / (n - 1)) : brush.color;
    for (const shape of partsOf(at(i))) drawing.add(turned(shape, as), color);
  }
  if (n === 1 && name !== undefined) drawing.name(partsOf(at(0)).map((shape) => turned(shape, as)), written(name));
  return drawing.piece;
}

/** Points that come one after the other, as the way that leads through them. */
function joined(places: readonly (V3 | null)[], { brush }: Setting): Piece {
  const pen = new Pen();
  const step = Math.max(1, Math.ceil(places.length / MOST_PLACES));
  for (const { from, to, share } of bandsOf(places.length)) {
    const part = places.slice(from, to + 1).filter((_, i) => i % step === 0 || i === to - from);
    pen.path(part, { ink: pack(on(brush.ramp, share), brush.opacity), width: brush.width });
  }
  return pen.piece;
}

/** Collects shapes as what a graphics card can paint. */
class Drawing {
  readonly #setting: Setting;
  readonly #n: number;
  readonly #pen = new Pen();
  readonly #crates = new Crates();
  readonly #sheets = new Sheets();
  /** The colour of every corner of the sheets. */
  readonly #inks: number[] = [];
  readonly #skins: Dyed[] = [];
  readonly #words: Word[] = [];

  constructor(setting: Setting, n: number) {
    this.#setting = setting;
    this.#n = n;
  }

  get piece(): Piece {
    const sheets = this.#sheets.isEmpty
      ? []
      : [{ skin: this.#sheets.skin, ink: Uint32Array.from(this.#inks), net: 0 }];
    return {
      ...this.#pen.piece,
      ...this.#crates.piece,
      skins: [...sheets, ...this.#skins],
      words: this.#words
    };
  }

  add(shape: Shape, color: string): void {
    const { brush, room } = this.#setting;
    const isMany = this.#n > 1;
    const { width } = brush;
    const ink = pack(color, brush.opacity);
    const line = { ink, width: isMany ? Math.max(1, width * 0.8) : width };
    const pen = this.#pen;
    const place = (p: readonly number[]) => placed(this.#setting, p);
    /** Around a middle, as wide as `r` in the numbers of the axes. */
    const around = (c: readonly number[], r: number, from = 0, to = 2 * Math.PI): V3[] => {
      const parts = Math.max(2, Math.ceil((ROUND * Math.abs(to - from)) / (2 * Math.PI)));
      return Array.from({ length: parts + 1 }, (_, k) => {
        const turn = from + ((to - from) * k) / parts;
        return room.place([c[0] + r * Math.cos(turn), c[1] + r * Math.sin(turn), ...c.slice(2)]);
      });
    };

    switch (shape.k) {
      case 'point': {
        const at = place(shape.p);
        pen.dot(at, ink, Math.max(1.3, 1.9 * width - 0.55 * width * Math.log10(this.#n)));
        if (!isMany) this.#drop(at);
        return;
      }
      case 'segment':
        return pen.line(place(shape.a), place(shape.b), line);
      case 'line':
      case 'ray': {
        const [a, b] = [place(shape.a), place(shape.b)];
        const way = plus(b, a, -1);
        const long = Math.hypot(...way);
        if (!(long > 0)) return;
        // far enough to leave the box, wherever it begins
        const far = (4 + Math.hypot(...a)) / long;
        return pen.line(shape.k === 'line' ? plus(a, way, -far) : a, plus(a, way, far), line);
      }
      case 'arrow': {
        const wide = line.width * 1.15;
        const [a, b] = [place(shape.a), place(shape.b)];
        pen.line(a, b, { ink, width: wide, tip: 5.2 * wide });
        // from the origin it is a vector, and one wants to know how high it reaches
        if (!isMany && shape.a.every((x) => x === 0)) this.#drop(b);
        return;
      }
      case 'path':
        return pen.path(shape.pts.map(place), line);
      case 'polygon':
        return this.#sheet(shape.pts.map((p) => room.place(p)), color, true);
      case 'rect': {
        const { x, y, w, h } = shape;
        const ring = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map((p) => room.place(p));
        return this.#sheet(ring, color, true);
      }
      case 'circle':
        return pen.path(around(shape.c, shape.r), line);
      case 'arc':
        return pen.path(around(shape.c, shape.r, shape.from, shape.to), line);
      case 'disk':
        return this.#sheet(around(shape.c, shape.r), color, true);
      case 'sector':
        return this.#sheet([room.place(shape.c), ...around(shape.c, shape.r, shape.from, shape.to)], color, true);
      case 'ring': {
        const [near, far] = [around(shape.c, shape.r), around(shape.c, shape.r + shape.dr)];
        for (let k = 1; k < near.length; k++) {
          this.#sheet([near[k - 1], near[k], far[k], far[k - 1]], color, false);
        }
        if (!isMany) for (const edge of [near, far]) pen.path(edge, line);
        return;
      }
      case 'box':
        return this.#box(shape, color);
      case 'ball':
        return this.#ball(shape, color);
      case 'angle':
        return this.#angle(shape, color);
      case 'label':
        this.#words.push({ ...labelOf(shape.text), at: place(shape.at), size: TEXT, ink });
        return;
      case 'brace':
        return this.#brace(place(shape.a), place(shape.b), shape.text, ink);
      case 'group':
        for (const item of shape.items) this.add(item, color);
    }
  }

  /** The name of a single point, or of a vector next to its tip. */
  name(all: readonly Shape[], text: string): void {
    if (all.length !== 1) return;
    const [shape] = all;
    if (shape.k !== 'point' && shape.k !== 'arrow') return;
    const { brush, room } = this.#setting;
    const at = placed(this.#setting, shape.k === 'point' ? shape.p : shape.b);
    const from = shape.k === 'point' ? room.base : placed(this.#setting, shape.a);
    if (at.some((x) => !(Math.abs(x) <= 1.0001))) return;
    this.#words.push({ text, at, from, size: 19, italic: true, ink: pack(brush.color, brush.opacity) });
  }

  /** A thin line straight down to the floor: without it nobody can tell where a point is. */
  #drop(at: V3): void {
    const { brush, room } = this.#setting;
    const foot: V3 = [at[0], at[1], room.base[2]];
    if (Math.abs(at[2] - foot[2]) < 0.015 || !at.every(Number.isFinite)) return;
    const ink = pack(brush.colors.muted, 0.85 * brush.opacity);
    this.#pen.line(at, foot, { ink, width: 1.25, dashed: true });
    this.#pen.dot(foot, ink, 1.9);
  }

  /** Something flat with straight edges. */
  #sheet(ring: readonly V3[], color: string, hasEdge: boolean): void {
    if (!ring.every((p) => p.every(Number.isFinite))) return;
    const { brush } = this.#setting;
    const isMany = this.#n > 1;
    this.#sheets.polygon(clipped(ring));
    const fill = pack(calm(color, brush, isMany ? 0.8 : 0.9), brush.opacity * (isMany ? VEIL.many : VEIL.one));
    while (this.#inks.length < this.#sheets.corners) this.#inks.push(fill);
    if (!hasEdge || this.#n > 200) return;
    const ink = pack(isMany ? mix(color, brush.colors.paper, 0.45) : color, brush.opacity);
    this.#pen.path([...ring, ring[0]], { ink, width: isMany ? 1 : brush.width });
  }

  #box({ p, w, h, d }: Extract<Shape, { k: 'box' }>, color: string): void {
    const { brush, room } = this.#setting;
    const isMany = this.#n > 1;
    const [x, y, z = room.out(2, room.base[2])] = p;
    const [a, b] = [room.place([x, y, z]), room.place([x + w, y + h, z + d])];
    this.#crates.add(a, b, pack(calm(color, brush, 0.86), brush.opacity * (isMany ? 1 : VEIL.one)));
    if (isMany) return;
    // its twelve edges
    const look = { ink: pack(color, brush.opacity), width: Math.max(1.25, 0.7 * brush.width) };
    const corner = (bits: number): V3 => [0, 1, 2].map((k) => (bits & (1 << k) ? b[k] : a[k])) as unknown as V3;
    for (let bits = 0; bits < 8; bits++) {
      for (let k = 0; k < 3; k++) {
        if (!(bits & (1 << k))) this.#pen.line(corner(bits), corner(bits | (1 << k)), look);
      }
    }
  }

  #ball({ c, r }: Extract<Shape, { k: 'ball' }>, color: string): void {
    const { brush, room, quick } = this.#setting;
    const isMany = this.#n > 1;
    const middle = c.length > 2 ? c : [...c, room.out(2, room.base[2])];
    const parts = isMany ? Math.max(8, Math.round(40 / Math.cbrt(this.#n))) : quick ? 24 : 48;
    const skin = drape(
      (s, t, to) => {
        const [around, down] = [2 * Math.PI * s, Math.PI * t];
        to[0] = room.into(0, middle[0] + r * Math.sin(down) * Math.cos(around));
        to[1] = room.into(1, middle[1] + r * Math.sin(down) * Math.sin(around));
        to[2] = room.into(2, middle[2] + r * Math.cos(down));
      },
      {
        cols: 2 * parts,
        rows: parts,
        net: isMany ? [NO_THREAD, NO_THREAD, NO_THREAD] : [[0, 12], [0, 6], NO_THREAD],
        quick: quick || isMany
      }
    );
    const ink = pack(calm(color, brush, 0.8), brush.opacity * (isMany ? 1 : 0.62));
    this.#skins.push(dyed(skin, ink, isMany ? 0 : 0.16));
  }

  /** Measured in the box as it looks, where a right angle is a right angle. */
  #angle({ a, o, b }: Extract<Shape, { k: 'angle' }>, color: string): void {
    const { brush, room } = this.#setting;
    const { size } = room;
    const [pa, po, pb] = [a, o, b].map((p) => placed(this.#setting, p));
    const real = (p: V3): V3 => plus(p, po, -1).map((x, k) => x * size[k]) as unknown as V3;
    const [u, v] = [real(pa), real(pb)];
    const [x, w] = [unit(u), unit(v)];
    const y = unit(plus(w, x, -dot(w, x)));
    const turn = Math.atan2(Math.hypot(...cross(x, w)), dot(x, w));
    const r = Math.min(0.12, 0.45 * Math.min(Math.hypot(...u), Math.hypot(...v)));
    if (!(turn > 0) || !(r > 0)) return;
    const at = (p: number, q: number): V3 =>
      po.map((c, k) => c + (x[k] * p + y[k] * q) / size[k]) as unknown as V3;
    const line = { ink: pack(color, brush.opacity), width: Math.max(1.25, 0.75 * brush.width) };
    if (Math.abs(turn - Math.PI / 2) < 1e-3) {
      const side = 0.62 * r;
      this.#pen.path([at(side, 0), at(side, side), at(0, side)], line);
      return;
    }
    const arc = Array.from({ length: 25 }, (_, k) => at(r * Math.cos((turn * k) / 24), r * Math.sin((turn * k) / 24)));
    this.#pen.path(arc, line);
    this.#sheets.polygon(clipped([po, ...arc]));
    while (this.#inks.length < this.#sheets.corners) this.#inks.push(pack(color, 0.25 * brush.opacity));
  }

  /** A brace lies on the left of the way from `a` to `b`, or beside it when that way goes up. */
  #brace(a: V3, b: V3, text: string, ink: number): void {
    const { size } = this.#setting.room;
    const real = plus(b, a, -1).map((x, k) => x * size[k]) as unknown as V3;
    const long = Math.hypot(...real);
    if (!(long > 0)) return;
    const along = unit(real);
    const isUp = Math.abs(along[2]) > 0.9;
    const aside = isUp ? ([Math.SQRT1_2, -Math.SQRT1_2, 0] as V3) : unit(cross([0, 0, 1], along));
    const deep = Math.min(0.085, 0.28 * long);
    /** `s` along the way and `t` away from it. */
    const at = (s: number, t: number): V3 =>
      a.map((c, k) => c + (along[k] * s + aside[k] * (t + 0.02)) / size[k]) as unknown as V3;
    const r = Math.min(deep, long / 4);
    const bend = (p: readonly [number, number], q: readonly [number, number], to: readonly [number, number]) =>
      Array.from({ length: 7 }, (_, i) => {
        const t = i / 6;
        const [x, y, z] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
        return at(x * p[0] + y * q[0] + z * to[0], x * p[1] + y * q[1] + z * to[1]);
      });
    const [half, low] = [long / 2, deep / 2];
    const line = { ink, width: Math.max(1.25, 0.75 * this.#setting.brush.width) };
    this.#pen.path(
      [
        ...bend([0, 0], [0, low], [r, low]),
        ...bend([half - r, low], [half, low], [half, deep]),
        ...bend([half, deep], [half, low], [half + r, low]),
        ...bend([long - r, low], [long, low], [long, 0])
      ],
      line
    );
    if (text) {
      this.#words.push({ ...labelOf(text), at: at(half, deep), from: at(half, 0), size: TEXT, ink });
    }
  }
}
