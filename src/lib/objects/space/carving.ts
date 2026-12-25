import { Draft, type Drawing } from '../../draw/draft';
import { CALM, during, HURRIED, LOST, Patience, Turn } from '../../draw/patience';
import type { Sight } from '../../draw/sight';
import { afresh, TooLong } from '../../math/clock';
import { roughly } from '../../math/num/calculus';
import type { View, ViewOf } from '../../math/world-types';
import type { Room } from './lens';
import type { Piece, Skin } from './model';
import type { Setting } from './setting';
import { isSeen, seenOf } from './sight';
import { finish, solid } from './solid';
import { dressed, netOver } from './surfaces';
import { touching, type Touching } from './touching';

/** Into how many little cubes the box is cut along each side, one after the other. */
const PARTS = [8, 16, 32, 64];
/** Of a family each member gets fewer of them. */
const FEWEST = 24;

/** Every so many values it looks at the clock, and after every single one that takes longer than this (ms). */
const OFTEN = 16;
const LONG = 0.05;
/** Longer than this between two looks (ms), and it is careful with every single value from then on. */
const LONGEST_STEP = 400;
/** Values that take longer than this make a body something that nobody can wait for (ms). */
const SLOW = 0.01;

/** The surface of a body, before it has a colour, and the points where both sides only touch. */
interface Shape extends Touching {
  skin: Skin;
}
const NONE: Touching = { points: [], isMore: false };

/**
 * Where both sides of an equation are the same, or everything inside. It is cut out of little
 * cubes, which get smaller and smaller. There are so many of them that going through all that is
 * known would take too long, so it goes on right where it stopped.
 */
export class Carving extends Draft<Setting, Piece> {
  protected readonly fine = 2;
  protected override readonly grows = 8;
  readonly #patience = new Patience();
  #shape: (Shape & { room: Room; rough: number; hasGaps: boolean }) | undefined;
  /** Where both sides only touch, once somebody has looked for that. */
  #touching: Touching | undefined;
  #work: Generator<undefined, Shape> | undefined;
  /** When it has to stop for now. */
  #end = 0;
  #count = 0;
  #time = 0;
  /** Single values take so long that each of them is watched, and how many of them took too long. */
  #isCareful = false;
  #lost = 0;

  constructor(
    override readonly view: ViewOf<'solid'> & View,
    before = 0
  ) {
    super(view, before);
  }

  get pace(): number {
    return this.#count ? this.#time / this.#count : this.before;
  }

  override first(quick: boolean): number {
    if (this.pace > SLOW) return super.first(quick);
    return quick ? 60 : 120;
  }

  protected passesFor(): readonly number[] {
    const most = PARTS[PARTS.length - 1];
    const parts = Math.max(FEWEST, 8 * Math.round(most / Math.cbrt(this.view.member?.n ?? 1) / 8));
    return [...PARTS.filter((n) => n < parts), parts].map((n) => parts / n);
  }

  protected isSamePlace(a: Setting, b: Setting): boolean {
    return a.room === b.room;
  }

  protected begin({ room }: Setting): number {
    if (this.#shape?.room !== room) this.#work = this.#shape = this.#touching = undefined;
    // only its look has changed
    const rough = this.#shape?.rough;
    return rough ? this.passesFor().indexOf(rough) : 0;
  }

  protected draw(setting: Setting, rough: number, { ms, inHurry }: Turn): Drawing<Piece> | undefined {
    const { room } = setting;
    if (this.#shape?.rough !== rough) {
      // it cannot stop in the middle of a value
      if (inHurry && this.#isCareful) throw CALM;
      const shape = this.#goOn(room, rough, ms);
      if (!shape) return undefined;
      this.#shape = { ...shape, room, rough, hasGaps: this.#lost > 0 };
    }
    const { skin, points, hasGaps } = this.#shape;
    return { picture: dressed(skin, points, setting), hasGaps };
  }

  #goOn(room: Room, rough: number, ms: number): Shape | undefined {
    const start = performance.now();
    this.#end = start + ms;
    if (!this.#work) this.#lost = 0;
    const work = (this.#work ??= this.#carve(room, rough));
    try {
      const step = this.#isCareful
        ? during(new Turn(Infinity, false, false, true), () => work.next())
        : afresh(LONGEST_STEP, () => roughly(() => work.next()));
      if (!step.done) return undefined;
      this.#work = undefined;
      return step.value;
    } catch (e) {
      this.#work = undefined;
      if (this.#isCareful || !(e instanceof TooLong)) throw e;
      this.#isCareful = true;
      return undefined;
    } finally {
      this.#time += performance.now() - start;
    }
  }

  *#carve(room: Room, rough: number): Generator<undefined, Shape> {
    const { op } = this.view;
    const f = this.#asking();
    let n = 0;
    const isOver = () => (++n % OFTEN === 0 || this.pace > LONG) && performance.now() >= this.#end;
    const parts = Math.round(this.passesFor()[0] / rough) * PARTS[0];
    const skin = yield* solid({ f, op }, room, parts, { net: netOver(room), quick: rough > 1, isOver });
    // single points next to a surface can wait, and looking for them takes a while
    if (rough > 1 && (skin.index.length || this.pace > SLOW)) return { skin, ...NONE };
    this.#touching ??= yield* touching({ f, op }, room, isOver);
    return { skin, ...this.#touching };
  }

  /** The function of the view, as patient as it needs to be. */
  #asking(): ViewOf<'solid'>['f'] {
    const { f } = this.view;
    if (!this.#isCareful) {
      return (x, y, z) => {
        this.#count++;
        return f(x, y, z);
      };
    }
    return (x, y, z) => {
      this.#count++;
      const value = this.#patience.wait(() => f(x, y, z));
      if (value !== LOST && value !== HURRIED) return value;
      this.#lost++;
      this.#patience.missed(value);
      return NaN;
    };
  }

  protected look(piece: Piece, { room }: Setting): Sight {
    if (isSeen(piece)) return 'seen';
    return this.#shape?.isMore ? 'thin' : seenOf(this.view, room);
  }
}

/** All of it at once, for whoever cannot wait. `parts`: how many little cubes there are along each side. */
export function carved({ f, op }: ViewOf<'solid'>, setting: Setting, parts: number): Piece {
  const { room, quick } = setting;
  const skin = finish(solid({ f, op }, room, parts, { net: netOver(room), quick }));
  return dressed(skin, finish(touching({ f, op }, room, () => false)).points, setting);
}
