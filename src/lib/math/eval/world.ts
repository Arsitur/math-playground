import { flatName, sym, walk, type Node, type Parsed, type Statement } from '../ast';
import { freeNames } from '../cas';
import { afresh, Disturbed, tick, TooLong, undisturbed } from '../clock';
import { asLetter, isNudge, spelled } from '../names';
import { seeded } from '../num/builtins';
import { definedNames, runsOf, parse, statementLatex } from '../parse';
import { MathError, TooMany, type Value } from '../value';
import type { Elsewhere, Handle, Idea, Line, Reading, Sweep, Token, View } from '../world-types';
import { ask, probe, sweep, type Asked, type Later } from './ask';
import { everyMember, layAxis, newAxis } from './axis';
import { speed, spread } from './code';
import { Compiler } from './compile';
import { takenApart } from './entries';
import { Entry, type Bound } from './entry';
import { Trouble, type Host } from './frame';
import { Pace } from '../pace';
import { factorsOf } from './factors';
import { handlesOf } from './handles';
import { kindOf } from './kinds';
import { outlineOf, readingOf } from './reading';
import { axesOf } from './room';
import {
  assignRole,
  headOf,
  literal,
  makeClaim,
  sameStatement,
  slopeAxes,
  tuneOf,
  unchain,
  type Said
} from './roles';
import { Scopes } from './scopes';
import { tokensOf } from './tokens';
import { plainNumber } from './values';
import { viewsOf } from './views';
import { unseenOf } from './mistake';

/** What a name meant to somebody who looked it up from this line. */
interface Lookup {
  from: Line;
  readonly found: Entry | undefined;
}

/** See `ParseOptions`. */
interface Known {
  /** Runs that are products, because every letter has a meaning of its own. */
  products: readonly string[];
  letters: readonly string[];
}
const NOTHING: Known = { products: [], letters: [] };

/** One line, and everything known about it. */
export interface Info {
  readonly id: string;
  line: Line;
  /** Goes up every time an answer about it may have changed. */
  rev: number;
  parsed: Parsed;
  entries: Entry[];
  /** Only letters, to see at a glance whether a new word could be in it. */
  letters: string;
  /** Multi-letter names it defines. */
  words: readonly string[];
  /** Letters next to each other on the left of `=`, which could be a product as well: `AB = 5`. */
  runs: readonly string[];
  /** Those that can only be a product here: `AB = BA`. */
  apart: readonly string[];
  /** What is known about them. */
  known: Known;
  /**
   * Names looked up on its behalf, and what they meant, seen from each owner. When one of them
   * gets a new meaning, everything here has to go. `x_#` stands for how many `x_k` there are.
   */
  readonly watched: Map<string, Map<string, Lookup>>;
  /** Answers worked out since the last change, by question. */
  readonly answers: Map<string, unknown>;
  /** What it said before that. */
  readonly before: Map<string, unknown>;
  /** How long it takes to answer a question. */
  readonly paces: Map<string, Pace>;
}

/** More than this at once would be felt as a frozen page. */
const MOST_WORK = 6e7;
/** The same in milliseconds, because some work is harder: for one line, or one question about it. */
const LONGEST = 4000;
/** The same for what has taken longer than that before, and will most likely do so again. */
const HOPELESS = 1000;
/** More answers than this are not kept once they are out of date. */
const MOST_BEFORE = 64;

/** Stands in the place of a mistake where there was not enough time. See `patience`. */
const LATE = new MathError('This is still being worked out.');
/** Something that is needed for it is late. */
class Waits extends TooLong {}

/** Two or more names that cannot be worked out because each waits for the other. */
class Circle extends Trouble {
  constructor(readonly members: ReadonlySet<Entry>) {
    // the same words, whoever was asked first
    const names = [...new Set([...members].map((e) => e.name?.replace(/_$/, '') ?? 'this'))].sort();
    super(
      names.length === 1
        ? `${names[0]} is defined by itself. Use another name for the new value.`
        : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} go round in circles: each needs the other first.`
    );
  }
}

/**
 * Every line of math on the board, kept consistent.
 *
 * Nothing is worked out until somebody asks. A change marks what depends on it as out of date;
 * the next question about it does the work, once.
 */
export class World implements Host {
  readonly lines = new Map<string, Info>();
  readonly scopes = new Scopes();
  /** Numbers k for which somebody wrote `x_k`, by `x`. */
  private readonly numbered = new Map<string, Set<number>>();
  private readonly watchers = new Map<string, Set<Info>>();
  /** Lines on whose behalf something was looked up from an owner, by that owner. */
  private readonly lookers = new Map<string, Set<Info>>();
  private readonly listeners = new Set<(changed: ReadonlySet<string>) => void>();
  /** Lines that show another line, by the id of that one. */
  private readonly echoes = new Map<string, Set<string>>();
  /** Lines that begin with letters which may be one name or several. */
  private readonly unsure = new Set<Info>();
  /** Lines in which such letters are a product, going by the line itself. */
  private readonly apart = new Map<string, Set<Info>>();

  private readonly changed = new Set<string>();
  private depth = 0;
  /** On whose behalf things are being looked up. */
  private current: Info | undefined;
  private readonly binding: Entry[] = [];
  /** Lines like `v_1 = 5`, while it is found out whether they choose anything. */
  private readonly deciding = new Set<Entry>();
  private work = 0;
  private rolls = 0;

  /**
   * How long a single line may hold up everything else (ms). One that takes longer is late: there
   * is what it said before, until `goOn` has worked it out.
   */
  patience = LONGEST;
  /** When it is over for the question that is being answered: all it is made of takes from the same time. */
  private end = Infinity;
  /** Questions that need more time than that, by line, and how to ask them again. */
  private readonly late = new Map<Info, Map<string, () => void>>();
  /** Counts how often somebody has gone on with them. While somebody does, `round` is which time. */
  private rounds = 0;
  private round = 0;
  /** The answer that is being worked out needs something that is late, or is not all there is to say. */
  private isCut = false;
  /** How often somebody wanted to know something that was late. */
  private lateness = 0;
  private dice: () => number = Math.random;

  /**
   * While something is being dragged: leaves out what takes longer than a frame, such as exact
   * forms and hints. Setting it back to false brings them for whoever went without.
   */
  get quick(): boolean {
    return this.hurried;
  }
  set quick(quick: boolean) {
    if (quick === this.hurried) return;
    this.hurried = quick;
    if (quick) return;
    this.batch(() => {
      for (const info of this.lines.values()) if (info.answers.has(QUICK)) this.mark(info);
    });
  }
  private hurried = false;

  // ---------------------------------------------------------------- questions

  /** What the board has to say about a line. */
  read(id: string): Reading {
    const info = this.shown(id);
    if (!info) return { id, rev: 0, state: 'empty', parts: [] };
    const quick = this.quick && !info.answers.has(FULL);
    const work = () => {
      const isShort = quick || this.isTooSlow(info, FULL);
      if (isShort && !quick) this.isCut = true;
      return readingOf(this, info, isShort);
    };
    // it knows by itself what to do when something takes too long
    return this.answer(info, quick ? QUICK : FULL, work, blank(info), Infinity);
  }

  /** How many lines wait for `goOn`. */
  get waiting(): number {
    return this.hurried ? 0 : this.late.size;
  }

  /**
   * Works out one of the lines that are late, if that takes no longer than `ms`. But it can wait:
   * when it `isDisturbed` it stops. Returns whether it came to an end; if not, the line is as late
   * as before.
   */
  goOn(ms = Infinity, isDisturbed = (): boolean => false): boolean {
    const [next] = this.late;
    if (!next || this.hurried) return true;
    const [info, questions] = next;
    const said = [...questions.keys()].map((question) => [question, info.answers.get(question)] as const);
    return this.giving(ms, () => {
      this.late.delete(info);
      info.rev++;
      for (const [question] of said) info.answers.delete(question);
      try {
        undisturbed(isDisturbed, () => {
          for (const ask of questions.values()) ask();
        });
      } catch (e) {
        if (!(e instanceof Disturbed)) throw e;
        for (const [question, answer] of said) info.answers.set(question, answer);
        // behind the others
        this.late.set(info, questions);
        return false;
      }
      const isDone = !this.late.has(info);
      // its value may be there, and only another way to write it is not
      const isNews = said.some(
        ([question, answer]) =>
          isReading(question) && (answer as Reading).late && !(info.answers.get(question) as Reading).late
      );
      if (isDone || isNews) this.changed.add(info.id);
      return isDone;
    });
  }

  /** Somebody has asked for something and waits for it: there is all the time it takes. */
  patiently<T>(run: () => T): T {
    return this.giving(LONGEST, run);
  }

  private giving<T>(ms: number, run: () => T): T {
    const { patience, end, round } = this;
    this.patience = ms;
    this.end = performance.now() + ms;
    this.round = ++this.rounds;
    try {
      return run();
    } finally {
      Object.assign(this, { patience, end, round });
      // whoever uses what was late until now hears about it
      this.batch(() => {});
    }
  }

  /** Nobody comes back to it: whatever takes too long now is too much. */
  get hasTime(): boolean {
    return this.patience >= LONGEST;
  }

  /** How much of its time a question has left (ms). */
  private get left(): number {
    return Math.max(0, Math.min(this.patience, this.end - performance.now()));
  }

  /** Runs what answers one question, or a part of that. */
  private inOneGo<T>(run: () => T): T {
    const { end } = this;
    if (end === Infinity) this.end = performance.now() + this.patience;
    try {
      return run();
    } finally {
      this.end = end;
    }
  }

  /**
   * Whether what `view` says about a line is from before. Its functions must not be asked then:
   * what they are made of is not there.
   */
  isOld(id: string, axes: readonly string[] = ['x', 'y']): boolean {
    const info = this.shown(id);
    return !!info && !!this.late.get(info)?.has(`${VIEW}${axes}`);
  }

  /**
   * Works something out that may take so many milliseconds, or as long as there is time now.
   * Throws `TooLong`, also when it needs something that is late itself.
   */
  inTime<T>(ms: number, run: () => T): T {
    if (this.hasTime) return afresh(ms, run);
    const { lateness } = this;
    try {
      const result = afresh(Math.min(ms, this.left), run);
      if (this.lateness !== lateness) throw new Waits();
      return result;
    } catch (e) {
      // whoever catches this goes on without
      this.lateness = lateness;
      if (e instanceof TooLong) this.isCut = true;
      throw e;
    }
  }

  private isTooSlow(info: Info, question: string): boolean {
    return !this.hasTime && info.paces.get(question)?.fits(this.left) === false;
  }

  /** What there is to see in it, on a drawing whose axes have these names. */
  view(id: string, names?: readonly string[]): View[] {
    const info = this.shown(id);
    if (!info) return [];
    const axes = names ?? this.lines.get(id)!.line.coords ?? ['x', 'y'];
    return this.answer(info, `${VIEW}${axes}`, () => viewsOf(this, info, axes), []);
  }

  /** Why there is nothing to see in it there, when somebody could wonder. */
  unseen(id: string, names: readonly string[]): string | undefined {
    const info = this.shown(id);
    return info && this.answer(info, `unseen ${names}`, () => unseenOf(this, info, names), undefined);
  }

  /** What gives a name a meaning in an idea that cannot be seen from this line. */
  elsewhere(id: string, name: string): Elsewhere | undefined {
    const info = this.shown(id);
    const find = (name: string) => info && this.scopes.elsewhere(name, info.line);
    const entry = find(name) ?? find(asLetter(name));
    if (!entry?.line.idea) return undefined;
    return { line: entry.line.id, idea: entry.line.idea, latex: statementLatex(entry.st) };
  }

  /** Names for the axes of a drawing made for this line alone; three when it needs space. */
  axes(id: string): readonly string[] {
    const info = this.shown(id);
    return info ? this.answer(info, 'axes', () => axesOf(this, info), []) : [];
  }

  /** From where to where a name runs, seen from this line. Undefined when it does not run. */
  runs(id: string, name: string): readonly [from: number, to: number] | undefined {
    const info = this.shown(id);
    if (!info) return undefined;
    return this.answer(info, `runs ${name}`, () => {
      const running = this.lookup(name, info.line);
      if (!running?.axis) return undefined;
      this.settle(running);
      const { from, to } = running.axis;
      if (running.error || !Number.isFinite(to - from) || from === to) return undefined;
      return [Math.min(from, to), Math.max(from, to)] as const;
    }, undefined);
  }

  /** The points of its drawing that can be dragged, and the numbers behind them. */
  handles(id: string): Handle[] {
    const info = this.shown(id);
    return info ? this.answer(info, 'handles', () => handlesOf(this, info), []) : [];
  }

  /** The two things it multiplies, when it is a product. */
  factors(id: string): readonly [Value, Value] | null {
    const info = this.shown(id);
    return info ? this.answer(info, 'factors', () => factorsOf(this, info), null) : null;
  }

  /** The names and numbers in its source. */
  tokens(id: string): Token[] {
    const info = this.shown(id);
    return info ? this.fact(info, 'tokens', () => tokensOf(this, info), []) : [];
  }

  /** Lines it is built on. */
  sources(id: string): string[] {
    const info = this.shown(id);
    if (!info) return [];
    return this.fact(info, 'sources', () => {
      for (const entry of info.entries) this.settle(entry);
      return linesOf(info, (entry) => entry.deps);
    }, []);
  }

  /** Lines built on it. */
  users(id: string): string[] {
    const info = this.shown(id);
    if (!info) return [];
    for (const { entries } of this.lines.values()) for (const entry of entries) this.tryToBind(entry);
    return linesOf(info, (entry) => entry.users);
  }

  /** The value of a line if these names had these values. Null when that says nothing. */
  probe(id: string, given: Readonly<Record<string, number>>): Value | null {
    const info = this.shown(id);
    if (!info) return null;
    return this.answer(info, `probe ${JSON.stringify(given)}`, () => probe(this, info, given), null);
  }

  /**
   * A line as a function of these names, whatever they are worth on the board: for asking the same
   * many times over. It holds until the line changes. Null when that says nothing, and `later`
   * when something it is made of is late.
   */
  ask(id: string, names: readonly string[]): Asked | Later | null {
    const info = this.shown(id);
    if (!info) return null;
    const question = `ask ${names}`;
    const asked = this.answer(info, question, () => ask(this, info, names), null);
    return this.late.get(info)?.has(question) ? 'later' : asked;
  }

  /** What a line does as `dx` (or every step in it) goes to zero. */
  sweep(id: string, nudge?: string): Sweep | null {
    const info = this.shown(id);
    if (!info) return null;
    return this.patiently(() => this.answer(info, `sweep ${nudge ?? ''}`, () => sweep(this, info, nudge), null));
  }

  /** The line itself, or the one it shows. */
  private shown(id: string): Info | undefined {
    const info = this.lines.get(id);
    return (info && this.original(info.line)) ?? info;
  }

  /** Given where it is written or, without that, by a drawing that shows it. */
  colorOf({ id, color }: Line): string | undefined {
    if (color) return color;
    for (const echo of this.echoes.get(id) ?? []) {
      const drawn = this.lines.get(echo)?.line.color;
      if (drawn) return drawn;
    }
    return undefined;
  }

  private original({ id, ref }: Line): Info | undefined {
    const info = ref === undefined || ref === id ? undefined : this.lines.get(ref);
    // a line that shows a line that shows a line is more than anybody needs
    return info?.line.ref === undefined ? info : undefined;
  }

  /**
   * Something about a line that is the same whatever its numbers are. Worked out once, until the
   * line changes. A mistake of ours is not a crash.
   */
  private fact<T>(info: Info, question: string, work: () => T, otherwise: T): T {
    if (info.answers.has(question)) return info.answers.get(question) as T;
    const { lateness } = this;
    let answer = otherwise;
    try {
      answer = this.inOneGo(() => afresh(LONGEST, () => this.onBehalfOf(info, work)));
    } catch (e) {
      if (e instanceof Disturbed) throw e;
      if (!(e instanceof TooLong)) console.error(e);
    }
    this.lateness = lateness;
    info.answers.set(question, answer);
    return answer;
  }

  /** The same for what depends on them, so that it can be late. */
  private answer<T>(info: Info, question: string, work: () => T, otherwise: T, time = LONGEST): T {
    if (info.answers.has(question)) {
      if (this.late.get(info)?.has(question)) this.lateness++;
      return info.answers.get(question) as T;
    }
    const { isCut } = this;
    this.isCut = false;
    let answer = otherwise;
    let waits = false;
    let pace = info.paces.get(question);
    if (!pace) info.paces.set(question, (pace = new Pace()));
    const start = performance.now();
    try {
      this.inOneGo(() => {
        // a reading that takes too long is at least a short one
        if (question !== FULL && this.isTooSlow(info, question)) this.isCut = true;
        else answer = this.inTime(time, () => this.onBehalfOf(info, work));
      });
    } catch (e) {
      if (e instanceof Disturbed) {
        this.isCut = isCut;
        throw e;
      }
      if (!(e instanceof TooLong)) console.error(e);
      waits = e instanceof Waits;
    }
    const ms = performance.now() - start;
    if (!this.isCut) pace.took(ms);
    else {
      if (!waits && ms >= this.patience) pace.missed(ms);
      const before = info.before.get(keptAs(question)) as T | undefined;
      answer = isReading(question) ? (late(info, answer as Reading, before as Reading) as T) : (before ?? answer);
      let questions = this.late.get(info);
      if (!questions) this.late.set(info, (questions = new Map()));
      questions.set(question, () => this.answer(info, question, work, otherwise, time));
      this.lateness++;
    }
    this.isCut = isCut;
    info.answers.set(question, answer);
    return answer;
  }

  // ---------------------------------------------------------------- what changes

  /** Several changes at once: whoever listens hears about them together. */
  batch(change: () => void): void {
    this.depth++;
    try {
      change();
      if (this.depth === 1) {
        for (const info of [...this.unsure]) {
          const { products, letters } = this.knownIn(info, info.line);
          const isNew = `${products} ${letters}` !== `${info.known.products} ${info.known.letters}`;
          if (isNew) this.rewrite(info, info.line, true);
        }
      }
    } finally {
      if (--this.depth === 0 && this.changed.size) {
        const all = new Set(this.changed);
        this.changed.clear();
        for (const id of [...all]) for (const echo of this.echoes.get(id) ?? []) all.add(echo);
        for (const tell of this.listeners) tell(all);
      }
    }
  }

  /** Calls back with the ids of the lines whose answers may be different now. */
  subscribe(tell: (changed: ReadonlySet<string>) => void): () => void {
    this.listeners.add(tell);
    return () => this.listeners.delete(tell);
  }

  /** Adds a line, or replaces the one with the same id. */
  set(line: Line): void {
    this.batch(() => {
      const info = this.lines.get(line.id);
      if (!info) return this.add(line);
      const was = info.line;
      const elsewhere =
        was.owner !== line.owner ||
        was.idea !== line.idea ||
        was.order !== line.order ||
        was.ref !== line.ref ||
        !was.fn !== !line.fn ||
        String(was.coords) !== String(line.coords);
      if (elsewhere) {
        this.take(info);
        this.add(line, info.rev + 1);
        return;
      }
      if (was.src !== line.src) this.rewrite(info, line);
      else {
        info.line = line;
        for (const entry of info.entries) entry.line = line;
        if (was.fn !== line.fn) {
          for (const entry of info.entries) this.outdate(entry);
          this.mark(info);
        }
      }
      if (was.at.x !== line.at.x || was.at.y !== line.at.y) this.moved(info);
      if (was.color !== line.color) this.recolored(info);
    });
  }

  /** Every line at once: another board was opened. */
  clear(): void {
    this.batch(() => {
      for (const id of [...this.lines.keys()]) this.delete(id);
    });
  }

  delete(id: string): void {
    const info = this.lines.get(id);
    if (!info) return;
    this.batch(() => {
      this.take(info);
      this.changed.add(id);
      this.retell(id);
    });
  }

  /** Lines that show this one stop speaking for themselves, or begin to. */
  private retell(id: string): void {
    for (const echo of this.echoes.get(id) ?? []) {
      const info = this.lines.get(echo);
      if (info) this.rewrite(info, info.line, true);
    }
  }

  /** Which idea is inside which. Decides what can be seen from where. */
  setIdeas(ideas: Iterable<Idea>): void {
    const other = this.scopes.setIdeas(ideas);
    if (!other.size) return;
    this.batch(() => {
      for (const info of [...this.lines.values()]) {
        if (other.has(info.line.idea)) this.rewrite(info, info.line, true);
      }
    });
  }

  /** Whether anything on the board is up to chance. */
  get isRandom(): boolean {
    for (const { entries } of this.lines.values()) if (entries.some((e) => e.bound?.chancy)) return true;
    return false;
  }

  /** New random numbers, everywhere. */
  roll(): void {
    this.rolls++;
    this.batch(() => {
      for (const { entries } of this.lines.values()) {
        for (const entry of entries) if (entry.bound?.chancy) this.outdate(entry);
      }
    });
  }

  private add(line: Line, rev = 0): void {
    const info: Info = {
      id: line.id,
      line,
      rev,
      parsed: { ok: false, why: 'empty', message: '' },
      entries: [],
      letters: '',
      words: [],
      runs: [],
      apart: [],
      known: NOTHING,
      watched: new Map(),
      answers: new Map(),
      before: new Map(),
      paces: new Map()
    };
    this.lines.set(line.id, info);
    if (line.ref !== undefined) {
      let echoes = this.echoes.get(line.ref);
      if (!echoes) this.echoes.set(line.ref, (echoes = new Set()));
      echoes.add(line.id);
    }
    this.rewrite(info, line, true);
    this.retell(line.id);
    if (line.ref !== undefined && line.color) this.recolored(info);
  }

  private take(info: Info): void {
    for (const entry of info.entries) this.detach(entry);
    info.entries = [];
    this.late.delete(info);
    this.setWords(info, []);
    this.setApart(info, []);
    this.unsure.delete(info);
    this.unwatch(info);
    this.lines.delete(info.id);
    const { ref } = info.line;
    const echoes = ref === undefined ? undefined : this.echoes.get(ref);
    if (!echoes?.delete(info.id)) return;
    if (!echoes.size) this.echoes.delete(ref!);
    const original = this.original(info.line);
    if (original && info.line.color) this.recolored(original);
  }

  /** Reads the source again. What says the same as before keeps everything it has worked out. */
  private rewrite(info: Info, line: Line, anyway = false): void {
    // what another line says is said there
    const src = this.original(line) ? '' : line.fn ? `${line.src}=0` : line.src;
    if (info.line.src !== line.src || anyway) {
      info.letters = src.replace(/[^\p{L}]/gu, '');
      const { open, apart } = runsOf(src);
      info.runs = open;
      this.setApart(info, apart);
      info.known = this.knownIn(info, line);
      if (info.runs.length) this.unsure.add(info);
      else this.unsure.delete(info);
      this.setWords(info, wordsIn(src, optionsFor(info)));
    }
    const isAlike = !anyway && !line.fn && shapeOf(info.line.src) === shapeOf(line.src);
    info.line = line;
    info.parsed = parse(src, { words: this.scopes.wordsFor(line.idea), ...optionsFor(info) });
    if (line.fn) info.parsed = headOf(info.parsed);
    const said = info.parsed.ok ? unchain(info.parsed.parts) : [];
    const before = info.entries;
    if (anyway) this.unwatch(info);
    this.mark(info);

    info.entries = said.map((now, k) => {
      const old = before[k];
      if (old && !anyway && this.keeps(old, now, line)) return old;
      if (old) this.detach(old);
      const entry = this.attach(new Entry(`${info.id}/${k}`, line, now.st), now.forAll);
      if (old && isAlike) entry.pace = old.pace;
      return entry;
    });
    for (const gone of before.slice(said.length)) this.detach(gone);
    if (info.entries.length === before.length && info.entries.every((e, k) => e === before[k])) return;
    if (!isAlike) info.paces.clear();
    // what it said was about something else, or about numbers that were written somewhere else in it
    for (const question of info.before.keys()) {
      if (!isAlike || !(isReading(question) || question.startsWith(VIEW))) info.before.delete(question);
    }
  }

  /**
   * `AB = 5` with an `A` and a `B` on the board says something about them, and does not make up a
   * name `AB`. `rate = 0.1` does: hardly anybody has an `r`, an `a`, a `t` and an `e`. And so does
   * `AB = B - A` for two points, which nobody can multiply. With a matrix `A` and a vector `v`,
   * `Ax = b` and `cv = b` ask for the one letter that is still missing.
   */
  private knownIn(info: Info, line: Line): Known {
    const { runs } = info;
    if (!runs.length) return NOTHING;
    const names = { lookup: (name: string, from: Line) => this.scopes.nearest(name, from) };
    const isKnown = (letter: string) =>
      !!line.coords?.includes(letter) ||
      (names.lookup(letter, line)?.line.id ?? line.id) !== line.id;
    const letters = [...new Set(runs.join(''))].filter(isKnown);
    const kinds = new Map(
      letters.map((letter) => [
        letter,
        line.coords?.includes(letter) ? 'number' : kindOf(sym(letter), line, names)
      ])
    );
    const isProduct = (word: string): boolean => {
      // with AB = BA somewhere else, AB = 0 is about the same two letters
      if (this.isApart(word, info, line)) return true;
      const all = [...word];
      const isPlace = (letter: string) => /vector|shape/.test(kinds.get(letter) ?? '');
      if (all.filter(isPlace).length > 1) return false;
      const open = [...new Set(all)].filter((letter) => !letters.includes(letter));
      if (open.length !== 1) return open.length === 0;
      if (open[0] === 'T' || all.some((letter) => kinds.get(letter) === 'shape')) return false;
      return all.some((letter, i) => {
        const kind = kinds.get(letter);
        return kind === 'matrix' || (kind === 'vector' && i > all.indexOf(open[0]));
      });
    };
    return { products: runs.filter(isProduct), letters };
  }

  private setApart(info: Info, runs: readonly string[]): void {
    for (const run of info.apart) this.apart.get(run)?.delete(info);
    info.apart = runs;
    for (const run of runs) {
      const all = this.apart.get(run);
      if (all) all.add(info);
      else this.apart.set(run, new Set([info]));
    }
  }

  private isApart(run: string, info: Info, { idea }: Line): boolean {
    const { scopes } = this;
    const others = [...(this.apart.get(run) ?? [])].filter((other) => other !== info);
    return others.some(({ line }) => scopes.sees(idea, line.idea) || scopes.sees(line.idea, idea));
  }

  /** Whether an entry can stay when its statement is replaced by this one. */
  private keeps(entry: Entry, { st }: Said, line: Line): boolean {
    if (sameStatement(entry.st, st)) {
      entry.st = st;
      entry.line = line;
      if (entry.failure) this.unbind(entry);
      if (entry.role === 'number' && entry.body) entry.tune = tuneOf(line, entry.body);
      return true;
    }
    // a number being dragged: everyone who uses it stays as it is and only gets a new value
    const isNumber =
      entry.role === 'number' && st.k === 'define' && !st.params && st.name === entry.name;
    if (!isNumber || literal(st.body) === undefined) return false;
    entry.st = st;
    entry.line = line;
    assignRole(entry);
    for (const user of entry.users) this.outdate(user);
    return true;
  }

  private attach(entry: Entry, forAll: readonly string[]): Entry {
    assignRole(entry);
    entry.forAll = forAll;
    entry.says = entry.name && spelled(entry.name);
    if (entry.role === 'running') entry.axis = newAxis(entry, entry.name!);
    if (entry.says) {
      const { says } = entry;
      this.scopes.define(says, entry);
      const [, base, k] = /^(.+)_(\d+)$/.exec(says) ?? [];
      if (base) {
        let numbers = this.numbered.get(base);
        if (!numbers) this.numbered.set(base, (numbers = new Set()));
        if (!numbers.has(Number(k))) {
          numbers.add(Number(k));
          this.touch(`${base}_#`);
        }
      }
      this.regroup(says, entry.line);
      this.touch(says);
    }
    return entry;
  }

  private detach(entry: Entry): void {
    this.unbind(entry);
    const { says } = entry;
    if (!says) return;
    this.scopes.undefine(says, entry);
    this.regroup(says, entry.line);
    this.touch(says);
  }

  /** The first line of a note to define a name wins. The others claim to agree with it. */
  private regroup(name: string, note: Line): void {
    const mine = this.scopes
      .together(name, note)
      .sort((a, b) => a.line.order - b.line.order || partOf(a) - partOf(b));
    const [first] = mine;
    for (const entry of mine) {
      const rival = entry === first ? undefined : first;
      if (entry.rival === rival) continue;
      this.unbind(entry);
      entry.rival = undefined;
      entry.forAll = [];
      assignRole(entry);
      if (rival) makeClaim(entry, rival);
      this.markLine(entry);
    }
  }

  /** A name may mean something else now, or something at all, or nothing any more. */
  private touch(name: string): void {
    for (const info of [...(this.watchers.get(name) ?? [])]) {
      const lookups = [...info.watched.get(name)!.values()];
      const same = lookups.every(({ from, found }) => this.scopes.nearest(name, from) === found);
      if (!same || !lookups.length) this.forget(info);
    }
  }

  /** What it says has to be understood anew: a name in it means something else. */
  private forget(info: Info): void {
    for (const entry of info.entries) this.unbind(entry);
    this.unwatch(info);
    this.mark(info);
  }

  /** Its owner is somewhere else, so others may be closer now, to it and to its names. */
  private moved({ line, entries }: Info): void {
    const { scopes } = this;
    for (const { says } of entries) if (says && scopes.isChoice(says, line.idea)) this.touch(says);
    for (const info of [...(this.lookers.get(line.owner) ?? [])]) {
      for (const [name, lookups] of info.watched) {
        const lookup = lookups.get(line.owner);
        if (!lookup) continue;
        const { from, found } = lookup;
        // another line of the same owner has already seen to it
        if (from.at.x === line.at.x && from.at.y === line.at.y) continue;
        lookup.from = line;
        if (!found || !scopes.isChoice(name, found.line.idea)) continue;
        if (scopes.nearest(name, line) === found) continue;
        this.forget(info);
        break;
      }
    }
  }

  /** Whoever mentions its names shows them in its colour. */
  private recolored(info: Info): void {
    this.mark(info);
    const original = this.original(info.line);
    if (original) this.recolored(original);
    for (const { says } of info.entries) {
      if (says) for (const other of this.watchers.get(says) ?? []) this.mark(other);
      if (says) for (const other of this.watchers.get(`d${says}`) ?? []) this.mark(other);
    }
  }

  private setWords(info: Info, words: readonly string[]): void {
    if (String(words) === String(info.words)) return;
    const { idea } = info.line;
    const fresh = this.scopes.replaceWords(idea, info.words, words);
    info.words = words;
    if (!fresh.length) return;
    for (const other of this.lines.values()) {
      if (other === info || !this.scopes.sees(other.line.idea, idea)) continue;
      if (fresh.some((word) => other.letters.includes(word))) this.rewrite(other, other.line);
    }
  }

  // ---------------------------------------------------------------- what is out of date

  private mark(info: Info): void {
    info.rev++;
    const { answers, before } = info;
    if (before.size > MOST_BEFORE) before.clear();
    for (const [question, answer] of answers) before.set(keptAs(question), answer);
    answers.clear();
    this.late.delete(info);
    this.changed.add(info.id);
  }

  private markLine(entry: Entry): void {
    const info = this.lines.get(entry.line.id);
    if (info) this.mark(info);
  }

  /** Its meaning no longer holds, and neither does the meaning of anything built on it. */
  private unbind(entry: Entry): void {
    if (!entry.bound && !entry.failure) return;
    entry.bound = undefined;
    entry.asking.clear();
    entry.inTheEnd = undefined;
    entry.always = undefined;
    for (const other of entry.asides.values()) this.unbind(other);
    entry.asides.clear();
    entry.failure = undefined;
    // it may be about something easier now, unless that is only another number
    if (!this.quick) entry.isHopeless = false;
    entry.fresh = false;
    entry.data = undefined;
    for (const dep of entry.deps) dep.users.delete(entry);
    entry.deps.clear();
    const users = [...entry.users];
    entry.users.clear();
    this.markLine(entry);
    for (const user of users) this.unbind(user);
  }

  /** Its value no longer holds, but what it means still does. */
  private outdate(entry: Entry): void {
    if (!entry.fresh) return;
    entry.fresh = false;
    for (const kept of entry.bound?.kept ?? []) kept.clear();
    for (const { kept } of entry.asking.values()) for (const k of kept) k.clear();
    this.markLine(entry);
    for (const user of entry.users) this.outdate(user);
  }

  // ---------------------------------------------------------------- names

  lookup(written: string, from: Line): Entry | undefined {
    const name = spelled(written);
    const known = this.watch(name);
    let lookup = known?.get(from.owner);
    if (!lookup) {
      lookup = { from, found: this.scopes.nearest(name, from) };
      if (known) this.remember(from.owner, known, lookup);
    }
    const { found } = lookup;
    return found && this.isAboutOthers(found) ? undefined : found;
  }

  /** Whether a line that looks as if it chose something is about what is there already. */
  private isAboutOthers(entry: Entry): boolean {
    return this.isAboutChange(entry) || this.isAboutEntry(entry);
  }

  /**
   * `v_1 = 5` next to a `v = (3, 4)`, or `A_{12} = 2` next to an `A`. But what `v = (v_1, v_2)` is
   * made of is for these lines to say, and `v_1 = (1, 0)` is an arrow of its own.
   */
  private isAboutEntry(entry: Entry): boolean {
    const { says, st, line } = entry;
    const { base, at } = (says && takenApart(says)) || {};
    if (!base || !at || st.k !== 'define' || st.params || this.deciding.has(entry)) return false;
    this.deciding.add(entry);
    try {
      const small = this.lookup(base, line);
      const whole = small ?? (at.length > 1 ? this.lookup(base.toUpperCase(), line) : undefined);
      if (whole?.role !== 'value' || !whole.body || mentions(whole.body, says!)) return false;
      const kind = kindOf(whole.body, whole.line, this);
      const isPair = at.length > 1;
      const own = kind === 'matrix' ? (isPair ? 'number' : 'vector') : kind === 'vector' && !isPair ? 'number' : null;
      return own !== null && kindOf(st.body, line, this) === own;
    } finally {
      this.deciding.delete(entry);
    }
  }

  /**
   * `df = 2x dx` when there already is an `f(x) = x^2`: how much `f` changes is not for anybody to
   * choose, so this claims something about it. `dx = 0.1` does choose, because `x` is free.
   */
  private isAboutChange({ says, line }: Entry): boolean {
    return says !== undefined && isNudge(says) && this.isMadeOfOthers(says.slice(1), line);
  }

  private isMadeOfOthers(name: string, from: Line): boolean {
    const what = this.lookup(name, from);
    if (!what) return isNudge(name) && this.isMadeOfOthers(name.slice(1), from);
    if (what.role === 'function' || what.role === 'sequence') return true;
    return what.role === 'value' && !!what.body && freeNames(what.body).size > 0;
  }

  starts(name: string, from: Line): ReadonlyMap<number, Entry> {
    this.watch(`${name}_#`);
    const found = new Map<number, Entry>();
    for (const k of this.numbered.get(name) ?? []) {
      const entry = this.lookup(`${name}_${k}`, from);
      if (entry) found.set(k, entry);
    }
    return found;
  }

  /** From now on the line that is being worked on hears about this name. */
  private watch(name: string): Map<string, Lookup> | undefined {
    const { current } = this;
    if (!current) return undefined;
    let known = current.watched.get(name);
    if (known) return known;
    current.watched.set(name, (known = new Map()));
    let all = this.watchers.get(name);
    if (!all) this.watchers.set(name, (all = new Set()));
    all.add(current);
    return known;
  }

  private remember(owner: string, known: Map<string, Lookup>, lookup: Lookup): void {
    known.set(owner, lookup);
    let all = this.lookers.get(owner);
    if (!all) this.lookers.set(owner, (all = new Set()));
    all.add(this.current!);
  }

  private unwatch(info: Info): void {
    for (const [name, lookups] of info.watched) {
      this.watchers.get(name)?.delete(info);
      for (const owner of lookups.keys()) this.lookers.get(owner)?.delete(info);
    }
    info.watched.clear();
  }

  /** Runs something on behalf of a line, so that it hears about the names it depends on. */
  onBehalfOf<T>(info: Info, work: () => T): T {
    const before = this.current;
    this.current = info;
    if (!before) this.work = 0;
    try {
      return work();
    } finally {
      this.current = before;
    }
  }

  // ---------------------------------------------------------------- meaning

  bind(entry: Entry): Bound {
    if (entry.binding) {
      throw new Circle(new Set(this.binding.slice(this.binding.indexOf(entry))));
    }
    this.tryToBind(entry);
    if (entry.bound) return entry.bound;
    const { failure } = entry;
    if (failure instanceof Circle && this.binding.some((e) => failure.members.has(e))) throw failure;
    throw this.blame(entry);
  }

  private tryToBind(entry: Entry): void {
    if (entry.bound || entry.failure) return;
    const info = this.lines.get(entry.line.id);
    if (!info) return;
    this.onBehalfOf(info, () => {
      entry.binding = true;
      this.binding.push(entry);
      const bind = () => {
        this.settleRole(entry);
        return new Compiler(this, entry).bind();
      };
      try {
        // what it means is found once, however little time somebody has who only wants its value
        entry.bound = this.binding.length > 1 ? bind() : afresh(LONGEST, bind);
      } catch (e) {
        if (e instanceof Disturbed) throw e;
        entry.failure = readable(e);
      } finally {
        this.binding.pop();
        entry.binding = false;
      }
    });
  }

  /**
   * The same statement with some names left open even though they have a value: "what if `dx` were
   * smaller". Undefined when that does not mean anything.
   */
  asking(entry: Entry, names: readonly string[]): Bound | undefined {
    this.settle(entry);
    const info = this.lines.get(entry.line.id);
    if (entry.failure || !info) return undefined;
    const key = names.join();
    let bound = entry.asking.get(key);
    try {
      bound ??= this.onBehalfOf(info, () => new Compiler(this, entry).bind(names));
    } catch (e) {
      if (e instanceof MathError) return undefined;
      throw e;
    }
    entry.asking.set(key, bound);
    for (const dep of entry.deps) this.settle(dep);
    bound.check();
    return bound;
  }

  /**
   * A statement nobody wrote, worked out where `entry` is: the pieces of a Σ, the curve above an
   * integral. Kept until `entry` means something else.
   */
  aside(entry: Entry, key: string, st: () => Statement, line = entry.line): Entry {
    let other = entry.asides.get(key);
    if (!other) {
      const { id } = entry;
      other = new Entry(`${id}#${key}`, line.coords ? { ...line, coords: undefined } : line, st());
      assignRole(other);
      entry.asides.set(key, other);
    }
    this.settle(other);
    return other;
  }

  /** `entry` shows something about `other`, although its own value does not depend on it. */
  follow(entry: Entry, other: Entry): void {
    if (entry !== other) other.users.add(entry);
  }

  /** `dy/dx = x - y` in a note describes a slope at every point, unless `y` is already something. */
  private settleRole(entry: Entry): void {
    const couldBeClaim = entry.says && (isNudge(entry.says) || takenApart(entry.says));
    if (couldBeClaim && !entry.rival && entry.role !== 'relation' && entry.st.k !== 'recur') {
      const isClaim = this.isAboutOthers(entry);
      if (isClaim !== (entry.role === 'claim')) {
        assignRole(entry);
        entry.forAll = [];
        if (isClaim) makeClaim(entry);
      }
      return;
    }
    if (entry.role === 'claim' && entry.rival) {
      // f(x) = … with the x of the first line is about every x, f(φ) = φ about the φ there is
      const { params } = entry.rival;
      const isAny = (name: string) => params.includes(name) || !this.lookup(name, entry.line);
      if (entry.st.k !== 'recur') entry.forAll = entry.params.filter(isAny);
    }
    if (entry.st.k !== 'relate' || entry.line.coords) return;
    const axes = slopeAxes(entry.st.cmp);
    const drawn = axes && axes[0] !== axes[1] && !this.lookup(axes[1], entry.line);
    entry.role = drawn ? 'relation' : 'claim';
    entry.coords = drawn ? axes : undefined;
  }

  /** What a line says when something it uses has a problem. */
  private blame(entry: Entry): Trouble {
    const why = entry.failure ?? entry.error;
    const root = why instanceof Trouble && why.from ? why.from : entry;
    const name = entry.name?.replace(/_$/, '') ?? 'Something here';
    return new Trouble(`${name} does not work yet.`, undefined, root, name);
  }

  // ---------------------------------------------------------------- values

  random(): number {
    return this.dice();
  }

  /** The same dice for the same question, so that nothing changes until somebody rolls again. */
  shake(entry: Entry, question = ''): void {
    this.dice = seeded(`${entry.id}:${this.rolls}:${question}`);
  }

  /** Forgets how much has been done so far: a new question begins. */
  rested(): void {
    this.work = 0;
  }

  spend(work: number): void {
    this.work += work;
    if (this.work > MOST_WORK) {
      this.work = 0;
      throw new TooMany('That is too much to work out at once. Try a larger step.');
    }
    tick(work);
  }

  /** Brings an entry up to date, and everything it is built on before it. */
  settle(entry: Entry): void {
    const isAgain = this.hasTime || (this.round && entry.round !== this.round);
    if (!entry.fresh || (entry.error === LATE && isAgain)) {
      try {
        this.renew(entry);
      } catch (e) {
        // it was disturbed, and begins again
        entry.fresh = false;
        throw e;
      }
    }
    if (entry.error === LATE) this.lateness++;
  }

  private renew(entry: Entry): void {
    const wasLate = entry.error === LATE;
    this.tryToBind(entry);
    entry.error = entry.failure;
    entry.fresh = true;
    entry.round = this.round;
    if (entry.role !== 'number') entry.value = entry.num = NaN;
    entry.data = undefined;
    const { bound } = entry;
    if (!bound) return;
    let isLate = !this.hasTime && !entry.pace.fits(this.left);
    for (const dep of entry.deps) {
      this.settle(dep);
      if (dep.error === LATE) isLate = true;
      else if (dep.error) entry.error ??= this.blame(dep);
    }
    // one of them may have been late until now, and so was this
    entry.fresh = true;
    if (entry.error) return;
    if (isLate) {
      entry.error = LATE;
      return;
    }
    this.workOut(entry, bound);
    // what they have worked out in the meantime was made without it
    if (wasLate) for (const user of entry.users) this.outdate(user);
  }

  private workOut(entry: Entry, bound: Bound): void {
    const start = performance.now();
    try {
      const ms = entry.isHopeless ? HOPELESS : LONGEST;
      afresh(this.hasTime ? ms : Math.min(ms, this.left), () => this.evaluate(entry, bound));
      entry.pace.took(performance.now() - start);
      entry.isHopeless = false;
    } catch (e) {
      if (e instanceof Disturbed) throw e;
      const isOurs = !(e instanceof MathError) && !(e instanceof RangeError);
      if (isOurs && speed.on && bound.numeric.ok) this.settleSlowly(entry, bound, e);
      else if (!(e instanceof TooLong)) entry.error = readable(e);
      else {
        entry.pace.missed(performance.now() - start);
        entry.isHopeless ||= this.hasTime;
        entry.error = this.hasTime ? e : LATE;
      }
    }
  }

  /** A mistake in the compiled version must never stand between someone and an answer. */
  private settleSlowly(entry: Entry, bound: Bound, mistake: unknown): void {
    console.error(mistake);
    speed.on = false;
    for (const { entries } of this.lines.values()) for (const e of entries) e.bound?.check();
    for (const kept of bound.kept) kept.clear();
    try {
      afresh(LONGEST, () => this.evaluate(entry, bound));
    } catch (e) {
      if (e instanceof Disturbed) throw e;
      entry.error = readable(e);
    }
  }

  private evaluate(entry: Entry, bound: Bound): void {
    this.work = 0;
    bound.check();
    if (bound.needs.size) return;
    if (bound.chancy) this.shake(entry);
    const frame = new Array(bound.size);
    if (bound.interval) {
      const { from, to, step } = bound.interval;
      layAxis(
        entry.axis!,
        plainNumber(from(frame)),
        plainNumber(to(frame)),
        step && plainNumber(step(frame))
      );
      return;
    }
    if (bound.begins && !bound.axes.length) {
      // whether the first step can be made at all: x_{n+1} = x_{n+2} has nothing to go by
      frame[0] = bound.begins.next;
      bound.run(frame);
      return;
    }
    const hasValue = entry.role === 'value' || entry.role === 'show' || entry.role === 'drive';
    if (!hasValue || bound.arity) return;
    if (bound.axes.length) {
      const fill = bound.numeric.ok ? bound.fill : undefined;
      entry.data = spread(bound.axes, bound.run, frame, fill, everyMember);
      return;
    }
    entry.value = bound.run(frame);
    entry.num = typeof entry.value === 'number' ? entry.value : NaN;
  }
}

const FULL = 'reading';
const QUICK = 'quick reading';
const VIEW = 'view ';
const isReading = (question: string): boolean => question === FULL || question === QUICK;
/** Quick or not, there is only one that was the last. */
const keptAs = (question: string): string => (question === QUICK ? FULL : question);

/** The same for two lines when there are only other numbers in one of them, as while one is dragged. */
const shapeOf = (src: string): string => src.replace(/[{}]/g, '').replace(/[-+−]?\d+(\.\d+)?/g, '0');

/** What a line says as long as it is late: what is known by now, or else what it said before. */
function late({ id, rev, entries }: Info, now: Reading, before: Reading | undefined): Reading {
  // it is right as far as it goes
  if (now.state !== 'error') return now;
  const old = before?.state === 'ok' ? before.parts : [];
  const parts = entries.map(outlineOf).map((part, k) => {
    const was = old[k];
    // numbers are never late, and what belongs to something else says nothing about this
    const isSame = was && was.kind === part.kind && was.name === part.name && `${was.params}` === `${part.params}`;
    return isSame && part.kind !== 'number' ? was : part;
  });
  return { id, rev, state: 'ok', parts, late: true };
}

const blank = ({ id, rev }: Info): Reading => ({
  id,
  rev,
  state: 'error',
  problem: { message: 'This line is too much for the board. Try to write it in another way.' },
  parts: []
});

/** The other lines that own these entries, each once. */
function linesOf({ id, entries }: Info, others: (entry: Entry) => Iterable<Entry>): string[] {
  const all = new Set<string>();
  for (const entry of entries) for (const other of others(entry)) all.add(other.line.id);
  all.delete(id);
  return [...all];
}

/** Which statement of its line it is. */
const partOf = (entry: Entry): number => Number(entry.id.slice(entry.id.lastIndexOf('/') + 1));

const optionsFor = ({ known: { products, letters } }: Info) => ({
  products: new Set(products),
  letters: new Set(letters)
});

/** Names that are whole words. They change how runs of letters are cut on every line that sees them. */
function wordsIn(src: string, options: ReturnType<typeof optionsFor>): string[] {
  const words = definedNames(src, options).map((name) => name.split('_')[0]);
  return [...new Set(words)].filter((w) => w.length > 1 || w === 'd');
}

/** Something that can be shown to a person. */
function readable(e: unknown): Error {
  if (e instanceof MathError) return e;
  if (e instanceof RangeError && /call stack/i.test(e.message)) {
    return new MathError('This keeps calling itself and never gets to an end.');
  }
  console.error(e);
  return new MathError('This is too much for the board. Try to write it in smaller steps.');
}

/** Whether a name is written somewhere in there: the `v_1` of `(v_1, v_2)`, or `a_{12}` for `A_{12}`. */
function mentions(node: Node, name: string): boolean {
  let found = false;
  walk(node, (n) => {
    if (n.k === 'index' && flatName(n)?.toLowerCase() === name.toLowerCase()) found = true;
    return !found;
  });
  return found;
}
