import { untrack } from 'svelte';
import { board, live } from '../../board/current.svelte';
import { clamp } from '../../board/geometry';
import type { BoardObject, Camera, ThreadObject } from '../../board/types';
import { shell } from '../../ui/shell.svelte';
import { toldBy } from '../branch/told';
import { nameOfLine } from '../glimpse';
import { lookAt, lookAtAll } from '../view';
import { graphFrom } from './board-graph';
import type { Words } from './say';
import { thenFrom, wayTo } from './way';

/** What the reasons on a way are told with. */
export const words: Words = {
  nameOf: nameOfLine,
  differenceOf(from, branch) {
    for (const o of board.objects.values()) {
      if (isBranch(o) && o.a === from && o.b === branch) return toldBy(o);
    }
    return '';
  }
};
const isBranch = (o: BoardObject): o is ThreadObject => o.type === 'thread' && o.kind === 'branch';

/** Walking the way that led to something. The board is the stage for it. */
class Walk {
  /** What it is about, or null while there is no walk. */
  here = $state<string | null>(null);
  /** The station that is being looked at. Null: the whole way at once. */
  at = $state<number | null>(null);
  #before: {
    camera: Readonly<Camera>;
    selection: readonly string[];
    left: typeof shell.left;
  } | null = null;

  readonly #graph = $derived.by(() => {
    if (this.here === null) return null;
    // whatever has changed on the board may have changed the way
    void board.log.steps;
    return untrack(() => graphFrom(board.objects, live));
  });

  /** The stations, the first one first. The last one is here. */
  readonly steps = $derived(this.#graph ? untrackedWay(this.here!, this.#graph) : []);
  /** What came of it. */
  readonly next = $derived(this.#graph ? untrack(() => thenFrom(this.here!, this.#graph!)) : []);

  get on(): boolean {
    return this.here !== null;
  }

  /** Goes back to where something came from. */
  start(id: string): void {
    if (!board.objects.has(id) || board.past !== null) return;
    this.#before ??= { camera: board.camera.now, selection: board.selection, left: shell.left };
    this.here = id;
    this.at = null;
    shell.left = 'way';
    board.looking = this.#tap;
    this.#show();
  }

  /** Goes to a station, or to where all of them can be seen. */
  go(at: number | null): void {
    this.at = at === null ? null : clamp(at, 0, this.steps.length - 1);
    this.#show();
  }

  /** On to the next one, or back. At first everything is in view, and the way starts at the start. */
  step(by: 1 | -1): void {
    const last = this.steps.length - 1;
    if (this.at === null) this.go(by > 0 ? 0 : last);
    else if (this.at + by < 0 || this.at + by > last) this.go(null);
    else this.go(this.at + by);
  }

  /** Ends it, and goes back to where one was. */
  stop(): void {
    const before = this.#before;
    if (!this.on || !before) return;
    this.leave();
    shell.left = before.left;
    board.camera.fly(before.camera);
    board.select(before.selection);
  }

  /** Ends it right here, to go on with something on the board. */
  leave(id: string | null = null): void {
    if (!this.on) return;
    this.here = this.at = this.#before = null;
    if (shell.left === 'way') shell.left = null;
    board.looking = null;
    if (id !== null) board.select([id]);
  }

  readonly #tap = (id: string | null): void => {
    if (id === null) return;
    // what lies in an idea that is a station belongs to that station
    for (let at: string | null = id; at !== null; at = board.objects.get(at)?.idea ?? null) {
      const station = this.steps.findIndex((step) => step.id === at);
      if (station >= 0) return this.go(station);
    }
    this.leave(id);
  };

  /** Brings into view what is being looked at. */
  #show(): void {
    if (this.at === null) lookAtAll(this.steps.map(({ id }) => id));
    else {
      const step = this.steps[this.at];
      if (step) lookAt(step.id, step.why.map(({ from }) => from));
    }
  }
}

const untrackedWay = (...on: Parameters<typeof wayTo>) => untrack(() => wayTo(...on));

export const walk = new Walk();
