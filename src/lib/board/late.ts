import { isInputPending } from '../draw/input';
import type { World } from '../math';
import { easel, type Errand } from '../objects/easel';

/**
 * How long a line may take (ms), first and then. Not every browser can tell that somebody wants
 * something, so the page has a chance to go on in between.
 */
const TRIES = [300, 1000, Infinity];
/** So often it is enough that the pointer moves to stop it, or else it might never come to an end. */
const STOPS = 3;

/** Works out the lines that are late, one after the other, as soon as nobody does anything. */
export class Latecomers implements Errand {
  state: Errand['state'] = 'done';
  readonly waits = true;
  readonly pace = 0;
  // before any drawing: some of them are made of these lines
  readonly passes = -1;
  readonly #world: World;
  /** Which of the tries this is, and how many lines in a row have taken longer. */
  #try = 0;
  #misses = 0;
  /** How often in a row somebody did something meanwhile. */
  #stops = 0;

  constructor(world: World) {
    this.#world = world;
  }

  /** There may be some of them. */
  begin(): void {
    if (!this.#world.waiting || this.state === 'open') return;
    this.state = 'open';
    easel.begin(this, () => {}, false);
  }

  work(): boolean {
    let isStopped = false;
    const isDone = this.#world.goOn(TRIES[this.#try], () => (isStopped = isInputPending(this.#stops < STOPS)));
    this.#stops = isStopped ? this.#stops + 1 : 0;
    const { waiting } = this.#world;
    if (isDone) this.#misses = 0;
    else if (!isStopped && ++this.#misses >= waiting) {
      // none of them is any quicker
      this.#try = Math.min(this.#try + 1, TRIES.length - 1);
      this.#misses = 0;
    }
    if (!waiting) this.#try = this.#misses = 0;
    this.state = waiting ? 'open' : 'done';
    // whoever shows a line hears about it from the world
    return false;
  }
}
