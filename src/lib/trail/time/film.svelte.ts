import type { Room } from '../../board/camera.svelte';
import { board, live, openBoard } from '../../board/current.svelte';
import { boundsOf, clamp, overlaps } from '../../board/geometry';
import { startFrom } from '../../board/library';
import { shell } from '../../ui/shell.svelte';
import { walk } from '../way/walk.svelte';
import { broughtBack } from './bring';
import { Follower, placeOf } from './follow';
import { moment } from './marks';

/** Playing everything takes at least and at most so long, in seconds. */
const SHORTEST = 2;
const LONGEST = 28;
/** So long for one step when there are only a few of them, in seconds. */
const EACH = 0.24;
/** The strip at the bottom is as high as this. */
const STRIP = 150;

/** Looking at the board as it was. Nothing can be changed until it is closed. */
class Film {
  on = $state(false);
  playing = $state(false);
  #frame = 0;
  /** Counts the times it was opened, for what may take longer than it stays open. */
  #turn = 0;

  /** How many steps there are. */
  get length(): number {
    return board.log.length;
  }
  /** After how many of them the board is shown. */
  get n(): number {
    return board.past ?? this.length;
  }

  open(): void {
    if (this.on || this.length === 0) return;
    if (walk.on) walk.stop();
    shell.left = null;
    this.on = true;
    this.#turn++;
    board.looking = (id) => board.select(id === null ? [] : [id]);
    board.travel(this.length);
  }

  /** Back to now. The camera stays, to see what has become of what one was looking at. */
  close(): void {
    if (!this.on) return;
    this.pause();
    this.on = false;
    board.travel(null);
    board.looking = null;
    board.select([]);
  }

  go(n: number): void {
    if (!this.on) return;
    const to = clamp(Math.round(n), 0, this.length);
    if (to !== board.past) board.travel(to);
  }

  /** One step or several, with an eye on what they did. */
  step(by: number): void {
    this.pause();
    this.go(this.n + by);
    this.look();
  }

  /** Brings into view what was done here, if none of it can be seen. */
  look(): void {
    const step = board.log.steps[this.n - 1];
    const box = step && placeOf(step.changes);
    if (!box) return;
    const { camera } = board;
    const { h } = camera.screen;
    const view = { ...camera.view, h: (h - STRIP) / camera.z };
    const large = Math.max(box.w, box.h) * camera.z;
    if (overlaps(box, view) && large > 14) return;
    if (large > 14 && camera.z >= 0.4) camera.reveal(box, this.#room());
    else camera.show(box, 1, this.#room());
  }

  // ——— playing ———

  play(): void {
    if (!this.on || this.playing) return;
    if (this.n >= this.length) this.go(0);
    this.playing = true;
    const { length } = this;
    const speed = length / clamp(length * EACH, SHORTEST, LONGEST);
    const { camera } = board;
    const room = this.#room();
    const { w, h } = camera.screen;
    const free = { x: 24, y: 64, w: w - 48, h: h - 64 - STRIP };
    const follower = new Follower({ w, h }, free, (box) => camera.framing(box, 1, room));

    let at = this.n;
    let last = performance.now();
    let time = 0;
    const next = (now: number) => {
      if (!this.playing) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      time += dt;
      const from = this.n;
      at = Math.min(at + dt * speed, length);
      if (Math.floor(at) > from) {
        this.go(Math.floor(at));
        const done = board.log.steps.slice(from, this.n).flatMap(({ changes }) => changes);
        const box = placeOf(done.slice(-40));
        if (box) follower.look(box, time);
      }
      const to = follower.next(camera.now, dt);
      if (to) camera.set(to);
      if (this.n >= length) {
        this.playing = false;
        return;
      }
      this.#frame = requestAnimationFrame(next);
    };
    this.#frame = requestAnimationFrame(next);
  }

  pause(): void {
    this.playing = false;
    cancelAnimationFrame(this.#frame);
  }

  // ——— ways out ———

  /** Puts what is selected in the past on the board of today. */
  bring(): void {
    const ids = board.selection;
    if (!this.on || ids.length === 0) return;
    const past = board.log.at(this.n);
    this.close();
    const drafts = broughtBack(ids, past, board.log.now, (line) => live.whereIs(line) !== undefined);
    const made = board.add(drafts, { select: true, keep: true, label: 'Bring back' });
    const roots = made.map((id) => board.objects.get(id)!).filter((o) => o.type !== 'thread');
    // what lies in an idea that came back is not selected by itself
    board.select(roots.filter((o) => !roots.some((r) => r.id === o.idea)).map((o) => o.id));
    const box = boundsOf(roots);
    if (box) board.camera.reveal(box);
  }

  /** The past becomes the present. Undo takes that back. */
  restore(): void {
    if (!this.on) return;
    const step = board.log.steps[this.n - 1];
    board.restore(step ? `Go back to ${moment(step.at)}` : 'Go back to the start');
    this.close();
  }

  /** Goes on from here on a board of its own. The present stays as it is. */
  async continue(): Promise<string> {
    const step = board.log.steps[this.n - 1];
    const name = `${board.name || 'Untitled'}, ${step ? moment(step.at) : 'from the start'}`;
    const turn = this.#turn;
    this.pause();
    const id = await startFrom(this.n, name);
    if (this.on && turn === this.#turn) this.close();
    await openBoard(id);
    return name;
  }

  #room(): Room {
    return { ...board.camera.room, bottom: STRIP };
  }
}

export const film = new Film();
