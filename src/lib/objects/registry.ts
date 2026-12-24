import type { Component } from 'svelte';
import type { Gesture } from '../board/store.svelte';
import type { BoardObject, ObjectOf, ObjectType, Point } from '../board/types';
import type { Line } from '../math/world-types';

/** The parts of a `Line` an object knows by itself; the board fills in the rest. */
export type OwnLine = Pick<Line, 'id' | 'src' | 'order'> & Partial<Pick<Line, 'color' | 'coords' | 'ref' | 'fn'>>;

/**
 * Everything the board needs to know about a kind of object. To add a new kind: write its type in
 * `board/types.ts`, a component, and one of these; then list it in `objects/index.ts`.
 */
export interface Kind<T extends ObjectType = ObjectType> {
  type: T;
  /** "Plane". Shown in menus. */
  label: string;
  /** Lucide icon (or any component that takes `size`). */
  icon: Component<{ size?: number | string; strokeWidth?: number | string }>;
  /** Fills a `w` × `h` box in board units. Not used for ink and threads, which are painted. */
  view?: Component<{ object: ObjectOf<T> }>;
  /** Shown at the side while exactly one object of this kind is selected. */
  panel?: Component<{ object: ObjectOf<T> }>;
  /** Extra controls in the small bar that floats above a selected object. */
  bar?: Component<{ object: ObjectOf<T> }>;
  /** Extra controls in that bar while several objects are selected, all of this kind. */
  many?: Component<{ objects: readonly ObjectOf<T>[] }>;
  /**
   * A fresh object. The board assigns `id`, `idea`, `born`. `how` is the tool or menu entry that
   * asked for it, for kinds that can start in more than one way (a note: `text` or `math`).
   */
  create?(
    at: Point,
    init?: Partial<ObjectOf<T>>,
    how?: string
  ): Omit<ObjectOf<T>, 'id' | 'idea' | 'born'>;
  /** Lines of math it contains, in reading order. */
  lines?(object: ObjectOf<T>): OwnLine[];
  /** The change that replaces the source of one of its lines. */
  setLine?(object: ObjectOf<T>, line: string, src: string): Partial<ObjectOf<T>>;
  /**
   * Called on a copy: passes every id kept inside the object (its lines, and references to other
   * lines or objects) through `fresh`, which returns the new id, or the same one when the thing
   * it points to was not copied along.
   */
  rename?(object: ObjectOf<T>, fresh: (id: string) => string): ObjectOf<T>;
  resize: 'free' | 'width' | 'keep' | 'none';
  min?: { w: number; h: number };
  /**
   * Its size was changed by hand, together with that of the ones `along`. What follows from that
   * is part of the same step.
   */
  resized?(
    object: ObjectOf<T>,
    before: ObjectOf<T>,
    edit: Gesture,
    along: ReadonlySet<string>
  ): void;
  /**
   * It has more to show than fits in its box, like a slider beside a line. While somebody is
   * busy with it, nothing next to it may cover that.
   */
  reaches?: boolean;
  /** Double click (or Enter) goes inside it: typing in a note, moving around in a plane. */
  inside?: boolean;
  /** Plain words in it, for search and for the list of ideas. */
  words?(object: ObjectOf<T>): string;
}

const kinds = new Map<ObjectType, Kind>();

export function register<T extends ObjectType>(kind: Kind<T>): void {
  kinds.set(kind.type, kind as unknown as Kind);
}

export function kindOf<T extends BoardObject>(object: T): Kind<T['type']> {
  const kind = kinds.get(object.type);
  if (!kind) throw new Error(`Unknown object kind: ${object.type}`);
  return kind as unknown as Kind<T['type']>;
}

export const findKind = (type: ObjectType): Kind | undefined => kinds.get(type);
export const allKinds = (): Kind[] => [...kinds.values()];
