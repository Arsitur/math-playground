/**
 * What a board is made of. Plain JSON: everything here is saved, exported and undone as is.
 *
 * Positions and sizes are in board units: CSS pixels at 100% zoom, `x`/`y` is the top-left corner.
 */

export type Color =
  | 'ink'
  | 'blue'
  | 'teal'
  | 'green'
  | 'yellow'
  | 'orange'
  | 'red'
  | 'pink'
  | 'purple'
  | 'gray';

export const COLORS: readonly Color[] = [
  'ink',
  'blue',
  'teal',
  'green',
  'yellow',
  'orange',
  'red',
  'pink',
  'purple',
  'gray'
];

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  w: number;
  h: number;
}

export interface Base extends Box {
  id: string;
  type: string;
  /** The idea this lives in, or null on the open board. Decides which names it can see. */
  idea: string | null;
  /** When it was made (ms). The trail is told in this order. */
  born: number;
}

/** A line of math owned by an object other than a note. */
export interface MathRow {
  id: string;
  /** LaTeX. */
  src: string;
  /**
   * Shows a line that lives elsewhere (a note line dropped on a plane). The reference stays
   * live; `src` is a copy to fall back on if the original is deleted.
   */
  ref?: string;
  color?: Color;
  /**
   * Somebody picked that colour. Otherwise it is only a suggestion: a line that has a colour where
   * it was written keeps it, and fields and heat maps use a scale of their own.
   */
  chosen?: boolean;
  hidden?: boolean;
  /** How to draw it, when the default guess is not what the person wants. */
  as?:
    | 'line'
    | 'dots'
    | 'strips'
    | 'bars'
    | 'fill'
    | 'arrow'
    | 'point'
    | 'heat'
    | 'contours'
    | 'field'
    | 'map'
    | 'domain'
    | 'floor';
  width?: number;
  opacity?: number;
}

export interface NoteObject extends Base {
  type: 'note';
  /** ProseMirror JSON, see `objects/note/schema.ts`. */
  doc: NoteDoc;
  /** Font size in board units. */
  size: number;
  font: 'serif' | 'sans' | 'hand';
  color: Color;
  /** False: as wide as the text. True: `w` was set by hand and text wraps. */
  fixed: boolean;
}

export interface NoteNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: NoteNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}
export interface NoteDoc extends NoteNode {
  type: 'doc';
}

export interface PlaneObject extends Base {
  type: 'plane';
  /** The part of the plane that is visible. */
  view: { x0: number; x1: number; y0: number; y1: number };
  /** Names of the axes, `x` and `y` unless changed. */
  names: [string, string];
  rows: MathRow[];
  grid: 'lines' | 'dots' | 'none';
  axes: boolean;
  /** One unit is the same length on both axes. */
  even: boolean;
  /** Numbers along the axis: plain, or in multiples of π. */
  ticks: ['plain' | 'pi' | 'none', 'plain' | 'pi' | 'none'];
  /** Curves without their names next to them. */
  bare?: boolean;
  /** Planes that share a tie move together. `x`/`y`: same range. `scale`: same unit length. */
  tie?: { x?: string; y?: string; scale?: string };
}

export interface SpaceObject extends Base {
  type: 'space';
  range: { x: [number, number]; y: [number, number]; z: [number, number] };
  names: [string, string, string];
  rows: MathRow[];
  /**
   * Where it is seen from: `theta` turns it around its upright axis, `phi` is how far down from
   * straight above, both in radians. `zoom` is 1 when all of it just fits.
   */
  eye: { theta: number; phi: number; zoom: number };
  /** One unit is the same length on all three axes. Otherwise the ranges fill a cube. */
  even: boolean;
  grid: boolean;
}

/** Number lines under one another: `x`, then `h = x^2`, then `g = sin h` … */
export interface MapsObject extends Base {
  type: 'maps';
  /** The first line runs over this. */
  name: string;
  range: [number, number];
  rows: MathRow[];
  /** Visible range of each line below the first; missing means automatic. */
  ranges: Record<string, [number, number]>;
  /** One range for all lines, so that lengths can be compared: `true` finds it by itself. */
  same?: true | [number, number];
  /** The point being followed, for as long as `name` is not a number on the board. */
  at: number;
  /** The small step away from it, when the board has none. Missing means automatic. */
  step?: number;
  mode: 'point' | 'neighbours' | 'all';
}

export interface TableObject extends Base {
  type: 'table';
  /** First column: the quantity that is given different values. */
  name: string;
  values: number[];
  /** How a value was typed, when not as a plain number: `pi/2`. By the number itself. */
  typed?: Record<string, string>;
  rows: MathRow[];
  /** Shows the change from one row to the next as well. */
  changes?: boolean;
}

/** Matrices as coloured cells, next to one another. It is as large as what is in it. */
export interface CellsObject extends Base {
  type: 'cells';
  rows: MathRow[];
  /** Writes the numbers into the cells, where there is room. */
  numbers: boolean;
  /** Colour scale: around zero, or from low to high. */
  scale: 'signed' | 'range';
  /** One scale for all of them. Otherwise each has its own. */
  same?: boolean;
  /** How much larger than usual everything is. */
  zoom: number;
  /** Words along the rows and the columns of those that have as many. */
  labels?: { rows?: string[]; cols?: string[] };
}

/** A small neural network that can be trained and used as a function on the board. */
export interface NetObject extends Base {
  type: 'net';
  /** Name of the function it defines: `N(x, y)`. */
  name: string;
  /** Neurons per layer, inputs and outputs included. */
  layers: number[];
  activation: 'tanh' | 'relu' | 'sigmoid' | 'linear';
  /** Weights then biases, layer by layer. As many as the layers need; otherwise it starts anew. */
  params: number[];
  data: NetData;
  /** The learning rate: how far one step goes. */
  rate: number;
  /** Every weight finds a pace of its own (Adam). Otherwise they all go straight downhill. */
  adam?: boolean;
  /** Steps so far. */
  step: number;
  /** The loss on the way, evenly spaced: see `math/net/history.ts`. */
  history: number[];
}

/** What a network learns: points that come with the app, or a function from the board. */
export interface NetData {
  kind: 'circle' | 'xor' | 'moons' | 'spiral' | 'line' | 'curve' | 'board';
  /** How far the points are away from where they belong, on average. */
  noise: number;
  /** Another one gives other points. */
  seed: number;
  /** Of `board`: the function, tied to the line where it is written. */
  row?: MathRow;
  /** Of `board`: where it is looked at, the same for every input. Missing means automatic. */
  range?: [number, number];
}

export interface InkObject extends Base {
  type: 'ink';
  /** x, y, pressure, x, y, pressure … relative to the object, at its original size `of`. */
  pts: number[];
  of: [w: number, h: number];
  color: Color;
  size: number;
  pen: 'pen' | 'marker';
}

export interface ShapeObject extends Base {
  type: 'shape';
  kind: 'line' | 'arrow' | 'rect' | 'ellipse';
  color: Color;
  size: number;
  fill: boolean;
  dash: boolean;
  /** Lines run from corner to corner; these say from which. */
  flip: [x: boolean, y: boolean];
}

export interface ImageObject extends Base {
  type: 'image';
  /** Key of the picture in the picture store. */
  picture: string;
  /** Natural size, to keep proportions. */
  of: [w: number, h: number];
}

/** A region with a title and its own names, or a clean section header with a divider line. */
export interface IdeaObject extends Base {
  type: 'idea';
  title: string;
  mood: 'none' | 'question' | 'insight' | 'true' | 'false';
  color: Color;
  /** `header`: title + underline rule (single click). `frame`: enclosing box (drag or wrap). */
  style?: 'frame' | 'header';
}

/** A line from one object to another: "this came from that". Has no box of its own. */
export interface ThreadObject extends Base {
  type: 'thread';
  a: string;
  b: string;
  label: string;
  /** `branch`: b started as a copy of a. `view`: b shows a. `link`: drawn by hand. */
  kind: 'link' | 'branch' | 'view';
  /** Of a branch: the lines that were copied, each with its copy, to tell what has changed since. */
  lines?: [was: string, is: string][];
}

export type BoardObject =
  | NoteObject
  | PlaneObject
  | SpaceObject
  | MapsObject
  | TableObject
  | CellsObject
  | NetObject
  | InkObject
  | ShapeObject
  | ImageObject
  | IdeaObject
  | ThreadObject;

export type ObjectType = BoardObject['type'];
export type ObjectOf<T extends ObjectType> = Extract<BoardObject, { type: T }>;

export interface Camera extends Point {
  /** Board coordinates of the top-left corner of the screen are `x`, `y`; `z` is the zoom. */
  z: number;
}

export interface BoardFile {
  /** Format version. Bump it together with a migration in `persist.ts`. */
  v: 1;
  id: string;
  name: string;
  made: number;
  changed: number;
  /** Back to front. */
  objects: BoardObject[];
  camera: Camera;
  /** Optional pin flag for keeping boards at the top of the list. */
  pinned?: boolean;
  /** Optional organization tags (trimmed, case-insensitively deduplicated). */
  tags?: string[];
}
