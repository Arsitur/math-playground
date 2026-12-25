import { Memory } from '../draw/memory';
import { CALM, during, LATER, LOST, NEVER, Patience, Turn, turnNow } from '../draw/patience';
import { precisely } from '../math/num/calculus';
import { Pace } from '../math/pace';
import { atOnce, easel, Share, SLOW, type Errand } from './easel';

/** What is known about something that can take its time. */
export type Found<T> =
  | { is: 'there'; value: T }
  /** It is being worked out. The value is the one from before something has changed. */
  | { is: 'soon'; value?: T }
  /** Nobody would wait for it. */
  | { is: 'never'; value?: undefined };

type Fn<T> = (...at: number[]) => T;
/**
 * The same function for something that can stop in the middle and begin again: it remembers, and it
 * stops when the time is over for now. `otherwise` stands for a value nobody would wait for;
 * without it, there is no point in going on.
 */
export type Ask = <T, U = never>(f: Fn<T>, otherwise?: U) => Fn<T | U>;

/** How long a single value may hold up the page while nobody does anything (ms). */
const LONGEST = 1000;
/** How long all that an object asks for may take in one go (ms), while something moves, and else. */
const AT_ONCE = { moving: 40, rest: 60 };
/** All the time there is for one thing (ms). When every value holds up the page there is less. */
const MOST = 30_000;
const MOST_WHEN_SLOW = 12_000;
/** For somebody who has asked for it and waits (ms). */
const PATIENTLY = 6000;

/** What functions have said so far, as exactly as it can be worked out, for everybody. */
const memories = new WeakMap<object, Memory<unknown>>();

function memoryOf(f: Fn<unknown>): Memory<unknown> {
  let memory = memories.get(f);
  if (!memory) memories.set(f, (memory = new Memory<unknown>(f, LOST, new Patience(LONGEST, precisely))));
  return memory;
}

/** How long one value of a function takes (ms), as far as somebody has asked for one. */
export const paceOf = (f: Fn<unknown>): number => memoryOf(f).pace;

/** One thing to work out. */
class Job {
  is: Found<unknown>['is'] = 'soon';
  value: unknown;
  /** It was tried while something moved, or while the page was at rest. */
  tried: 'moving' | 'rest' | null = null;
  /** It would hold up the page: it goes on when nobody does anything. */
  waits = false;
  /** What it asks says nothing any more. It is only here for what is known from before. */
  isOver = false;
  /** How long it has taken so far (ms). */
  time = 0;
  /** What it has asked. */
  readonly #asked = new Set<Memory<unknown>>();

  constructor(
    /** Everything it depends on. */
    readonly by: readonly unknown[],
    readonly run: (ask: Ask) => unknown,
    /** What it was before something has changed. */
    readonly before: unknown
  ) {}

  /** How long one value takes (ms). */
  get pace(): number {
    let most = this.waits ? 2 * SLOW : 0;
    for (const { pace } of this.#asked) most = Math.max(most, pace);
    return most;
  }

  /** Goes on with it. True when that was the end of it. */
  work(turn: Turn): boolean {
    if (turn.ms <= 0) return false;
    this.waits = false;
    const start = performance.now();
    try {
      this.value = during(turn, () => this.run(this.#ask));
      // some of it was only given up because somebody is in a hurry
      if (turn.hurried) this.waits = true;
      else this.is = 'there';
    } catch (e) {
      if (e === CALM) this.waits = true;
      else if (e !== LATER) this.is = 'never';
      if (![CALM, LATER, NEVER].includes(e as symbol)) console.error(e);
    }
    this.time += performance.now() - start;
    if (this.is === 'soon' && this.time > (this.pace > SLOW ? MOST_WHEN_SLOW : MOST)) this.is = 'never';
    return this.is !== 'soon';
  }

  readonly #ask: Ask = <T, U>(f: Fn<T>, otherwise?: U): Fn<T | U> => {
    const memory = memoryOf(f);
    if (!this.#asked.has(memory)) memory.tidy();
    this.#asked.add(memory);
    return (x, y, z) => {
      const said = y === undefined ? memory.one(x) : memory.more(x, y, z);
      if (said !== LOST) return said as T;
      if (turnNow()?.hurried) throw CALM;
      if (otherwise === undefined) throw NEVER;
      return otherwise;
    };
  };
}

/**
 * Works out what one object shows, when that can take a while: at once if it is quick, and else bit
 * by bit while the page goes on. Until then there is what was there before.
 */
export class Later {
  readonly #jobs = new Map<string, Job>();
  readonly #used = new Set<string>();
  readonly #paces = new Map<string, Pace>();
  readonly #share = new Share();
  /** For somebody who has asked for it and waits (ms). Null for a page that goes on. */
  #patience: number | null;
  #moves = false;
  #news = $state(0);

  /** `isPatient`: somebody has asked for it, and waits until all of it is there. */
  constructor(isPatient = false) {
    this.#patience = isPatient ? PATIENTLY : null;
  }

  readonly #errand = {
    state: 'done' as Errand['state'],
    waits: false,
    pace: 0,
    // numbers come before pictures
    passes: 0,
    work: (ms: number, inHurry = false) => this.#work(ms, inHurry)
  };

  /** Everything that `all` finds, again and again when there is something new. */
  open<T>(moves: boolean, all: () => T): T {
    void this.#news;
    this.#moves = moves;
    this.#used.clear();
    const result = all();
    for (const key of this.#jobs.keys()) {
      if (this.#used.has(key)) continue;
      this.#jobs.delete(key);
      this.#paces.delete(key);
    }
    if (this.#look() && this.#patience === null) easel.begin(this.#errand, this.#tell, moves);
    else easel.drop(this.#errand);
    return result;
  }

  /**
   * One thing to work out. `key` says what it is, and is the same after a number has changed; `by`
   * is all it depends on. While something moves it is only tried when it does not take longer than
   * `most` (ms), as a rule.
   */
  find<T>(key: string, by: readonly unknown[], run: (ask: Ask) => T, most = AT_ONCE.moving): Found<T> {
    this.#used.add(key);
    let job = this.#jobs.get(key);
    if (!job || !isSame(job.by, by)) {
      job = new Job(by, run, job && (job.is === 'there' ? job.value : job.before));
      this.#jobs.set(key, job);
    }
    job.isOver = false;
    if (job.is === 'soon') this.#try(job, key, most);
    return job.is === 'soon' ? before(job) : ({ is: job.is, value: job.value } as Found<T>);
  }

  /** What was there before, for something that cannot even be asked now. */
  wait<T>(key: string): Found<T> {
    this.#used.add(key);
    const job = this.#jobs.get(key);
    if (!job) return { is: 'soon' };
    job.isOver = true;
    return before(job);
  }

  /** Nobody looks at it any more. */
  stop(): void {
    easel.drop(this.#errand);
  }

  #try(job: Job, key: string, most: number): void {
    const moves = this.#moves;
    if (this.#patience !== null) {
      job.work(new Turn(this.#patience, false, false, true));
      this.#patience -= job.time;
      return;
    }
    const now = moves ? 'moving' : 'rest';
    if (job.tried === now) return;
    let pace = this.#paces.get(key);
    if (!pace) this.#paces.set(key, (pace = new Pace()));
    if (moves && !pace.fits(most)) {
      job.waits = true;
      return;
    }
    job.tried = now;
    this.#share.run(AT_ONCE[now], (most) =>
      atOnce(most, (ms) => {
        if (job.work(new Turn(ms, true, moves))) pace.took(job.time);
        else if (ms > 0) pace.missed(job.time);
      })
    );
  }

  /** What is left to be done. */
  *#open(): Generator<readonly [key: string, job: Job]> {
    for (const [key, job] of this.#jobs) if (job.is === 'soon' && !job.isOver) yield [key, job];
  }

  /** How that goes on, and whether there is anything. */
  #look(): boolean {
    const open = [...this.#open()].map(([, job]) => job);
    this.#errand.state = open.length ? 'open' : 'done';
    this.#errand.waits = open.every(({ waits }) => waits);
    this.#errand.pace = Math.min(...open.map(({ pace }) => pace));
    return open.length > 0;
  }

  #work(ms: number, inHurry: boolean): boolean {
    const start = performance.now();
    let isNew = false;
    for (const [key, job] of this.#open()) {
      const left = ms - (performance.now() - start);
      if (left <= 0) break;
      if (inHurry && job.pace > SLOW) continue;
      if (!job.work(new Turn(left, inHurry || this.#moves, this.#moves))) continue;
      this.#paces.get(key)?.took(job.time);
      isNew = true;
    }
    this.#look();
    return isNew;
  }

  readonly #tell = (): void => {
    this.#news++;
  };
}

const before = <T>(job: Job): Found<T> => ({
  is: 'soon',
  value: (job.is === 'there' ? job.value : job.before) as T | undefined
});

const isSame = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
