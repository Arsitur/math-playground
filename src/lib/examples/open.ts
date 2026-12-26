import { Cell } from '../board/cell';
import { board, newBoard } from '../board/current.svelte';
import { boundsOf } from '../board/geometry';
import { newId } from '../board/ids';
import type { Camera } from '../board/types';

/** Which board was started from which example. */
const started = new Cell<{ board: string; example: string } | null>(null);

/** The example that the open board was started from, in this window. */
export function exampleHere(): string | null {
  const from = started.get();
  return from?.board === board.id ? from.example : null;
}

/** Opens an example as a new board. Like every other one, it is stored once something happens on it. */
export async function openExample(id: string): Promise<void> {
  const { drawn, findExample } = await import('.');
  const example = findExample(id);
  if (!example) throw new Error('There is no such example.');
  const mine = newId();
  started.set({ board: mine, example: id });
  await newBoard(example.title, { id: mine, objects: drawn(example), sandbox: true });
  if (board.id !== mine) return;
  const { camera } = board;
  camera.place(beginning());
  const { now } = camera;
  await settled();
  // whoever is looking around already is left alone
  if (board.id === mine && camera.now === now) camera.place(beginning());
}

/** Writing smaller than this is too much trouble to read. */
const READABLE = 0.72;
/** Where even the width is too much, it may be a little smaller. */
const SMALLEST = 0.6;

const things = () => board.list().filter(({ type }) => type !== 'thread');

/** Everything at once when that can be read, and otherwise the beginning, like a page. */
function beginning(): Camera {
  const { camera } = board;
  const all = things();
  const box = boundsOf(all)!;
  const whole = camera.framing(box);
  if (whole.z >= READABLE) return whole;
  const { top, right, left } = camera.room;
  const free = camera.screen.w - left - right;
  // on a phone there is only room for the words, with the pictures beside them
  const { x, w } = free / box.w < SMALLEST ? (all.find(({ type }) => type === 'note') ?? box) : box;
  const z = Math.min(1, free / w);
  return { x: x - (left + (free - w * z) / 2) / z, y: box.y - top / z, z };
}

/** Notes find out how high they are when they are drawn. Waits until nothing grows any more. */
async function settled(): Promise<void> {
  let before = '';
  for (let n = 0, still = 0; n < 20 && still < 3; n++) {
    await nextFrame();
    const now = JSON.stringify(boundsOf(things()));
    still = now === before ? still + 1 : 0;
    before = now;
  }
}

/** A page that is not shown gets no frames, and must not wait for one. */
const nextFrame = () =>
  new Promise<void>((then) => {
    requestAnimationFrame(() => then());
    setTimeout(then, 100);
  });
