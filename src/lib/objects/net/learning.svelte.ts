import { SvelteMap } from 'svelte/reactivity';
import { board, live } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import { overlaps } from '../../board/geometry';
import type { Gesture } from '../../board/store.svelte';
import type { NetObject } from '../../board/types';
import {
  remember,
  startOf,
  Trainer,
  type Memory,
  type Outcome,
  type Samples
} from '../../math/net';
import { teacherOf } from './lesson';
import { brainOf } from './lines';

/** Time for learning in every frame, for all networks together (ms). The rest is for the board. */
const TIME = 8;
/**
 * A frame makes at most this part of the steps made so far. So the beginning, where most happens,
 * can be watched, and later it takes as many as there is time for.
 */
const HURRY = 1 / 40;

/** One network that is learning, from play to pause: one step of undo. */
interface Run {
  gesture: Gesture;
  trainer: Trainer;
  /** The object as it was left. When any of this is different, somebody has changed it. */
  left: Pick<NetObject, 'params' | 'layers' | 'activation' | 'adam'>;
  samples: Samples;
  /** Where it did best, to go back to when it loses its way. */
  best: { loss: number; patch: Pick<NetObject, 'params' | 'step' | 'history'> };
}

/** Something to say about how learning ended. Holds until the weights are different. */
interface Word {
  text: string;
  params: readonly number[];
}

/** What Adam remembered when it stopped at these weights. */
const memories = new WeakMap<readonly number[], Memory>();

/** Everything that makes networks learn. There is one for the whole board. */
class Learning {
  readonly #runs = new SvelteMap<string, Run>();
  readonly #words = new SvelteMap<string, Word>();
  #frame = 0;

  constructor() {
    if (typeof document === 'undefined') return;
    // nobody is watching, and nobody wants to come back to a warm computer
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) for (const id of [...this.#runs.keys()]) this.pause(id);
    });
  }

  /** Whether a network is learning right now. */
  isOn(id: string): boolean {
    return this.#runs.has(id);
  }

  /** What there is to say about how it went, for as long as that is true. */
  word({ id, params }: NetObject): string | null {
    const word = this.#words.get(id);
    return word?.params === params ? word.text : null;
  }

  toggle(id: string): void {
    if (this.isOn(id)) this.pause(id);
    else this.play(id);
  }

  play(id: string): void {
    const net = find(id);
    if (!net || this.isOn(id)) return;
    const { samples } = teacherOf(id).lesson(net);
    if (!samples) return;
    const gesture = board.gesture('Train');
    if (!gesture.open) return;
    this.#words.delete(id);
    const trainer = trainerFor(net, samples);
    const { params, step, history } = net;
    const best = { loss: trainer.loss, patch: { params, step, history } };
    this.#runs.set(id, { gesture, trainer, left: net, samples, best });
    if (!this.#frame) this.#frame = requestAnimationFrame(this.#go);
  }

  /** Stops, and keeps what it has learned. */
  pause(id: string, text?: string): void {
    const run = this.#runs.get(id);
    if (!run) return;
    this.#runs.delete(id);
    run.gesture.commit();
    const net = find(id);
    if (!net) return;
    if (net.params === run.left.params) keep(net.params, run.trainer);
    if (text !== undefined) this.#words.set(id, { text, params: net.params });
  }

  /** A single step, to see what one does. */
  step(id: string): void {
    this.pause(id);
    const net = find(id);
    const samples = net && teacherOf(id).lesson(net).samples;
    if (!net || !samples) return;
    this.#words.delete(id);
    const trainer = trainerFor(net, samples);
    const before = trainer.loss;
    const outcome = trainer.step();
    if (outcome === 'blown') {
      this.#words.set(id, { text: LOST, params: net.params });
      return;
    }
    const patch = after(net, trainer, before, [[1, trainer.loss]]);
    keep(patch.params, trainer);
    board.update<NetObject>(id, patch, 'Train one step');
  }

  /** Forgets everything, and begins with other weights. */
  startOver(id: string): void {
    this.pause(id);
    const net = find(id);
    if (!net) return;
    this.#words.delete(id);
    const params = Array.from(startOf(brainOf(net).plan, newId()));
    board.update<NetObject>(id, { params, step: 0, history: [] }, 'Start over');
  }

  readonly #go = (): void => {
    const each = TIME / Math.max(1, this.#runs.size);
    board.batch(() => {
      for (const [id, run] of this.#runs) this.#learn(id, run, each);
    });
    this.#frame = this.#runs.size > 0 ? requestAnimationFrame(this.#go) : 0;
  };

  #learn(id: string, run: Run, time: number): void {
    const net = find(id);
    // undo, another board, looking at the past: whatever ended it has taken care of the rest
    if (!net || !run.gesture.open) {
      this.#runs.delete(id);
      run.gesture.commit();
      return;
    }
    if (!isWatched(net)) return this.pause(id);
    const { samples, problem } = teacherOf(id).lesson(net);
    if (!samples) return this.pause(id, problem);
    if (changed(run, net) || samples !== run.samples) {
      run.trainer = trainerFor(net, samples, run.trainer.memory);
      run.samples = samples;
      run.best = { loss: run.trainer.loss, patch: net };
    }
    const { trainer } = run;
    trainer.rate = net.rate;

    const until = performance.now() + time;
    const most = Math.ceil(1 + net.step * HURRY);
    const before = trainer.loss;
    const losses: [number, number][] = [];
    let outcome: Outcome = 'going';
    for (let k = 1; k <= most && outcome === 'going'; k++) {
      outcome = trainer.step();
      losses.push([k, trainer.loss]);
      if (performance.now() >= until) break;
    }
    if (outcome === 'blown') {
      const { params, step, history } = run.best.patch;
      run.gesture.update(id, { params, step, history });
      return this.pause(id, LOST);
    }
    const patch = after(net, trainer, before, losses);
    run.gesture.update(id, patch);
    run.left = { ...net, params: patch.params };
    if (trainer.loss < run.best.loss) run.best = { loss: trainer.loss, patch };
    if (outcome === 'settled') this.pause(id, ended(trainer, net));
  }
}

export const learning = new Learning();

/** By then it is back where it was best. */
const LOST = 'The steps are too large. Lower the learning rate.';

/** What to say when it does not get better any more. */
function ended(trainer: Trainer, net: NetObject): string {
  if (trainer.jumps) return 'It only jumps back and forth. Lower the learning rate.';
  if (trainer.left < 0.1) return 'It has learned what it can.';
  return net.layers.length > 2
    ? 'It is stuck. Start over, or add neurons.'
    : 'It does not get better. Add a layer in between.';
}

function find(id: string): NetObject | undefined {
  const object = board.objects.get(id);
  return object?.type === 'net' ? object : undefined;
}

/** Whether it can be seen, or something that asks what it has learned. */
function isWatched(net: NetObject): boolean {
  const isSeen = (id: string | undefined) => {
    const object = id === undefined ? undefined : board.objects.get(id);
    return !!object && overlaps(object, board.camera.view);
  };
  return isSeen(net.id) || live.users(net.id).some((line) => isSeen(live.whereIs(line)));
}

function changed({ left }: Run, net: NetObject): boolean {
  const keys = ['params', 'layers', 'activation', 'adam'] as const;
  return keys.some((key) => net[key] !== left[key]);
}

function trainerFor(net: NetObject, samples: Samples, memory?: Memory | null): Trainer {
  const { plan, params } = brainOf(net);
  return new Trainer(plan, params, samples, {
    way: net.adam ? 'adam' : 'descent',
    rate: net.rate,
    memory: memory ?? memories.get(net.params)
  });
}

function keep(params: readonly number[], { memory }: Trainer): void {
  if (memory) memories.set(params, memory);
}

/** The object after some more steps. `before` is the loss it had, for the very first of them. */
function after(
  net: NetObject,
  { params }: Trainer,
  before: number,
  losses: readonly (readonly [step: number, loss: number])[]
): Pick<NetObject, 'params' | 'step' | 'history'> {
  let history: readonly number[] = net.step === 0 ? [before] : net.history;
  for (const [k, loss] of losses) history = remember(history, net.step + k, loss);
  return {
    params: Array.from(params),
    step: net.step + losses.length,
    history: history as number[]
  };
}
