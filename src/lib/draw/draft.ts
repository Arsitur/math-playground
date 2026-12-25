import type { View } from '../math/world-types';
import { CALM, LATER, NEVER, Turn } from './patience';
import type { Sight } from './sight';

/** All the time there is for one picture (ms). When every value holds up the page there is less. */
const LONGEST = 30_000;
const LONGEST_WHEN_SLOW = 12_000;
const SLOW = 30;
/** While something moves nobody waits longer than this for more than a first idea of it (ms). */
const SMOOTH = 24;

/** Where and how something should be drawn. */
export interface Wanted {
  /** Something is moving: rather soon than perfect. */
  readonly quick?: boolean;
}

/** A picture that is finished, but maybe a coarse one. */
export interface Drawing<Picture> {
  picture: Picture;
  /** Some of it is missing, because it took too long. */
  hasGaps: boolean;
}

/**
 * A picture that takes its time.
 *
 * A curve can be the area under another area, and then every single value of it takes a while.
 * Drawn in one go it would hold up the whole board, so it is drawn bit by bit: first in large
 * steps, and then finer and finer.
 */
export abstract class Draft<Setting extends Wanted, Picture> {
  /** The best picture so far, and what it is for: maybe not yet what is wanted now. */
  picture: Picture | undefined;
  drawnFor: Setting | undefined;
  /** How many times coarser than it should be it is. */
  rough = Infinity;
  hasGaps = false;
  /** What can be seen of it, once it is finished. */
  sight: Sight | undefined;
  /**
   * - `open`: there is more to do
   * - `done`: for what was asked, which may be coarse while something moves
   * - `stopped`: nobody would wait for the rest
   */
  state: 'open' | 'done' | 'stopped' = 'open';
  /** It goes on when nobody does anything: before that it would hold up the page. */
  waits = false;
  /** How many passes it has behind it. Those who have the least go first. */
  passes = 0;

  #wanted: Setting | undefined;
  /** What the picture should be made for, and what it was made for. */
  #key = '';
  #made = '';
  /** How coarse each pass is, and before which one it stops for now. */
  #all: readonly number[] = [];
  #until = 0;
  #spent = 0;

  /** `before`: how long one value took before something has changed (ms). */
  constructor(
    readonly view: View,
    readonly before = 0
  ) {}

  /** How long one value takes (ms), as far as that is known. */
  abstract get pace(): number;
  /** Nobody sees that it is this much coarser than it should be. */
  protected abstract readonly fine: number;
  /** Every pass takes about so many times as long as the one before. */
  protected readonly grows: number = 3;
  /** How many times coarser than it should be it is drawn at first, and then. */
  protected abstract passesFor(setting: Setting): readonly number[];
  /** Whether both are about the same place. */
  protected abstract isSamePlace(a: Setting, b: Setting): boolean;
  /**
   * Something has changed. Returns the pass to begin with: most of it may be there already when the
   * picture before `wasFine`.
   */
  protected abstract begin(setting: Setting, wasFine: boolean): number;
  /** Goes on with a pass for as long as it has the turn. Undefined or `LATER` when it is not finished then. */
  protected abstract draw(setting: Setting, rough: number, turn: Turn): Drawing<Picture> | undefined;
  /** What can be seen of a finished picture. */
  protected abstract look(picture: Picture, setting: Setting, turn: Turn): Sight | undefined;

  /** How long the first bit of it may hold up the page (ms), so that there is something to see at once. */
  first(quick: boolean): number {
    // when a number moves and there is nothing to see before that, when only the plane does, and else
    return quick ? (this.picture ? 24 : 60) : 12;
  }

  /** Whether the picture is for what is wanted now. */
  get isThere(): boolean {
    const [wanted, now] = [this.#wanted, this.drawnFor];
    return this.picture !== undefined && !!wanted && !!now && this.isSamePlace(now, wanted) && this.#made === this.#key;
  }

  /** It looks like it should, or nobody sees the difference. */
  get isFine(): boolean {
    return this.isThere && this.rough <= this.fine;
  }

  /** Nothing better will come, and it is not what it should be. */
  get isPoor(): boolean {
    return this.state === 'stopped' && (this.rough > this.fine || this.hasGaps);
  }

  /**
   * What it should show. `key` is everything it depends on apart from the place. True when there
   * is more to do now.
   */
  aim(setting: Setting, key: string): boolean {
    const { quick = false } = setting;
    const isSame = !!this.#wanted && this.isSamePlace(setting, this.#wanted) && key === this.#key;
    if (isSame && (quick || this.#until === this.#all.length)) return false;
    if (!isSame) {
      this.#all = this.passesFor(setting);
      this.#key = key;
      this.sight = undefined;
      this.passes = this.begin(setting, this.rough <= this.fine);
    }
    this.#wanted = setting;
    // nobody sees the difference as long as something moves
    const isFine = this.#all.findIndex((rough) => rough <= this.fine) + 1;
    this.#until = quick ? Math.max(isFine, Math.min(this.passes + 1, this.#all.length)) : this.#all.length;
    this.#spent = 0;
    this.state = 'open';
    this.waits = false;
    return true;
  }

  /**
   * Goes on for so many milliseconds. True when there is something new to see or to say. `inHurry`:
   * somebody does something. Then it stops when nobody would see a difference any more, and a
   * single value may not hold up the page for long.
   */
  work(ms: number, inHurry = false): boolean {
    const setting = this.#wanted;
    if (this.state !== 'open' || !setting || ms <= 0) return false;
    const { quick = false } = setting;
    const start = performance.now();
    const turn = (ms: number) => new Turn(ms, inHurry || quick, quick);
    let isNew = false;
    this.waits = false;
    try {
      for (let left = ms; this.passes < this.#until; ) {
        const begun = performance.now();
        const rough = this.#all[this.passes];
        const drawing = this.draw(setting, rough, turn(left));
        if (!drawing) break;
        this.picture = drawing.picture;
        [this.drawnFor, this.#made, this.rough, this.hasGaps] = [setting, this.#key, rough, drawing.hasGaps];
        this.passes++;
        isNew = true;
        const now = performance.now();
        left = start + (quick ? Math.min(ms, SMOOTH) : ms) - now;
        if ((inHurry && this.isFine) || left <= (quick ? this.grows * (now - begun) : 0)) break;
      }
      if (this.passes >= this.#until && this.picture) {
        if (this.passes === this.#all.length) this.sight = this.look(this.picture, setting, turn(ms));
        this.state = this.hasGaps && !quick ? 'stopped' : 'done';
        return true;
      }
    } catch (e) {
      if (e === CALM) this.waits = true;
      else if (e !== LATER) {
        this.state = 'stopped';
        // there may be one already, with nothing on it
        this.picture = undefined;
        if (e !== NEVER) throw e;
      }
    } finally {
      this.#spent += performance.now() - start;
    }
    // while something moves the next one is on its way already
    if (quick && this.isThere) this.state = 'done';
    if (this.#spent > (this.pace > SLOW ? LONGEST_WHEN_SLOW : LONGEST)) this.state = 'stopped';
    return isNew || this.state !== 'open';
  }
}
