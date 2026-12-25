import { beat, ifQuick } from '../math/clock';
import { roughly } from '../math/num/calculus';
import type { View } from '../math/world-types';
import type { Asked, Wrap } from './around';
import { Draft, type Drawing, type Wanted } from './draft';
import { memoryOf, type Memory } from './memory';
import { Breath, during, type Turn } from './patience';
import type { Sight } from './sight';

/** How one kind of picture is drawn: on a plane, or in space. */
export interface Craft<Setting extends Wanted, Picture> {
  /** Puts something around everything that is asked for a picture. The same view when nothing is. */
  around(view: View, setting: Setting, wrap: Wrap): readonly [View, Setting];
  /** Draws a view, so many times coarser than it should be. */
  draw(view: View, setting: Setting, rough: number): Picture;
  /** How coarse it is drawn at first, and then. */
  passes(view: View): readonly number[];
  /** Nobody sees that it is this much coarser than it should be. */
  fine: number;
  isSamePlace(a: Setting, b: Setting): boolean;
  /** How much of what a picture needs is known when there is one of something else, from 0 to 1. */
  share(before: Setting, now: Setting): number;
  /** What can be seen of it. */
  look(view: View, picture: Picture, setting: Setting): Sight | undefined;
  /** The same for somebody who points at it, and may have to wait. */
  patient?(picture: Picture, breath: Breath): Picture;
  /** The same picture where it is in another place. */
  moved(picture: Picture, from: Setting, to: Setting): Picture;
  /** Only what there is to see: nobody may ask it anything, the math behind it is gone. */
  silent(picture: Picture): Picture;
  /** What takes long is drawn in one go when it is done after so many milliseconds. */
  atOnce(quick: boolean): number;
  /** Some are always drawn bit by bit, in a way of their own. */
  begin?(view: View, before: number): Draft<Setting, Picture> | undefined;
}

/** Whether a picture asks a function, which may take its time. */
export function isAsking<S extends Wanted, P>(craft: Craft<S, P>, view: View, setting: S): boolean {
  const [wrapped, same] = craft.around(view, setting, { one: (f) => f, more: (f) => f });
  return wrapped !== view || same !== setting;
}

/** Every so many values somebody looks at the clock. */
const OFTEN = 16;

/** The picture of a view, unless that takes longer than so many milliseconds. */
export function soon<S extends Wanted, P>(craft: Craft<S, P>, view: View, setting: S, ms: number): P | undefined {
  if (ms <= 0) return undefined;
  let n = 0;
  const watched = craft.around(view, setting, {
    one: (f) => (u) => {
      if (++n % OFTEN === 0) beat();
      return f(u);
    },
    more: (f) => (x, y, z) => {
      if (++n % OFTEN === 0) beat();
      return z === undefined ? f(x, y) : f(x, y, z);
    }
  });
  return ifQuick(ms, () => roughly(() => craft.draw(...watched, 1)), () => undefined);
}

/** When so much of it is known, it does not have to begin with a coarse picture again. */
const MOST_OF_IT = 0.6;

/**
 * Draws bit by bit what does not know about that.
 *
 * What the functions say is remembered, and when the time is over for now the drawing just stops
 * wherever it is. Next time it begins again from the start, and is back at the same place at once.
 * After a plane was moved or zoomed most of the values are known as well: they belong to the same
 * places.
 */
export class Sketch<Setting extends Wanted, Picture> extends Draft<Setting, Picture> {
  readonly #craft: Craft<Setting, Picture>;
  /** Of all functions that it has asked. */
  readonly #memories = new Set<Memory<unknown>>();
  readonly #breath = new Breath();
  #count = 0;
  #time = 0;

  constructor(craft: Craft<Setting, Picture>, view: View, before = 0) {
    super(view, before);
    this.#craft = craft;
  }

  protected get fine(): number {
    return this.#craft.fine;
  }

  get pace(): number {
    return this.#count ? this.#time / this.#count : this.before;
  }

  protected passesFor(): readonly number[] {
    return this.#craft.passes(this.view);
  }

  protected isSamePlace(a: Setting, b: Setting): boolean {
    return this.#craft.isSamePlace(a, b);
  }

  protected begin(setting: Setting, wasFine: boolean): number {
    for (const memory of this.#memories) memory.tidy();
    const isKnown = wasFine && this.drawnFor && this.#craft.share(this.drawnFor, setting) > MOST_OF_IT;
    return isKnown ? this.passesFor().length - 1 : 0;
  }

  /** What is drawn, with functions that remember. */
  #remembering(setting: Setting): readonly [View, Setting] {
    const of = <T>(f: Asked<T> | ((x: number) => T), nothing: T): Memory<T> => {
      const memory = memoryOf(f, nothing);
      this.#memories.add(memory);
      return memory;
    };
    return this.#craft.around(this.view, setting, {
      one: (f, nothing) => of(f, nothing).one,
      more: (f, nothing) => of(f, nothing).more
    });
  }

  #during<T>(turn: Turn, run: () => T): T {
    try {
      return during(turn, run);
    } finally {
      this.#count += turn.count;
      this.#time += turn.time;
      [turn.count, turn.time] = [0, 0];
    }
  }

  protected draw(setting: Setting, rough: number, turn: Turn): Drawing<Picture> {
    const [view, own] = this.#remembering(setting);
    const picture = this.#during(turn, () => this.#craft.draw(view, { ...own, quick: false }, rough));
    return { picture: this.#craft.patient?.(picture, this.#breath) ?? picture, hasGaps: turn.lost > 0 };
  }

  protected look(picture: Picture, setting: Setting, turn: Turn): Sight | undefined {
    const [view, own] = this.#remembering(setting);
    return this.#during(turn, () => this.#craft.look(view, picture, own));
  }
}
