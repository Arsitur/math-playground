import { isIdea } from './ideas';
import { ID_SHAPE } from './ids';
import {
  COLORS,
  type BoardObject,
  type Camera,
  type MathRow,
  type NetData,
  type NoteDoc,
  type NoteNode,
  type ObjectOf,
  type ObjectType
} from './types';

/*
 * Files and clipboards come from outside. Nothing from them reaches the board before every key of
 * every object has been looked at; what does not fit is left out, never repaired by guessing.
 */

/** Something is not what it should be. Caught here; the person only hears how much was left out. */
class Unfit extends Error {}
type Check<T> = (value: unknown) => T;

const unfit = (): never => {
  throw new Unfit();
};
/** Adding 0 turns −0, which JSON does not know, into 0. */
const number =
  (low: number, high: number): Check<number> =>
  (v) =>
    typeof v === 'number' && v >= low && v <= high ? v + 0 : unfit();
const text =
  (longest: number): Check<string> =>
  (v) =>
    typeof v === 'string' && v.length <= longest ? v : unfit();
const flag: Check<boolean> = (v) => (typeof v === 'boolean' ? v : unfit());
const oneOf =
  <T>(...values: readonly T[]): Check<T> =>
  (v) =>
    values.includes(v as T) ? (v as T) : unfit();
const list =
  <T>(check: Check<T>, longest: number): Check<T[]> =>
  (v) =>
    Array.isArray(v) && v.length <= longest ? v.map(check) : unfit();
const pair =
  <A, B>(a: Check<A>, b: Check<B>): Check<[A, B]> =>
  (v) =>
    Array.isArray(v) && v.length === 2 ? [a(v[0]), b(v[1])] : unfit();
const plainObject = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : unfit();

/** Every key of `T` needs a check, so a key added to `types.ts` cannot be forgotten here. */
type Checks<T> = { [K in keyof T]-?: Check<T[K]> };
const missing = Symbol();
const maybe =
  <T>(check: Check<T>): Check<T | undefined> =>
  (v) =>
    v === undefined ? (missing as never) : check(v);

const fields =
  <T>(checks: Checks<T>): Check<T> =>
  (v) => {
    const from = plainObject(v);
    const made: Record<string, unknown> = {};
    for (const key of Object.keys(checks)) {
      const value = checks[key as keyof T](Object.hasOwn(from, key) ? from[key] : undefined);
      if ((value as unknown) !== missing) made[key] = value;
    }
    return made as T;
  };

const record =
  <T>(check: Check<T>, most: number): Check<Record<string, T>> =>
  (v) => {
    const entries = Object.entries(plainObject(v));
    if (entries.length > most) return unfit();
    return Object.fromEntries(
      entries.filter(([k]) => k !== '__proto__').map(([k, value]) => [text(200)(k), check(value)])
    );
  };

/** Far beyond any board, and still exact enough to calculate with. */
const FAR = 1e8;
const place = number(-FAR, FAR);
const side = number(0, 1e6);
const real = number(-1e300, 1e300);
const id: Check<string> = (v) => (typeof v === 'string' && ID_SHAPE.test(v) ? v : unfit());
const color = oneOf(...COLORS);
const source = text(20_000);
const name = text(200);
const range = pair(real, real);

const row = fields<MathRow>({
  id,
  src: source,
  ref: maybe(id),
  color: maybe(color),
  chosen: maybe(flag),
  hidden: maybe(flag),
  as: maybe(
    oneOf(
      'line',
      'dots',
      'strips',
      'bars',
      'fill',
      'arrow',
      'point',
      'heat',
      'contours',
      'field',
      'map',
      'domain',
      'floor'
    )
  ),
  width: maybe(number(0, 200)),
  opacity: maybe(number(0, 1))
});
const rows = list(row, 500);

/** Attributes of writing: plain values, and no addresses that would run something. */
const attribute: Check<unknown> = (v) => {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return v + 0;
  if (typeof v === 'string') return /^\s*(javascript|vbscript|data):/i.test(v) ? '' : source(v);
  if (Array.isArray(v)) return list(attribute, 1000)(v);
  return record(attribute, 100)(v);
};
const kindName: Check<string> = (v) =>
  typeof v === 'string' && /^[A-Za-z_][\w-]{0,40}$/.test(v) ? v : unfit();

/** Writing is nested, so it is counted on the way: no endless depth, no endless length. */
function writing(v: unknown): NoteDoc {
  let left = 50_000;
  const node = (v: unknown, depth: number): NoteNode => {
    if (depth > 40 || left-- <= 0) return unfit();
    return fields<NoteNode>({
      type: kindName,
      attrs: maybe(record(attribute, 100)),
      content: maybe(list((child) => node(child, depth + 1), 20_000)),
      marks: maybe(
        list(fields({ type: kindName, attrs: maybe(record(attribute, 100)) }), 50) as Check<
          NonNullable<NoteNode['marks']>
        >
      ),
      text: maybe(text(200_000))
    })(v);
  };
  const doc = node(v, 0);
  return doc.type === 'doc' ? (doc as NoteDoc) : unfit();
}

type Own<T extends ObjectType> = Omit<ObjectOf<T>, 'type' | 'id' | 'idea' | 'born'>;
const box = { x: place, y: place, w: side, h: side };

/** Neurons in every layer: whole numbers, an input and an output at least, and not too many. */
const layers: Check<number[]> = (v) => {
  const all = list(number(1, 512), 16)(v);
  const numbers = all.reduce((sum, to, l) => (l === 0 ? 0 : sum + (all[l - 1] + 1) * to), 0);
  return all.length >= 2 && all.every(Number.isInteger) && numbers <= 400_000 ? all : unfit();
};

const points: Check<number[]> = (v) => {
  const pts = list(number(-FAR, FAR), 300_000)(v);
  return pts.length >= 3 && pts.length % 3 === 0 ? pts : unfit();
};

const CHECKS: { [T in ObjectType]: Check<Own<T>> } = {
  note: fields<Own<'note'>>({
    ...box,
    doc: writing,
    size: number(1, 2000),
    font: oneOf('serif', 'sans', 'hand'),
    color,
    fixed: flag
  }),
  plane: fields<Own<'plane'>>({
    ...box,
    view: fields({ x0: real, x1: real, y0: real, y1: real }),
    names: pair(name, name),
    rows,
    grid: oneOf('lines', 'dots', 'none'),
    axes: flag,
    even: flag,
    ticks: pair(oneOf('plain', 'pi', 'none'), oneOf('plain', 'pi', 'none')),
    bare: maybe(flag),
    tie: maybe(fields({ x: maybe(name), y: maybe(name), scale: maybe(name) }))
  }),
  space: fields<Own<'space'>>({
    ...box,
    range: fields({ x: range, y: range, z: range }),
    names: (v) =>
      Array.isArray(v) && v.length === 3 ? [name(v[0]), name(v[1]), name(v[2])] : unfit(),
    rows,
    eye: fields({ theta: real, phi: real, zoom: real }),
    even: flag,
    grid: flag
  }),
  maps: fields<Own<'maps'>>({
    ...box,
    name,
    range,
    rows,
    ranges: record(range, 500),
    same: maybe((v) => (v === true ? v : range(v))),
    at: real,
    step: maybe(real),
    mode: oneOf('point', 'neighbours', 'all')
  }),
  table: fields<Own<'table'>>({
    ...box,
    name,
    values: list(real, 5000),
    typed: maybe(record(name, 5000)),
    rows,
    changes: maybe(flag)
  }),
  cells: fields<Own<'cells'>>({
    ...box,
    rows,
    numbers: flag,
    scale: oneOf('signed', 'range'),
    same: maybe(flag),
    zoom: number(0.05, 100),
    labels: maybe(
      fields({ rows: maybe(list(name, 2000)), cols: maybe(list(name, 2000)) })
    )
  }),
  net: fields<Own<'net'>>({
    ...box,
    name,
    layers,
    activation: oneOf('tanh', 'relu', 'sigmoid', 'linear'),
    params: list(real, 400_000),
    data: fields<NetData>({
      kind: oneOf('circle', 'xor', 'moons', 'spiral', 'line', 'curve', 'board'),
      noise: number(0, 1e6),
      seed: real,
      row: maybe(row),
      range: maybe(range)
    }),
    rate: number(0, 1e6),
    adam: maybe(flag),
    step: number(0, 1e15),
    history: list(real, 100_000)
  }),
  ink: fields<Own<'ink'>>({
    ...box,
    pts: points,
    of: pair(side, side),
    color,
    size: number(0.05, 2000),
    pen: oneOf('pen', 'marker')
  }),
  shape: fields<Own<'shape'>>({
    ...box,
    kind: oneOf('line', 'arrow', 'rect', 'ellipse'),
    color,
    size: number(0.05, 2000),
    fill: flag,
    dash: flag,
    flip: pair(flag, flag)
  }),
  image: fields<Own<'image'>>({
    ...box,
    picture: (v) => (typeof v === 'string' && /^[0-9a-f]{32}$/.test(v) ? v : unfit()),
    of: pair(number(1, 1e5), number(1, 1e5))
  }),
  idea: fields<Own<'idea'>>({
    ...box,
    title: text(500),
    mood: oneOf('none', 'question', 'insight', 'true', 'false'),
    color,
    style: maybe(oneOf('frame', 'header'))
  }),
  thread: fields<Own<'thread'>>({
    ...box,
    a: id,
    b: id,
    label: text(500),
    kind: oneOf('link', 'branch', 'view'),
    lines: maybe(list(pair(id, id), 20_000))
  })
};

/** One object, or null when it is not one this board knows. */
export function readObject(value: unknown): BoardObject | null {
  try {
    const from = plainObject(value);
    const type = from.type as ObjectType;
    if (typeof type !== 'string' || !Object.hasOwn(CHECKS, type)) return null;
    const idea = from.idea === null || from.idea === undefined ? null : id(from.idea);
    const born = typeof from.born === 'number' ? number(0, 1e14)(from.born) : 0;
    // the kind was looked up by the same `type` that is written back here
    return { id: id(from.id), type, idea, born, ...CHECKS[type](from) } as BoardObject;
  } catch (problem) {
    if (problem instanceof Unfit) return null;
    throw problem;
  }
}

/** Larger boards than this are not a board but an accident. */
const MOST = 100_000;

/**
 * Reads a list of objects from outside. `left` counts what did not fit. Everything that refers
 * to something that is not there is set right: ideas that do not exist, threads without ends.
 */
export function readObjects(value: unknown): { objects: BoardObject[]; left: number } {
  if (!Array.isArray(value) || value.length > MOST) return { objects: [], left: 0 };
  const known = new Map<string, BoardObject>();
  let left = 0;
  for (const item of value) {
    const object = readObject(item);
    if (object && !known.has(object.id)) known.set(object.id, object);
    else left++;
  }
  const ideaOf = (o: BoardObject) => (o.idea === null ? undefined : known.get(o.idea));
  for (const [key, object] of known) {
    const home = ideaOf(object);
    let ok = home !== undefined && isIdea(home);
    // an idea cannot be inside itself, not even in a roundabout way
    for (let up = home, steps = 0; ok && up; up = ideaOf(up)) {
      if (up.id === key || steps++ > 1000) ok = false;
    }
    if (object.idea !== null && !ok) known.set(key, { ...object, idea: null });
  }
  const objects = [...known.values()].filter((o) => {
    if (o.type !== 'thread' || (known.has(o.a) && known.has(o.b) && o.a !== o.b)) return true;
    left++;
    return false;
  });
  return { objects, left };
}

export function readCamera(value: unknown): Camera | null {
  try {
    return fields<Camera>({ x: place, y: place, z: number(0.01, 100) })(value);
  } catch {
    return null;
  }
}

export const readName = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null;

export const readTime = (value: unknown): number | null =>
  typeof value === 'number' && value > 0 && value < 1e14 ? value : null;

export const MAX_TAGS = 12;
export const MAX_TAG_LENGTH = 24;

/** Cleans board tags: trims, collapses whitespace, caps length/count, case-insensitively dedupes. */
export function sanitizeTags(tags: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH).trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export const readPinned = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' && value ? true : undefined;

export const readTags = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const cleaned = sanitizeTags(value);
  return cleaned.length > 0 ? cleaned : undefined;
};
